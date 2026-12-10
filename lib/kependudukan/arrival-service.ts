/**
 * Bayi lahir / warga baru datang ke sebuah KK, sisi server. Memakai mesin Buku Mutasi yang sama dengan halaman Mutasi
 * (ajukan → putuskan) tetapi dijalankan sekaligus dalam SATU transaksi: validasi penuh, warga baru dibuat, catatan mutasi
 * berstatus APPLIED, rumah tangga disinkronkan — atau tidak ada yang berubah sama sekali. Langsung berlaku, tanpa persetujuan.
 *
 * Butuh Kependudukan v2 (Buku Mutasi dan rumah tangga hanya ada di sana). NIK tidak disimpan di catatan mutasi.
 * Izin (residents:update) dijaga oleh pemanggil.
 */
import type { PrismaClient } from "@prisma/client";
import { emitWebhookEvent } from "../webhooks/deliver";
import { arrivalToMutation, coerceArrivalInput, validateArrival, type ArrivalType } from "./arrival";
import { decideMutation, submitMutation } from "./mutation-service";
import { isKependudukanV2 } from "./sync";

export type ArrivalResult =
  | { ok: true; data: { sourceKk: string; type: ArrivalType; resident: { id: number; name: string } } }
  | { ok: false; status: number; error: string; errors?: string[] };

class Abort extends Error {
  constructor(readonly status: number, readonly errors: string[]) {
    super(errors[0]);
  }
}

export async function addArrival(
  prisma: PrismaClient,
  args: { village: { id: number; settings: unknown }; userId: number | null; sourceKk: string; body: unknown; now?: Date },
): Promise<ArrivalResult> {
  const now = args.now ?? new Date();
  const villageId = args.village.id;
  if (!isKependudukanV2(args.village.settings)) {
    return { ok: false, status: 409, error: "Mencatat lahir/datang dari sini butuh Kependudukan v2. Aktifkan di menu Data Warga, atau tambahkan lewat Tambah Warga." };
  }
  const input = coerceArrivalInput(args.body);
  if (!input) return { ok: false, status: 400, error: "Data mutasi tidak valid." };

  const sourceKk = args.sourceKk.trim();
  const exists = sourceKk && sourceKk.length <= 16 ? await prisma.resident.findFirst({ where: { villageId, kk: sourceKk }, select: { id: true } }) : null;
  if (!exists) return { ok: false, status: 404, error: "KK tidak ditemukan." };

  const errors = validateArrival(input, sourceKk, now);
  if (errors.length) return { ok: false, status: 422, error: errors[0], errors };

  const mutation = arrivalToMutation(input, sourceKk);
  const nik = input.person.nik;
  try {
    const out = await prisma.$transaction(
      async (tx) => {
        const sub = await submitMutation(tx, { villageId, userId: args.userId, input: mutation, source: "web", now });
        if (!sub.ok) throw new Abort(sub.status, sub.errors);
        const dec = await decideMutation(tx, { villageId, mutationId: BigInt(sub.data.id), userId: args.userId, decision: "approve", nik, now });
        if (!dec.ok) throw new Abort(dec.status, dec.errors);
        if (dec.data.residentId == null) throw new Abort(500, ["Warga baru tidak tercatat."]);
        return { mutationId: sub.data.id, residentId: dec.data.residentId };
      },
      { maxWait: 15_000, timeout: 30_000 },
    );
    emitWebhookEvent(villageId, "mutasi.diterapkan", { mutationId: out.mutationId, type: input.type, residentId: out.residentId });
    return { ok: true, data: { sourceKk, type: input.type, resident: { id: out.residentId, name: input.person.name } } };
  } catch (e) {
    if (e instanceof Abort) return { ok: false, status: e.status, error: e.errors[0] ?? "Gagal mencatat mutasi.", errors: e.errors };
    throw e;
  }
}
