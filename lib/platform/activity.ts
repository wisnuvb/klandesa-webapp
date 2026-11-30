import type { PrismaClient } from "@prisma/client";

/**
 * "Aktif terakhir" untuk panel platform. BEDA dari "masuk terakhir" (`lastLogin`): login hanya tercatat saat kredensial dipakai,
 * sedangkan sesi web (JWT) dan sesi mobile bisa berjalan berhari-hari tanpa login ulang. Aktivitas = yang terbaru dari
 *  - login (staf: User.lastLogin, warga: CitizenAccount.lastLoginAt),
 *  - pemakaian aplikasi mobile (MobileSession.lastUsedAt, ikut maju tiap token diperbarui ±15 menit sekali selama dipakai),
 *  - tindakan tulis staf di web (AuditLog.createdAt; hanya perubahan data, bukan sekadar membuka halaman).
 * Membaca halaman saja di web tidak tercatat di mana pun, jadi staf yang hanya melihat-lihat bisa tampak kurang aktif.
 */

export const DAY_MS = 86_400_000;

export type ActivityBand = "active" | "low" | "inactive" | "never";
export const ACTIVITY_BANDS: readonly ActivityBand[] = ["active", "low", "inactive", "never"];

/** Aktif ≤ 7 hari, kurang aktif ≤ 30 hari, selebihnya tidak aktif; tanpa jejak = never. */
export function activityBand(d: Date | null | undefined, now = Date.now()): ActivityBand {
  if (!d) return "never";
  const days = (now - d.getTime()) / DAY_MS;
  if (days <= 7) return "active";
  if (days <= 30) return "low";
  return "inactive";
}

const later = (a: Date | null | undefined, b: Date | null | undefined): Date | null => {
  if (!a) return b ?? null;
  if (!b) return a;
  return b > a ? b : a;
};

export type VillageActivity = { lastLoginAt: Date | null; lastActiveAt: Date | null };

/** Per desa. Tanpa `villageIds` = semua desa (dipakai saat mengurutkan/menyaring menurut aktivitas). */
export async function villageActivity(db: PrismaClient, villageIds?: number[]): Promise<Map<number, VillageActivity>> {
  const scope = villageIds ? { villageId: { in: villageIds } } : {};
  const [staff, citizens, sessions, audits] = await Promise.all([
    db.user.groupBy({ by: ["villageId"], where: { ...scope, lastLogin: { not: null } }, _max: { lastLogin: true } }),
    db.citizenAccount.groupBy({ by: ["villageId"], where: { ...scope, lastLoginAt: { not: null } }, _max: { lastLoginAt: true } }),
    db.mobileSession.groupBy({ by: ["villageId"], where: scope, _max: { lastUsedAt: true } }),
    db.auditLog.groupBy({
      by: ["villageId"],
      where: villageIds ? { villageId: { in: villageIds } } : { villageId: { not: null } },
      _max: { createdAt: true },
    }),
  ]);
  const map = new Map<number, VillageActivity>();
  const slot = (id: number) => {
    let v = map.get(id);
    if (!v) map.set(id, (v = { lastLoginAt: null, lastActiveAt: null }));
    return v;
  };
  for (const r of staff) { const s = slot(r.villageId); s.lastLoginAt = later(s.lastLoginAt, r._max.lastLogin); }
  for (const r of citizens) { const s = slot(r.villageId); s.lastLoginAt = later(s.lastLoginAt, r._max.lastLoginAt); }
  for (const s of map.values()) s.lastActiveAt = s.lastLoginAt;
  for (const r of sessions) { const s = slot(r.villageId); s.lastActiveAt = later(s.lastActiveAt, r._max.lastUsedAt); }
  for (const r of audits) { if (r.villageId != null) { const s = slot(r.villageId); s.lastActiveAt = later(s.lastActiveAt, r._max.createdAt); } }
  return map;
}

/** Kunci peta akun: "staff:12" / "citizen:7". Tanpa id = semua akun. */
export const accountKey = (kind: "staff" | "citizen", id: number) => `${kind}:${id}`;

export async function accountActivity(
  db: PrismaClient,
  ids?: { staff: number[]; citizen: number[] },
): Promise<Map<string, Date>> {
  const [sessions, audits] = await Promise.all([
    ids
      ? db.mobileSession.groupBy({
          by: ["accountType", "accountId"],
          where: {
            OR: [
              ...(ids.staff.length ? [{ accountType: "staff", accountId: { in: ids.staff } }] : []),
              ...(ids.citizen.length ? [{ accountType: "citizen", accountId: { in: ids.citizen } }] : []),
            ],
          },
          _max: { lastUsedAt: true },
        })
      : db.mobileSession.groupBy({ by: ["accountType", "accountId"], _max: { lastUsedAt: true } }),
    !ids || ids.staff.length
      ? db.auditLog.groupBy({
          by: ["userId"],
          where: ids ? { userId: { in: ids.staff } } : { userId: { not: null } },
          _max: { createdAt: true },
        })
      : [],
  ]);
  const map = new Map<string, Date>();
  const put = (k: string, d: Date | null | undefined) => {
    const m = later(map.get(k), d);
    if (m) map.set(k, m);
  };
  for (const r of sessions) {
    if (r.accountType === "staff" || r.accountType === "citizen") put(accountKey(r.accountType, r.accountId), r._max.lastUsedAt);
  }
  for (const r of audits) if (r.userId != null) put(accountKey("staff", r.userId), r._max.createdAt);
  return map;
}

export { later as laterDate };
