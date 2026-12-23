/** Pengajuan dan peninjauan verifikasi desa. Semua perubahan status memakai klaim bersyarat agar aman dari balapan. */
import type { PrismaClient, Prisma } from "@prisma/client";
import { DEFAULT_AI_CREDITS } from "@/lib/ai/credits";
import { parseDocuments } from "./documents";

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });

const WILAYAH_RE = /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function submitVerification(
  db: PrismaClient,
  args: { villageId: number; userId: number; body: unknown },
): Promise<ServiceResult<{ id: number }>> {
  const body = (args.body && typeof args.body === "object" ? args.body : {}) as Record<string, unknown>;

  const user = await db.user.findFirst({ where: { id: args.userId, villageId: args.villageId }, select: { role: true, emailVerifiedAt: true } });
  if (!user || user.role !== "admin") return fail(403, "Hanya admin desa yang bisa mengajukan verifikasi.");
  if (!user.emailVerifiedAt) return fail(409, "Konfirmasi email Anda dulu lewat tautan yang kami kirim.");

  const position = clean(body.position, 120);
  const contactPhone = clean(body.contactPhone, 30);
  if (position.length < 3) return fail(400, "Isi jabatan Anda di desa.");
  if (!/^[+\d][\d\s-]{7,}$/.test(contactPhone)) return fail(400, "Isi nomor WhatsApp yang bisa dihubungi.");
  const wilayahCode = clean(body.wilayahCode, 20);
  if (wilayahCode && !WILAYAH_RE.test(wilayahCode)) return fail(400, "Kode wilayah tidak valid.");
  const docs = parseDocuments(body.documents, args.villageId);
  if (!docs.ok) return fail(400, docs.error);

  return db.$transaction(async (tx) => {
    const claimed = await tx.village.updateMany({
      where: { id: args.villageId, verificationStatus: { in: ["UNVERIFIED", "REJECTED"] } },
      data: { verificationStatus: "PENDING" },
    });
    if (claimed.count !== 1) return fail(409, "Desa ini sudah terverifikasi atau pengajuannya sedang diperiksa.");
    const row = await tx.villageVerification.create({
      data: {
        villageId: args.villageId,
        submittedById: args.userId,
        position,
        contactPhone,
        officialContact: clean(body.officialContact, 255) || null,
        wilayahCode: wilayahCode || null,
        documents: docs.value as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return { ok: true as const, data: { id: row.id } };
  });
}

export type ReviewArgs = {
  verificationId: number;
  reviewerId: number | null;
  decision: "approve" | "reject";
  note?: string | null;
  /** Kode wilayah pilihan peninjau; bila kosong memakai isian pengaju. */
  wilayahCode?: string | null;
  now?: Date;
};

class Conflict extends Error {}

export async function reviewVerification(
  db: PrismaClient,
  a: ReviewArgs,
): Promise<ServiceResult<{ villageId: number; submittedById: number; status: "APPROVED" | "REJECTED" }>> {
  const now = a.now ?? new Date();
  const row = await db.villageVerification.findUnique({ where: { id: a.verificationId } });
  if (!row) return fail(404, "Pengajuan tidak ditemukan.");
  if (row.status !== "PENDING") return fail(409, "Pengajuan ini sudah diputuskan.");

  const note = clean(a.note, 500) || null;
  const approve = a.decision === "approve";
  const wilayahCode = clean(a.wilayahCode, 20) || row.wilayahCode || "";
  if (!approve && !note) return fail(400, "Tulis alasan penolakan agar desa bisa memperbaikinya.");
  if (approve && !WILAYAH_RE.test(wilayahCode)) return fail(400, "Isi kode wilayah desa (format 33.13.12.2001) sebelum menyetujui.");

  if (approve) {
    const taken = await db.village.findFirst({
      where: { verifiedWilayahCode: wilayahCode, id: { not: row.villageId } },
      select: { name: true, code: true },
    });
    if (taken) return fail(409, `Wilayah ini sudah punya akun resmi: ${taken.name} (${taken.code}).`);
  }

  const status = approve ? ("APPROVED" as const) : ("REJECTED" as const);
  try {
    await db.$transaction(async (tx) => {
      const claimed = await tx.villageVerification.updateMany({
        where: { id: row.id, status: "PENDING" },
        data: { status, reviewNote: note, reviewedById: a.reviewerId, reviewedAt: now, ...(approve ? { wilayahCode } : {}) },
      });
      if (claimed.count !== 1) throw new Conflict("Pengajuan ini sudah diputuskan.");
      await tx.village.update({
        where: { id: row.villageId },
        data: approve
          ? { verificationStatus: "VERIFIED", verifiedAt: now, verifiedWilayahCode: wilayahCode }
          : { verificationStatus: "REJECTED" },
      });
      // Kredit AI awal diberikan sekali per desa, kepada pengaju (bukan per akun; lihat paket gratis).
      if (approve) {
        await tx.user.updateMany({
          where: { id: row.submittedById, villageId: row.villageId, aiCredits: { lt: DEFAULT_AI_CREDITS } },
          data: { aiCredits: DEFAULT_AI_CREDITS },
        });
      }
    });
  } catch (e) {
    if (e instanceof Conflict) return fail(409, e.message);
    if ((e as { code?: string }).code === "P2002") return fail(409, "Wilayah ini sudah punya akun resmi.");
    throw e;
  }
  return { ok: true, data: { villageId: row.villageId, submittedById: row.submittedById, status } };
}
