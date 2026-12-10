import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  coerceDepartureInput,
  departureNeedsNewHead,
  emptyDepartureInput,
  firstDepartureIssue,
  hasDepartureIssues,
  validateDeparture,
  DEPARTURE_MESSAGES,
  type DepartureContext,
  type DepartureInput,
  type DepartureMember,
} from "../lib/kependudukan/departure.ts";
import { arrivalToMutation, coerceArrivalInput, emptyArrivalInput, validateArrival, type ArrivalInput } from "../lib/kependudukan/arrival.ts";
import { resolveApiPermission } from "../lib/permissions/api-route-map.ts";
import { SplitHouseholdPanel } from "../components/app/kependudukan/SplitHouseholdPanel.tsx";

const NOW = new Date("2026-11-04T10:00:00Z");
const KK = "3508070101100011";
const M = (id: number, name: string, familyRole: string, active = true, birthDate: Date | null = null): DepartureMember => ({ id, name, familyRole, active, birthDate });
const FAMILY: DepartureMember[] = [M(1, "Budi", "Kepala Keluarga"), M(2, "Siti", "Istri"), M(3, "Andi", "Anak"), M(4, "Rina", "Anak"), M(5, "Mbah", "Orang Tua", false)];
const ctx = (o: Partial<DepartureContext> = {}): DepartureContext => ({ members: FAMILY, now: NOW, ...o });
const input = (o: Partial<DepartureInput> = {}): DepartureInput => ({ ...emptyDepartureInput("MOVE_OUT"), effectiveDate: "2026-11-01", destination: "Desa Sukamaju, Kab. Malang", residentIds: [3], ...o });
const death = (o: Partial<DepartureInput> = {}): DepartureInput => input({ type: "DEATH", destination: "", ...o });

describe("pindah desa: validasi aturan", () => {
  it("kasus normal (anak pindah ke desa lain) lolos tanpa galat", () => {
    assert.equal(hasDepartureIssues(validateDeparture(input(), ctx())), false);
  });

  it("tujuan wajib diisi dan tidak terlalu panjang", () => {
    assert.equal(validateDeparture(input({ destination: "" }), ctx()).destination, DEPARTURE_MESSAGES.destination);
    assert.equal(validateDeparture(input({ destination: "x".repeat(256) }), ctx()).destination, DEPARTURE_MESSAGES.destinationLong);
  });

  it("tanggal: harus sah dan tidak di masa depan", () => {
    assert.equal(validateDeparture(input({ effectiveDate: "" }), ctx()).effectiveDate, DEPARTURE_MESSAGES.date);
    assert.equal(validateDeparture(input({ effectiveDate: "2026-02-30" }), ctx()).effectiveDate, DEPARTURE_MESSAGES.date);
    assert.equal(validateDeparture(input({ effectiveDate: "2026-12-01" }), ctx()).effectiveDate, DEPARTURE_MESSAGES.dateFuture);
  });

  it("wajib memilih anggota; bukan anggota / sudah pindah-meninggal / ganda ditolak per orang", () => {
    assert.equal(validateDeparture(input({ residentIds: [] }), ctx()).members, DEPARTURE_MESSAGES.noMembers);
    const i = validateDeparture(input({ residentIds: [99, 5, 3, 3] }), ctx());
    assert.match(i.byMember[99], /Bukan anggota/);
    assert.match(i.byMember[5], /sudah meninggal atau pindah/);
    assert.match(i.byMember[3], /lebih dari sekali/);
  });

  it("tanggal tidak boleh sebelum tanggal lahir", () => {
    const members = [M(1, "Budi", "Kepala Keluarga"), M(3, "Andi", "Anak", true, new Date("2026-11-03T00:00:00Z"))];
    assert.match(validateDeparture(input({ residentIds: [3] }), ctx({ members })).byMember[3], /Tanggal pindah.*sebelum tanggal lahir/);
    assert.match(validateDeparture(death({ residentIds: [3] }), ctx({ members })).byMember[3], /Tanggal meninggal.*sebelum tanggal lahir/);
  });

  it("semua anggota boleh pindah (satu keluarga pindah desa) tanpa kepala baru", () => {
    assert.equal(hasDepartureIssues(validateDeparture(input({ residentIds: [1, 2, 3, 4] }), ctx())), false);
  });

  it("kepala ikut keluar dan masih ada yang tinggal: wajib kepala baru dari yang tinggal", () => {
    assert.equal(validateDeparture(input({ residentIds: [1] }), ctx()).newSourceHead, DEPARTURE_MESSAGES.sourceHeadLeaves);
    assert.equal(validateDeparture(input({ residentIds: [1], newSourceHeadId: 1 }), ctx()).newSourceHead, DEPARTURE_MESSAGES.sourceHeadInvalid);
    assert.equal(validateDeparture(input({ residentIds: [1], newSourceHeadId: 2 }), ctx()).newSourceHead, undefined);
    assert.equal(departureNeedsNewHead(FAMILY, new Set([1])), true);
    assert.equal(departureNeedsNewHead(FAMILY, new Set([3])), false);
    assert.equal(departureNeedsNewHead(FAMILY, new Set([1, 2, 3, 4])), false);
  });

  it("KK yang memang sudah tanpa kepala tidak dipaksa memilih kepala", () => {
    const members = [M(2, "Siti", "Istri"), M(3, "Andi", "Anak"), M(4, "Rina", "Anak")];
    assert.equal(validateDeparture(input({ residentIds: [3] }), ctx({ members })).newSourceHead, undefined);
  });

  it("firstDepartureIssue memberi pesan paling berguna", () => {
    assert.equal(firstDepartureIssue(validateDeparture(input({ destination: "" }), ctx())), DEPARTURE_MESSAGES.destination);
    assert.equal(firstDepartureIssue({ byMember: {} }), "Data belum lengkap.");
  });
});

