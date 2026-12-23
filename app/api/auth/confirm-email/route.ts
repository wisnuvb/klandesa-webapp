import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAppOrigin } from "@/lib/email/app-origin";
import { checkRateLimitDb, limiterKey } from "@/lib/mobile/rate-limit";
import { clientIpOf } from "@/lib/rbac/client-ip";
import { parseEmailConfirmToken, verifyEmailConfirmToken } from "@/lib/village-verification/email-token";

/**
 * Tautan dari email: tandai email akun terbukti. Tidak membuat sesi; hanya menulis `emailVerifiedAt` lalu mengarahkan
 * ke halaman Verifikasi Desa (yang meminta masuk bila belum).
 */
export async function GET(req: NextRequest) {
  const back = (result: "ok" | "invalid") => NextResponse.redirect(`${getAppOrigin()}/verifikasi-desa?email=${result}`, 303);

  const rl = await checkRateLimitDb(limiterKey("confirm-email-ip", clientIpOf(req)), { max: 20, windowMs: 10 * 60_000 });
  if (!rl.ok) return back("invalid");

  const token = req.nextUrl.searchParams.get("token") ?? "";
  const parsed = parseEmailConfirmToken(token);
  if (!parsed) return back("invalid");
  const user = await prisma.user.findUnique({ where: { id: parsed.userId }, select: { email: true, emailVerifiedAt: true } });
  if (!user || !verifyEmailConfirmToken(token, user.email)) return back("invalid");

  if (!user.emailVerifiedAt) await prisma.user.update({ where: { id: parsed.userId }, data: { emailVerifiedAt: new Date() } });
  return back("ok");
}
