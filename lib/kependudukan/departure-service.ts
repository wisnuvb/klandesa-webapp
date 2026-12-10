/**
 * Anggota KK yang pindah desa atau meninggal (dari Pecah KK / Mutasi di Detail KK), sisi server: pemeriksaan (tanpa
 * menulis) dan penerapan atomik, berdasarkan NOMOR KK.
 * Satu transaksi: semua anggota yang dipilih dicatat pindah keluar (moveDate) atau meninggal (isAlive=false + deathDate)
 * dan kepala baru KK lama (bila perlu) ditetapkan — atau tidak ada yang berubah sama sekali. Langsung berlaku, tanpa
 * pengajuan/persetujuan. Bila Kependudukan v2 aktif, satu catatan Buku Mutasi (APPLIED, via "pecah-kk") dibuat per anggota
 * dan rumah tangga disinkronkan sesudah commit. Akun mobile warga dinonaktifkan sesudah commit.
 *
 * Izin (residents:update) dijaga oleh pemanggil; ini setara mengisi tanggal pindah/meninggal lewat penyuntingan langsung.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { suspendCitizenAccounts } from "../mobile/citizen-status";
import { emitWebhookEvent } from "../webhooks/deliver";
import { KK_HEAD_ROLE } from "./household";
import { coerceDepartureInput, type DepartureType, firstDepartureIssue, hasDepartureIssues, validateDeparture, type DepartureInput, type DepartureIssues, type DepartureMember } from "./departure";
import { isKependudukanV2, runKependudukanSync, syncResidents } from "./sync";

type Db = Prisma.TransactionClient | PrismaClient;

export interface DepartureCheck {
  input: DepartureInput;
  issues: DepartureIssues;
  sourceKk: string;
  blocking: boolean;
}

export type DepartureResult =
  | { ok: true; data: { sourceKk: string; type: DepartureType; moved: Array<{ id: number; name: string }>; mutations: number; newSourceHeadId: number | null } }
  | { ok: false; status: number; error: string; issues?: DepartureIssues };

class Abort extends Error {
  constructor(readonly status: number, readonly msg: string) {
    super(msg);
  }
}

async function loadSource(db: Db, villageId: number, sourceKk: string) {
  const rows = await db.resident.findMany({
    where: { villageId, kk: sourceKk },
    select: { id: true, name: true, familyRole: true, isAlive: true, moveDate: true, birthDate: true },
    orderBy: { id: "asc" },
    take: 100,
  });
  if (rows.length === 0) return null;
  const members: DepartureMember[] = rows.map((r) => ({ id: r.id, name: r.name, familyRole: r.familyRole, active: r.isAlive && r.moveDate == null, birthDate: r.birthDate }));
  return { members };
}

/** Validasi penuh terhadap keadaan KK sekarang. Tidak menulis apa pun. `null` bila badan permintaan tidak dikenali. */
export async function checkDeparture(db: Db, villageId: number, sourceKkRaw: string, body: unknown, now: Date = new Date()): Promise<DepartureCheck | null | "not_found"> {
  const input = coerceDepartureInput(body);
  if (!input) return null;
  // KK sumber dipakai apa adanya (maks. 16 karakter), sama seperti Pecah KK: data lama bisa memuat nomor KK yang tidak baku.
  const sourceKk = sourceKkRaw.trim();
  const src = sourceKk && sourceKk.length <= 16 ? await loadSource(db, villageId, sourceKk) : null;
  if (!src) return "not_found";
  const issues = validateDeparture(input, { members: src.members, now });
  return { input, issues, sourceKk, blocking: hasDepartureIssues(issues) };
}

