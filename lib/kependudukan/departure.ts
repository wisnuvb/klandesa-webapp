/**
 * Mutasi anggota KK yang KELUAR dari Pecah KK / Mutasi di Detail KK: sebagian (atau semua) anggota aktif dicatat
 * pindah keluar ke desa lain ("MOVE_OUT") atau meninggal ("DEATH") dalam satu langkah, langsung berlaku (tanpa
 * pengajuan). Murni (aman di klien dan server): pembacaan isian dan validasi. Penulisan atomik ada di
 * `departure-service.ts`.
 *
 * Aturan inti:
 *  - Pindah: tujuan wajib diisi. Meninggal: sebab dan nomor surat boleh kosong.
 *  - Tanggal sah, tidak di masa depan dan tidak sebelum tanggal lahir.
 *  - Hanya anggota aktif (hidup dan belum pindah) yang bisa dipilih.
 *  - Anggota tetap tercatat di KK lama (status "Sudah pindah" / "Meninggal"), tanpa nomor KK baru.
 *  - Kalau kepala keluarga ikut keluar dan masih ada yang tinggal, KK lama wajib diberi kepala baru.
 */
import { toIsoDate } from "../residents-import/nik-date";
import { KK_HEAD_ROLE } from "./household";

export type DepartureType = "MOVE_OUT" | "DEATH";

export const DEPARTURE_LIMITS = { maxMembers: 25, destinationMax: 255, causeMax: 255, certificateMax: 100 } as const;

export interface DepartureInput {
  type: DepartureType;
  /** yyyy-mm-dd: tanggal pindah / meninggal. */
  effectiveDate: string;
  /** Pindah: desa/kota tujuan (teks bebas). */
  destination: string;
  /** Meninggal: sebab (boleh kosong). */
  cause: string;
  /** Meninggal: nomor surat/akta kematian (boleh kosong). */
  certificateNumber: string;
  residentIds: number[];
  /** Kepala Keluarga baru di KK lama; wajib hanya bila kepala lama ikut keluar dan masih ada anggota yang tinggal. */
  newSourceHeadId: number | null;
}

export interface DepartureMember {
  id: number;
  name: string;
  familyRole: string;
  /** Hidup dan belum tercatat pindah keluar. */
  active: boolean;
  birthDate?: Date | null;
}

export interface DepartureContext {
  members: readonly DepartureMember[];
  now: Date;
}

export interface DepartureIssues {
  destination?: string;
  effectiveDate?: string;
  /** Galat tingkat daftar (mis. belum ada yang dipilih). */
  members?: string;
  newSourceHead?: string;
  /** Galat per anggota yang dipilih (kunci = residentId). */
  byMember: Record<number, string>;
}

export const emptyDepartureInput = (type: DepartureType = "MOVE_OUT"): DepartureInput => ({
  type,
  effectiveDate: "",
  destination: "",
  cause: "",
  certificateNumber: "",
  residentIds: [],
  newSourceHeadId: null,
});

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Baca badan permintaan apa pun menjadi `DepartureInput`; `null` bila bentuknya salah sama sekali. */
export function coerceDepartureInput(body: unknown): DepartureInput | null {
  if (!isObj(body) || !Array.isArray(body.residentIds)) return null;
  if (body.type !== "MOVE_OUT" && body.type !== "DEATH") return null;
  const residentIds: number[] = [];
  for (const v of body.residentIds.slice(0, DEPARTURE_LIMITS.maxMembers + 1)) {
    const id = Number(v);
    if (!Number.isInteger(id) || id <= 0) return null;
    residentIds.push(id);
  }
  const head = body.newSourceHeadId == null || body.newSourceHeadId === "" ? null : Number(body.newSourceHeadId);
  return {
    type: body.type,
    effectiveDate: str(body.effectiveDate, 10),
    destination: str(body.destination, DEPARTURE_LIMITS.destinationMax + 1).trim(),
    cause: str(body.cause, DEPARTURE_LIMITS.causeMax).trim(),
    certificateNumber: str(body.certificateNumber, DEPARTURE_LIMITS.certificateMax).trim(),
    residentIds,
    newSourceHeadId: head != null && Number.isInteger(head) && head > 0 ? head : null,
  };
}

function parseIso(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const iso = toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return iso ? new Date(`${iso}T00:00:00.000Z`) : null;
}

