import type { Prisma, PrismaClient } from "@prisma/client";
import { maskEmail, maskNik, maskPhone } from "./mask";
import { accountActivity, accountKey, laterDate } from "../activity";
import { PAGE_SIZE, type AccountSearch, type ResidentSearch } from "./validate";

/** Pencarian lintas desa untuk Pusat Akun. Selalu berbatas (PAGE_SIZE), data pribadi tersamar. */

export type StaffRow = {
  kind: "staff";
  id: number;
  name: string;
  emailMasked: string;
  role: string;
  village: { id: number; code: string; name: string };
  status: "active" | "inactive";
  lastLogin: string | null;
  /** Terbaru dari login, pemakaian mobile, dan tindakan tulis di web (lihat lib/platform/activity.ts). */
  lastActiveAt: string | null;
  createdAt: string;
};
export type CitizenRow = {
  kind: "citizen";
  id: number;
  name: string;
  username: string;
  village: { id: number; code: string; name: string };
  /** active | inactive (dibekukan/dihapus) | pending */
  status: "active" | "inactive" | "pending";
  locked: boolean;
  lastLogin: string | null;
  lastActiveAt: string | null;
  createdAt: string;
};
export type AccountRow = StaffRow | CitizenRow;
export type AccountSearchResult = { rows: AccountRow[]; total: number; page: number; pageSize: number };

/** Alamat email LENGKAP (bukan potongan): hanya ini yang boleh dicocokkan ke kolom email asli. */
export const isFullEmail = (q: string) => q.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(q);

/**
 * Email di respons hanya tersamar. Pencocokan awalan pada email asli (b, bu, bud...) + filter desa akan memulihkan email utuh
 * karakter demi karakter, jadi email hanya dicocokkan PERSIS bila `q` adalah alamat lengkap; awalan hanya untuk nama & kode desa.
 */