describe("meninggal: validasi aturan", () => {
  it("tujuan tidak diminta; sebab dan nomor surat boleh kosong", () => {
    assert.equal(hasDepartureIssues(validateDeparture(death(), ctx())), false);
  });

  it("kepala meninggal: wajib kepala baru bila masih ada yang tinggal", () => {
    assert.equal(validateDeparture(death({ residentIds: [1] }), ctx()).newSourceHead, DEPARTURE_MESSAGES.sourceHeadLeaves);
    assert.equal(validateDeparture(death({ residentIds: [1], newSourceHeadId: 2 }), ctx()).newSourceHead, undefined);
  });

  it("yang sudah meninggal/pindah tidak bisa dicatat meninggal lagi", () => {
    assert.match(validateDeparture(death({ residentIds: [5] }), ctx()).byMember[5], /sudah meninggal atau pindah/);
  });
});

describe("keluar: pembacaan badan permintaan", () => {
  it("badan salah bentuk, jenis tak dikenal, atau id tidak sah ditolak", () => {
    assert.equal(coerceDepartureInput(null), null);
    assert.equal(coerceDepartureInput({ residentIds: [1] }), null);
    assert.equal(coerceDepartureInput({ type: "BIRTH", residentIds: [1] }), null);
    assert.equal(coerceDepartureInput({ type: "DEATH", residentIds: ["x"] }), null);
    assert.equal(coerceDepartureInput({ type: "DEATH", residentIds: [-1] }), null);
  });

  it("isian dirapikan", () => {
    const r = coerceDepartureInput({ type: "MOVE_OUT", effectiveDate: "2026-11-01", destination: "  Malang ", residentIds: [1, "2"], newSourceHeadId: "3" });
    assert.deepEqual(r, { type: "MOVE_OUT", effectiveDate: "2026-11-01", destination: "Malang", cause: "", certificateNumber: "", residentIds: [1, 2], newSourceHeadId: 3 });
  });
});

const NIK_BIRTH = "3508075501260001";
const NIK_ADULT = "3508071501900002";
const arrival = (o: Partial<ArrivalInput> = {}, p: Partial<ArrivalInput["person"]> = {}): ArrivalInput => {
  const base = emptyArrivalInput("BIRTH");
  return { ...base, effectiveDate: "2026-01-15", person: { ...base.person, name: "Bayi Budi", nik: NIK_BIRTH, gender: "Perempuan", birthplace: "Lumajang", ...p }, ...o };
};
const datang = (p: Partial<ArrivalInput["person"]> = {}, o: Partial<ArrivalInput> = {}): ArrivalInput => {
  const base = emptyArrivalInput("MOVE_IN");
  return { ...base, effectiveDate: "2026-10-01", origin: "Kab. Malang", person: { ...base.person, name: "Joko", nik: NIK_ADULT, gender: "Laki-laki", birthplace: "Malang", birthDate: "1990-01-15", familyRole: "Famili Lain", ...p }, ...o };
};