export const DEPARTURE_MESSAGES = {
  destination: "Tujuan pindah wajib diisi (desa/kecamatan/kota).",
  destinationLong: `Tujuan pindah terlalu panjang (maksimal ${DEPARTURE_LIMITS.destinationMax} karakter).`,
  date: "Tanggal tidak valid.",
  dateFuture: "Tanggal tidak boleh di masa depan.",
  noMembers: "Pilih minimal satu anggota.",
  tooMany: `Terlalu banyak anggota dipilih (maksimal ${DEPARTURE_LIMITS.maxMembers}).`,
  sourceHeadLeaves: "Kepala Keluarga ikut keluar. Pilih Kepala Keluarga baru untuk KK ini dari anggota yang tinggal.",
  sourceHeadInvalid: "Kepala Keluarga baru harus anggota aktif yang tinggal di KK ini.",
} as const;

/** Periksa isian terhadap keadaan KK sekarang. Tidak menulis apa pun. */
export function validateDeparture(input: DepartureInput, ctx: DepartureContext): DepartureIssues {
  const issues: DepartureIssues = { byMember: {} };
  const death = input.type === "DEATH";

  if (!death) {
    if (!input.destination) issues.destination = DEPARTURE_MESSAGES.destination;
    else if (input.destination.length > DEPARTURE_LIMITS.destinationMax) issues.destination = DEPARTURE_MESSAGES.destinationLong;
  }

  const when = parseIso(input.effectiveDate);
  if (!when) issues.effectiveDate = DEPARTURE_MESSAGES.date;
  else if (when.getTime() > ctx.now.getTime()) issues.effectiveDate = DEPARTURE_MESSAGES.dateFuture;

  if (input.residentIds.length === 0) issues.members = DEPARTURE_MESSAGES.noMembers;
  else if (input.residentIds.length > DEPARTURE_LIMITS.maxMembers) issues.members = DEPARTURE_MESSAGES.tooMany;

  const byId = new Map(ctx.members.map((m) => [m.id, m]));
  const seen = new Set<number>();
  for (const id of input.residentIds) {
    const m = byId.get(id);
    if (!m) issues.byMember[id] = "Bukan anggota KK ini.";
    else if (!m.active) issues.byMember[id] = `${m.name} sudah meninggal atau pindah, tidak bisa dicatat lagi.`;
    else if (seen.has(id)) issues.byMember[id] = `${m.name} dipilih lebih dari sekali.`;
    else if (when && m.birthDate && when.getTime() < m.birthDate.getTime()) {
      issues.byMember[id] = `Tanggal ${death ? "meninggal" : "pindah"} ${m.name} sebelum tanggal lahirnya.`;
    }
    seen.add(id);
  }

  const leaving = new Set(input.residentIds);
  const activeAll = ctx.members.filter((m) => m.active);
  const remaining = activeAll.filter((m) => !leaving.has(m.id));
  const hadHead = activeAll.some((m) => m.familyRole === KK_HEAD_ROLE);
  const keepsHead = remaining.some((m) => m.familyRole === KK_HEAD_ROLE);
  if (hadHead && !keepsHead && remaining.length > 0) {
    if (input.newSourceHeadId == null) issues.newSourceHead = DEPARTURE_MESSAGES.sourceHeadLeaves;
    else if (!remaining.some((m) => m.id === input.newSourceHeadId)) issues.newSourceHead = DEPARTURE_MESSAGES.sourceHeadInvalid;
  }

  return issues;
}

export function hasDepartureIssues(i: DepartureIssues): boolean {
  return Boolean(i.destination || i.effectiveDate || i.members || i.newSourceHead || Object.keys(i.byMember).length);
}

/** `true` bila kepala ikut keluar sementara masih ada yang tinggal, sehingga KK ini harus diberi kepala baru. */
export function departureNeedsNewHead(members: readonly DepartureMember[], leavingIds: ReadonlySet<number>): boolean {
  const active = members.filter((m) => m.active);
  const remaining = active.filter((m) => !leavingIds.has(m.id));
  return remaining.length > 0 && active.some((m) => m.familyRole === KK_HEAD_ROLE) && !remaining.some((m) => m.familyRole === KK_HEAD_ROLE);
}

export function firstDepartureIssue(i: DepartureIssues): string {
  return i.destination ?? i.effectiveDate ?? i.members ?? i.newSourceHead ?? Object.values(i.byMember)[0] ?? "Data belum lengkap.";
}
