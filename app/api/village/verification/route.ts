import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireVillageApiContext } from "@/lib/api-village-context";
import { auditWeb } from "@/lib/audit/web-audit";
import { notifyOwnerVerificationSubmitted } from "@/lib/notifications/owner-notify";
import { checkRateLimitDb, limiterKey } from "@/lib/mobile/rate-limit";
import { submitVerification } from "@/lib/village-verification/service";
import { UNVERIFIED_RESIDENT_LIMIT } from "@/lib/village-verification/status";

/** Status verifikasi desa sendiri. */
export async function GET(req: NextRequest) {
  const loaded = await requireVillageApiContext(req);
  if (!loaded.ok) return loaded.response;
  const { village, dbUser, userId } = loaded.ctx;

  const [user, latest, residentCount] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } }),
    prisma.villageVerification.findFirst({
      where: { villageId: village.id },
      orderBy: { id: "desc" },
      select: { status: true, reviewNote: true, createdAt: true, position: true },
    }),
    prisma.resident.count({ where: { villageId: village.id } }),
  ]);

  return NextResponse.json(
    {
      status: village.verificationStatus,
      village: { name: village.name, district: village.district, regency: village.regency },
      canSubmit: dbUser.role === "admin",
      email: user?.email ?? null,
      emailVerified: Boolean(user?.emailVerifiedAt),
      latest,
      residentCount,
      residentLimit: UNVERIFIED_RESIDENT_LIMIT,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  try {
    const loaded = await requireVillageApiContext(req);
    if (!loaded.ok) return loaded.response;
    const { ctx } = loaded;

    const rl = await checkRateLimitDb(limiterKey("verif-submit", ctx.village.id), { max: 5, windowMs: 60 * 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Terlalu banyak pengajuan. Coba lagi nanti." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
    }

    const body = await req.json().catch(() => null);
    const res = await submitVerification(prisma, { villageId: ctx.village.id, userId: ctx.userId, body });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });

    await auditWeb(req, ctx, "create", "village_verification", res.data.id, {});
    const b = body as { position?: unknown; contactPhone?: unknown };
    void notifyOwnerVerificationSubmitted({
      villageName: ctx.village.name,
      villageCode: ctx.village.code,
      position: String(b.position ?? ""),
      contactPhone: String(b.contactPhone ?? ""),
    });
    return NextResponse.json({ ok: true, id: res.data.id }, { status: 201 });
  } catch (e) {
    console.error("POST /api/village/verification error:", e);
    return NextResponse.json({ error: "Terjadi kesalahan server" }, { status: 500 });
  }
}
