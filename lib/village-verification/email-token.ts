/**
 * Tautan konfirmasi email pemilik akun. Tanpa tabel: token bertanda tangan HMAC yang terikat pada id akun, alamat email,
 * dan masa berlaku, sehingga tidak bisa dipakai untuk akun lain atau setelah email berubah. Token ini HANYA membuktikan
 * penguasaan kotak surat; ia tidak bisa dipakai masuk atau mengubah kata sandi.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { requireAuthSecret } from "@/lib/auth-secret";

export const EMAIL_CONFIRM_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sign(userId: number, email: string, expiresAt: number): string {
  return createHmac("sha256", requireAuthSecret()).update(`email-confirm|${userId}|${email.toLowerCase()}|${expiresAt}`).digest("base64url");
}

export function createEmailConfirmToken(userId: number, email: string, now = Date.now()): string {
  const expiresAt = now + EMAIL_CONFIRM_TTL_MS;
  return `${userId}.${expiresAt}.${sign(userId, email, expiresAt)}`;
}

export function parseEmailConfirmToken(token: string): { userId: number; expiresAt: number; signature: string } | null {
  const m = /^(\d{1,10})\.(\d{10,16})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  return { userId: Number(m[1]), expiresAt: Number(m[2]), signature: m[3] };
}

export function verifyEmailConfirmToken(token: string, email: string, now = Date.now()): boolean {
  const p = parseEmailConfirmToken(token);
  if (!p || p.expiresAt <= now) return false;
  const expected = Buffer.from(sign(p.userId, email, p.expiresAt));
  const given = Buffer.from(p.signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function emailConfirmUrl(origin: string, userId: number, email: string): string {
  return `${origin}/api/auth/confirm-email?token=${createEmailConfirmToken(userId, email)}`;
}