describe("lahir / datang: validasi (aturan Buku Mutasi tahap penerapan)", () => {
  it("bayi lahir dengan NIK lengkap lolos; KK diambil dari KK yang dibuka", () => {
    assert.deepEqual(validateArrival(arrival(), KK, NOW), []);
    const m = arrivalToMutation(arrival(), KK);
    assert.equal(m.type, "BIRTH");
    assert.equal(m.details.newResident?.kk, KK);
    assert.equal(m.details.newResident?.birthDate, "2026-01-15");
  });

  it("langsung berlaku, jadi NIK bayi wajib sejak awal", () => {
    assert.match(validateArrival(arrival({}, { nik: "" }), KK, NOW).join("|"), /NIK wajib 16 digit/);
  });

  it("nama, jenis kelamin, tempat lahir wajib; tanggal tidak boleh di masa depan", () => {
    const e = validateArrival(arrival({ effectiveDate: "2026-12-01" }, { name: "", gender: "", birthplace: "" }), KK, NOW).join("|");
    assert.match(e, /Nama wajib/);
    assert.match(e, /Jenis kelamin wajib/);
    assert.match(e, /Tempat lahir wajib/);
    assert.match(e, /tidak boleh di masa depan/);
  });

  it("tanggal lahir dan jenis kelamin harus cocok dengan NIK", () => {
    assert.match(validateArrival(arrival({}, { gender: "Laki-laki" }), KK, NOW).join("|"), /Jenis kelamin tidak cocok/);
    assert.match(validateArrival(arrival({ effectiveDate: "2026-01-16" }), KK, NOW).join("|"), /Tanggal lahir tidak cocok/);
  });

  it("datang: asal, tanggal lahir, NIK wajib; tanggal lahir tidak setelah tanggal datang", () => {
    assert.deepEqual(validateArrival(datang(), KK, NOW), []);
    assert.match(validateArrival(datang({}, { origin: "" }), KK, NOW).join("|"), /Asal daerah wajib/);
    assert.match(validateArrival(datang({ birthDate: "" }), KK, NOW).join("|"), /Tanggal lahir tidak valid/);
    assert.match(validateArrival(datang({ birthDate: "1990-01-15" }, { effectiveDate: "1989-01-01" }), KK, NOW).join("|"), /setelah tanggal datang/);
  });

  it("KK yang bukan 16 angka (data lama) ditolak dengan pesan yang menyebut KK", () => {
    assert.match(validateArrival(arrival(), "12345", NOW).join("|"), /bukan 16 angka/);
  });
});

describe("lahir / datang: pembacaan badan permintaan", () => {
  it("badan salah bentuk atau jenis keluar ditolak", () => {
    assert.equal(coerceArrivalInput(null), null);
    assert.equal(coerceArrivalInput({ type: "BIRTH" }), null);
    assert.equal(coerceArrivalInput({ type: "DEATH", person: {} }), null);
  });

  it("isian dirapikan; NIK hanya angka maksimal 16", () => {
    const r = coerceArrivalInput({ type: "BIRTH", effectiveDate: "2026-01-15", person: { name: "  Bayi ", nik: "3508-0755 0126 0001999", gender: "X", familyRole: "Anak" } });
    assert.equal(r?.person.name, "Bayi");
    assert.equal(r?.person.nik, "3508075501260001");
    assert.equal(r?.person.gender, "");
  });
});

describe("izin API: mutasi anggota dari Detail KK", () => {
  it("dihitung sebagai UPDATE warga, termasuk path ter-encode", () => {
    assert.deepEqual(resolveApiPermission("/api/kk/3508070101100011/mutasi", "POST"), { resource: "residents", action: "update" });
    assert.deepEqual(resolveApiPermission("/api/kk/12/mutasi", "POST"), { resource: "residents", action: "update" });
    assert.deepEqual(resolveApiPermission("/api/kk/%33508070101100011/mutasi", "POST"), { resource: "residents", action: "update" });
  });
});

describe("panel Pecah KK / Mutasi (render awal)", () => {
  const hh = (members: Array<{ id: number; active: boolean }>) => ({
    kk: KK,
    members: members.map((m) => ({ ...m, name: `W${m.id}`, nikLast4: "0001", familyRole: m.id === 1 ? "Kepala Keluarga" : "Anak" })),
  });
  const render = (h: ReturnType<typeof hh>, allowed?: boolean) => renderToStaticMarkup(createElement(SplitHouseholdPanel, { household: h, onDone: () => {}, allowed }));

  it("tampil sebagai tombol 'Pecah KK / Mutasi' bila ada anggota aktif, termasuk KK beranggota satu", () => {
    assert.match(render(hh([{ id: 1, active: true }])), /<button[^>]*>.*Pecah KK \/ Mutasi/s);
    assert.match(render(hh([{ id: 1, active: true }, { id: 2, active: true }])), /<button[^>]*>.*Pecah KK \/ Mutasi/s);
  });

  it("tidak tampil bila tak ada anggota aktif atau tanpa izin", () => {
    assert.equal(render(hh([{ id: 1, active: false }, { id: 2, active: false }])), "");
    assert.equal(render(hh([{ id: 1, active: true }]), false), "");
  });
});