function staffWhere(s: AccountSearch): Prisma.UserWhereInput | null {
  if (s.status === "pending" || s.status === "locked") return null; // konsep ini hanya ada untuk akun warga
  const and: Prisma.UserWhereInput[] = [];
  if (s.villageId) and.push({ villageId: s.villageId });
  if (s.status) and.push({ isActive: s.status === "active" });
  if (s.q) {
    and.push({
      OR: [
        ...(isFullEmail(s.q) ? [{ email: s.q }] : []),
        { name: { startsWith: s.q } },
        { village: { code: { startsWith: s.q } } },
        { village: { name: { startsWith: s.q } } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

function citizenWhere(s: AccountSearch, now: Date): Prisma.CitizenAccountWhereInput {
  const and: Prisma.CitizenAccountWhereInput[] = [];
  if (s.villageId) and.push({ villageId: s.villageId });
  if (s.status === "active") and.push({ status: "ACTIVE", deletedAt: null });
  if (s.status === "inactive") and.push({ OR: [{ status: "SUSPENDED" }, { deletedAt: { not: null } }] });
  if (s.status === "pending") and.push({ status: "PENDING_VERIFY", deletedAt: null });
  if (s.status === "locked") and.push({ lockedUntil: { gt: now }, deletedAt: null });
  if (s.q) {
    and.push({
      OR: [
        { username: { startsWith: s.q } },
        { resident: { name: { startsWith: s.q } } },
        { village: { code: { startsWith: s.q } } },
        { village: { name: { startsWith: s.q } } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

const villageSel = { select: { id: true, code: true, name: true } } as const;

type Item = { row: AccountRow; name: string; village: string; login: number | null; created: number };

const staffSelect = { id: true, name: true, email: true, role: true, isActive: true, lastLogin: true, createdAt: true, village: villageSel } as const;
const citizenSelect = {
  id: true, username: true, status: true, deletedAt: true, lockedUntil: true, lastLoginAt: true, createdAt: true,
  resident: { select: { name: true } }, village: villageSel,
} as const;

type StaffRecord = Prisma.UserGetPayload<{ select: typeof staffSelect }>;
type CitizenRecord = Prisma.CitizenAccountGetPayload<{ select: typeof citizenSelect }>;

function staffItem(u: StaffRecord): Item {
  return {
    row: {
      kind: "staff", id: u.id, name: u.name, emailMasked: maskEmail(u.email), role: u.role, village: u.village,
      status: u.isActive ? "active" : "inactive", lastLogin: u.lastLogin?.toISOString() ?? null, lastActiveAt: null, createdAt: u.createdAt.toISOString(),
    },
    name: u.name, village: u.village.name, login: u.lastLogin?.getTime() ?? null, created: u.createdAt.getTime(),
  };
}

function citizenItem(c: CitizenRecord, now: Date): Item {
  return {
    row: {
      kind: "citizen", id: c.id, name: c.resident.name, username: c.username, village: c.village,
      status: c.deletedAt || c.status === "SUSPENDED" ? "inactive" : c.status === "PENDING_VERIFY" ? "pending" : "active",
      locked: Boolean(c.lockedUntil && c.lockedUntil > now && !c.deletedAt),
      lastLogin: c.lastLoginAt?.toISOString() ?? null, lastActiveAt: null, createdAt: c.createdAt.toISOString(),
    },
    name: c.resident.name, village: c.village.name, login: c.lastLoginAt?.getTime() ?? null, created: c.createdAt.getTime(),
  };
}

/** Isi `lastActiveAt` untuk baris satu halaman saja (agregat dibatasi ke id halaman ini). */
async function annotate(db: PrismaClient, rows: AccountRow[]): Promise<AccountRow[]> {
  if (rows.length === 0) return rows;
  const act = await accountActivity(db, {
    staff: rows.filter((r) => r.kind === "staff").map((r) => r.id),
    citizen: rows.filter((r) => r.kind === "citizen").map((r) => r.id),
  });
  return rows.map((r) => {
    const login = r.lastLogin ? new Date(r.lastLogin) : null;
    const best = laterDate(login, act.get(accountKey(r.kind, r.id)));
    return { ...r, lastActiveAt: best?.toISOString() ?? null };
  });
}

/** Null selalu di akhir, apa pun arahnya (akun yang belum pernah masuk/aktif tidak boleh menutupi yang aktif). */
function cmpNullable(a: number | null, b: number | null, dir: "asc" | "desc"): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === "asc" ? a - b : b - a;
}

export async function searchAccounts(db: PrismaClient, s: AccountSearch, now = new Date()): Promise<AccountSearchResult> {
  const sw = s.type === "citizen" ? null : staffWhere(s);
  const cw = s.type === "staff" ? null : citizenWhere(s, now);
  const offset = (s.page - 1) * PAGE_SIZE;

  if (s.sort === "lastActiveAt") {
    // Aktivitas tidak ada di tabel akun: ambil id + login semua akun yang cocok, gabungkan dengan agregat aktivitas,
    // urutkan di memori, lalu muat penuh hanya baris halaman ini.
    const [staff, citizens, act] = await Promise.all([
      sw ? db.user.findMany({ where: sw, select: { id: true, lastLogin: true } }) : [],
      cw ? db.citizenAccount.findMany({ where: cw, select: { id: true, lastLoginAt: true } }) : [],
      accountActivity(db),
    ]);
    const all = [
      ...staff.map((u) => ({ kind: "staff" as const, id: u.id, t: laterDate(u.lastLogin, act.get(accountKey("staff", u.id)))?.getTime() ?? null })),
      ...citizens.map((c) => ({ kind: "citizen" as const, id: c.id, t: laterDate(c.lastLoginAt, act.get(accountKey("citizen", c.id)))?.getTime() ?? null })),
    ].sort((a, b) => cmpNullable(a.t, b.t, s.dir) || a.id - b.id);
    const slice = all.slice(offset, offset + PAGE_SIZE);
    const sIds = slice.filter((x) => x.kind === "staff").map((x) => x.id);
    const cIds = slice.filter((x) => x.kind === "citizen").map((x) => x.id);
    const [sRecs, cRecs] = await Promise.all([
      sIds.length ? db.user.findMany({ where: { id: { in: sIds } }, select: staffSelect }) : [],
      cIds.length ? db.citizenAccount.findMany({ where: { id: { in: cIds } }, select: citizenSelect }) : [],
    ]);
    const byKey = new Map<string, AccountRow>([
      ...sRecs.map((u): [string, AccountRow] => [accountKey("staff", u.id), staffItem(u).row]),
      ...cRecs.map((c): [string, AccountRow] => [accountKey("citizen", c.id), citizenItem(c, now).row]),
    ]);
    const rows = slice.flatMap((x) => byKey.get(accountKey(x.kind, x.id)) ?? []);
    return { rows: await annotate(db, rows), total: all.length, page: s.page, pageSize: PAGE_SIZE };
  }

  const [sc, cc] = await Promise.all([sw ? db.user.count({ where: sw }) : 0, cw ? db.citizenAccount.count({ where: cw }) : 0]);

  if (s.sort) {
    // Urutan kolom menggabungkan dua tabel: ambil (offset + halaman) teratas dari masing-masing, gabungkan, potong.
    const n = offset + PAGE_SIZE;
    const d = s.dir;
    const staffOrder: Prisma.UserOrderByWithRelationInput[] =
      s.sort === "name" ? [{ name: d }] : s.sort === "village" ? [{ village: { name: d } }] : s.sort === "lastLogin" ? [{ lastLogin: { sort: d, nulls: "last" } }] : [{ createdAt: d }];
    const citizenOrder: Prisma.CitizenAccountOrderByWithRelationInput[] =
      s.sort === "name" ? [{ resident: { name: d } }] : s.sort === "village" ? [{ village: { name: d } }] : s.sort === "lastLogin" ? [{ lastLoginAt: { sort: d, nulls: "last" } }] : [{ createdAt: d }];
    const [staff, citizens] = await Promise.all([
      sw && sc > 0 ? db.user.findMany({ where: sw, orderBy: [...staffOrder, { id: "desc" }], take: n, select: staffSelect }) : [],
      cw && cc > 0 ? db.citizenAccount.findMany({ where: cw, orderBy: [...citizenOrder, { id: "desc" }], take: n, select: citizenSelect }) : [],
    ]);
    const items = [...staff.map(staffItem), ...citizens.map((c) => citizenItem(c, now))];
    const sortKey = s.sort;
    items.sort((a, b) => {
      const sign = d === "asc" ? 1 : -1;
      if (sortKey === "name") return sign * a.name.localeCompare(b.name, "id");
      if (sortKey === "village") return sign * a.village.localeCompare(b.village, "id");
      if (sortKey === "lastLogin") return cmpNullable(a.login, b.login, d);
      return sign * (a.created - b.created);
    });
    return { rows: await annotate(db, items.slice(offset, offset + PAGE_SIZE).map((i) => i.row)), total: sc + cc, page: s.page, pageSize: PAGE_SIZE };
  }

  // Daftar gabungan = semua staf lalu semua warga; potong jendela [offset, offset+PAGE_SIZE) lintas dua tabel.
  const staffSkip = Math.min(offset, sc);
  const staffTake = Math.max(0, Math.min(PAGE_SIZE, sc - staffSkip));
  const citizenSkip = Math.max(0, offset - sc);
  const citizenTake = Math.max(0, Math.min(PAGE_SIZE - staffTake, cc - citizenSkip));

  const [staff, citizens] = await Promise.all([
    sw && staffTake > 0
      ? db.user.findMany({ where: sw, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: staffSkip, take: staffTake, select: staffSelect })
      : [],
    cw && citizenTake > 0
      ? db.citizenAccount.findMany({ where: cw, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: citizenSkip, take: citizenTake, select: citizenSelect })
      : [],
  ]);
  const rows = [...staff.map((u) => staffItem(u).row), ...citizens.map((c) => citizenItem(c, now).row)];
  return { rows: await annotate(db, rows), total: sc + cc, page: s.page, pageSize: PAGE_SIZE };
}

// ───────────────────────────── Warga (baca-saja) ─────────────────────────────

export type ResidentRow = {
  id: number;
  name: string;
  nikMasked: string;
  phoneMasked: string;
  gender: string;
  isAlive: boolean;
  village: { id: number; code: string; name: string };
  hasCitizenAccount: boolean;
};

const RESIDENT_LIMIT = 25;

export async function searchResidents(db: PrismaClient, s: ResidentSearch): Promise<ResidentRow[]> {
  const where: Prisma.ResidentWhereInput = {
    ...(s.villageId ? { villageId: s.villageId } : {}),
    ...(s.mode === "nik" ? { nik: s.q } : { name: { startsWith: s.q } }),
  };
  const rows = await db.resident.findMany({
    where, take: RESIDENT_LIMIT, orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true, name: true, nik: true, phone: true, gender: true, isAlive: true,
      village: villageSel, citizenAccount: { select: { id: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id, name: r.name, nikMasked: maskNik(r.nik), phoneMasked: maskPhone(r.phone), gender: String(r.gender),
    isAlive: r.isAlive, village: r.village, hasCitizenAccount: Boolean(r.citizenAccount),
  }));
}