export async function departFamily(
  prisma: PrismaClient,
  args: { village: { id: number; settings: unknown }; userId: number | null; sourceKk: string; body: unknown; now?: Date },
): Promise<DepartureResult> {
  const now = args.now ?? new Date();
  const villageId = args.village.id;
  const check = await checkDeparture(prisma, villageId, args.sourceKk, args.body, now);
  if (check === "not_found") return { ok: false, status: 404, error: "KK tidak ditemukan." };
  if (!check) return { ok: false, status: 400, error: "Data mutasi tidak valid." };
  if (check.blocking) return { ok: false, status: 422, error: firstDepartureIssue(check.issues), issues: check.issues };

  const { input, sourceKk } = check;
  const effective = new Date(`${input.effectiveDate}T00:00:00.000Z`);
  const v2 = isKependudukanV2(args.village.settings);

  let moved: Array<{ id: number; name: string }> = [];
  let mutationIds: Array<{ id: bigint; residentId: number }> = [];
  let newSourceHeadId: number | null = null;
  try {
    ({ moved, mutationIds, newSourceHeadId } = await prisma.$transaction(
      async (tx) => {
        // Periksa ulang di dalam transaksi: keadaan bisa berubah sejak pemeriksaan di atas.
        const again = await checkDeparture(tx, villageId, args.sourceKk, args.body, now);
        if (!again || again === "not_found") throw new Abort(404, "KK tidak ditemukan.");
        if (again.blocking) throw new Abort(409, `Data keluarga baru saja berubah. ${firstDepartureIssue(again.issues)}`);

        const rows = await tx.resident.findMany({
          where: { villageId, id: { in: input.residentIds }, kk: sourceKk, isAlive: true, moveDate: null },
          select: { id: true, name: true, nik: true, rt: true, rw: true },
        });
        if (rows.length !== input.residentIds.length) throw new Abort(409, "Ada anggota yang baru saja berubah statusnya. Muat ulang lalu coba lagi.");

        const ids: Array<{ id: bigint; residentId: number }> = [];
        for (const r of rows) {
          const upd = await tx.resident.updateMany({
            where: { id: r.id, villageId, kk: sourceKk, isAlive: true, moveDate: null },
            data: input.type === "DEATH" ? { isAlive: false, deathDate: effective } : { moveDate: effective },
          });
          if (upd.count !== 1) throw new Abort(409, "Ada anggota yang baru saja berubah. Muat ulang lalu coba lagi.");
          if (!v2) continue;
          const m = await tx.residentMutation.create({
            data: {
              villageId,
              type: input.type,
              status: "APPLIED",
              source: "web",
              effectiveDate: effective,
              residentId: r.id,
              residentName: r.name.slice(0, 255),
              // Tanpa NIK lengkap (sama seperti buku mutasi lain).
              residentNikLast4: r.nik.slice(-4),
              rt: r.rt,
              rw: r.rw,
              householdKk: sourceKk,
              details: (input.type === "DEATH"
                ? { ...(input.cause ? { cause: input.cause } : {}), ...(input.certificateNumber ? { certificateNumber: input.certificateNumber } : {}), via: "pecah-kk" }
                : { destination: input.destination, via: "pecah-kk" }) satisfies Prisma.InputJsonObject,
              requestedById: args.userId,
              decidedById: args.userId,
              decidedAt: now,
              appliedAt: now,
            },
            select: { id: true },
          });
          ids.push({ id: m.id, residentId: r.id });
        }

        // Kepala lama ikut pindah → tetapkan kepala baru KK lama dari anggota yang tinggal.
        let headId: number | null = null;
        if (input.newSourceHeadId != null) {
          const stillNeeded = await tx.resident.count({ where: { villageId, kk: sourceKk, isAlive: true, moveDate: null, familyRole: KK_HEAD_ROLE } });
          if (stillNeeded === 0) {
            const r = await tx.resident.updateMany({
              where: { id: input.newSourceHeadId, villageId, kk: sourceKk, isAlive: true, moveDate: null },
              data: { familyRole: KK_HEAD_ROLE },
            });
            if (r.count !== 1) throw new Abort(409, "Calon Kepala Keluarga baru sudah tidak aktif di KK itu.");
            headId = input.newSourceHeadId;
          }
        }
        return { moved: rows.map((r) => ({ id: r.id, name: r.name })), mutationIds: ids, newSourceHeadId: headId };
      },
      { maxWait: 15_000, timeout: 30_000 },
    ));
  } catch (e) {
    if (e instanceof Abort) return { ok: false, status: e.status, error: e.msg };
    throw e;
  }

  // Mobile hanya memeriksa status akun: warga yang pindah tidak boleh lagi masuk sebagai warga desa ini.
  try {
    await suspendCitizenAccounts(villageId, moved.map((m) => m.id));
  } catch (e) {
    console.error("[mutasi-kk] gagal menonaktifkan akun mobile:", e instanceof Error ? e.message : e);
  }
  for (const m of mutationIds) emitWebhookEvent(villageId, "mutasi.diterapkan", { mutationId: m.id.toString(), type: input.type, residentId: m.residentId });
  const touched = [...moved.map((m) => m.id), ...(newSourceHeadId != null ? [newSourceHeadId] : [])];
  await runKependudukanSync(args.village, "mutasi-kk", (db) => syncResidents(db, villageId, touched, [sourceKk]));
  return { ok: true, data: { sourceKk, type: input.type, moved, mutations: mutationIds.length, newSourceHeadId } };
}
