import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireVillageApiContext } from "@/lib/api-village-context";
import { auditWeb } from "@/lib/audit/web-audit";
import { getAppOrigin } from "@/lib/email/app-origin";
import { sendTransactional } from "@/lib/email/send";
import { confirmEmailEmail } from "@/lib/email/templates";
import { checkRateLimitDb, limiterKey } from "@/lib/mobile/rate-limit";
import { emailConfirmUrl } from "@/lib/village-verification/email-token";

/** Kirim ulang tautan konfirmasi email ke alamat akun yang sedang masuk. */
export async function POST(req: NextRequest) {
  const loaded = await requireVillageApiContext(req);
  if (!loaded.ok) return loaded.response;
  const { userId } = loaded.ctx;

  const rl = await checkRateLimitDb(limiterKey("email-confirm", userId), { max: 3, windowMs: 60 * 60_000 });
  if (!rl.ok) {
    return NextResponse.json({ error: "Tautan sudah beberapa kali dikirim. Coba lagi nanti." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, emailVerifiedAt: true } });
  if (!user) return NextResponse.json({ error: "Akun tidak ditemukan." }, { status: 404 });
  if (user.emailVerifiedAt) return NextResponse.json({ ok: true, alreadyVerified: true });

  const res = await sendTransactional({
    template: "email-confirm",
    to: user.email,
    dedupeMs: 2 * 60_000,
    content: confirmEmailEmail({ name: user.name, confirmUrl: emailConfirmUrl(getAppOrigin(), userId, user.email) }),
  });
  if (!res.ok && res.reason !== "duplicate") {
    return NextResponse.json({ error: "Email belum bisa dikirim. Coba lagi nanti atau hubungi Klandesa." }, { status: 503 });
  }
  await auditWeb(req, loaded.ctx, "send", "email_confirmation", userId, {});
  return NextResponse.json({ ok: true });
}
