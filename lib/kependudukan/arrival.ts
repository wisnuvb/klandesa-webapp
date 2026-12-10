/**
 * Mutasi anggota KK yang MASUK dari Mutasi di Detail KK: bayi lahir ("BIRTH") atau warga baru datang dari luar desa
 * ("MOVE_IN") ditambahkan ke KK ini, langsung berlaku (tanpa pengajuan). Murni (aman di klien dan server): pembacaan isian
 * dan validasi, memakai aturan yang sama dengan Buku Mutasi (`validateMutation`, tahap "apply"). Penulisan atomik ada di
 * `arrival-service.ts`.
 *
 * Karena langsung berlaku, NIK wajib 16 digit sejak awal. Bayi yang belum punya NIK diajukan lewat Mutasi (menunggu NIK).
 * KK, agama, dan alamat bila kosong diambil dari KK ini (kepala keluarganya).
 */
import { normalizeKk } from "./household";
import { validateMutation, type MutationInput } from "./mutation";

export type ArrivalType = "BIRTH" | "MOVE_IN";

export const ARRIVAL_LIMITS = { name: 255, place: 100, origin: 255, religion: 50, address: 500, role: 50 } as const;

export interface ArrivalPerson {
  name: string;
  nik: string;
  gender: "" | "Laki-laki" | "Perempuan";
  birthplace: string;
  /** Datang: tanggal lahir. Lahir: diabaikan (sama dengan tanggal kejadian). */
  birthDate: string;
  familyRole: string;
  religion: string;
  address: string;
}

export interface ArrivalInput {
  type: ArrivalType;
  /** yyyy-mm-dd: tanggal lahir (lahir) atau tanggal datang (datang). */
  effectiveDate: string;
  /** Datang: asal daerah. */
  origin: string;
  person: ArrivalPerson;
}

export const emptyArrivalInput = (type: ArrivalType = "BIRTH"): ArrivalInput => ({
  type,
  effectiveDate: "",
  origin: "",
  person: { name: "", nik: "", gender: "", birthplace: "", birthDate: "", familyRole: "Anak", religion: "", address: "" },
});

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max).trim() : "");
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Baca badan permintaan apa pun menjadi `ArrivalInput`; `null` bila bentuknya salah sama sekali. */
export function coerceArrivalInput(body: unknown): ArrivalInput | null {
  if (!isObj(body) || !isObj(body.person)) return null;
  if (body.type !== "BIRTH" && body.type !== "MOVE_IN") return null;
  const p = body.person;
  return {
    type: body.type,
    effectiveDate: str(body.effectiveDate, 10),
    origin: str(body.origin, ARRIVAL_LIMITS.origin),
    person: {
      name: str(p.name, ARRIVAL_LIMITS.name),
      nik: str(p.nik, 40).replace(/\D/g, "").slice(0, 16),
      gender: p.gender === "Laki-laki" || p.gender === "Perempuan" ? p.gender : "",
      birthplace: str(p.birthplace, ARRIVAL_LIMITS.place),
      birthDate: str(p.birthDate, 10),
      familyRole: str(p.familyRole, ARRIVAL_LIMITS.role),
      religion: str(p.religion, ARRIVAL_LIMITS.religion),
      address: str(p.address, ARRIVAL_LIMITS.address),
    },
  };
}

/** Ubah isian menjadi masukan mutasi biasa. `kk` = KK yang sedang dibuka (warga baru selalu masuk ke KK ini). */
export function arrivalToMutation(input: ArrivalInput, kk: string): MutationInput {
  const p = input.person;
  const opt = (v: string) => (v ? v : undefined);
  return {
    type: input.type,
    effectiveDate: input.effectiveDate,
    residentId: null,
    details: {
      ...(input.type === "MOVE_IN" ? { origin: input.origin } : {}),
      newResident: {
        name: opt(p.name),
        nik: opt(p.nik),
        gender: p.gender || undefined,
        birthplace: opt(p.birthplace),
        birthDate: input.type === "BIRTH" ? input.effectiveDate : opt(p.birthDate),
        kk,
        familyRole: opt(p.familyRole),
        religion: opt(p.religion),
        address: opt(p.address),
      },
    },
  };
}

/**
 * Daftar galat (kosong = lolos). `sourceKk` dipakai apa adanya; KK yang bukan 16 angka (data lama) akan ditolak di sini
 * dengan pesan yang menyebut KK, karena warga baru butuh KK yang sah.
 */
export function validateArrival(input: ArrivalInput, sourceKk: string, now: Date = new Date()): string[] {
  const errors: string[] = [];
  const kk = normalizeKk(sourceKk);
  if (!kk) errors.push("Nomor KK ini bukan 16 angka, jadi warga baru belum bisa ditambahkan. Perbaiki dulu lewat Perbaikan Data KK.");
  const v = validateMutation(arrivalToMutation(input, kk ?? sourceKk), null, now, "apply");
  if (!v.ok) errors.push(...v.errors.filter((e) => !(kk == null && /Nomor KK harus 16 digit/.test(e))));
  // Datang: tanggal lahir tidak boleh setelah tanggal datang (kelahiran memakai tanggal kejadian sebagai tanggal lahir).
  if (input.type === "MOVE_IN" && input.person.birthDate && input.effectiveDate && input.person.birthDate > input.effectiveDate) {
    errors.push("Tanggal lahir tidak boleh setelah tanggal datang.");
  }
  return errors;
}
