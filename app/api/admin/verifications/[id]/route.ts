import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePlatformSession } from "@/app/api/admin/_auth";
import { requireStepUp } from "@/lib/platform/step-up";
import { auditPlatform } from "@/lib/platform/audit";
import { validateReason } from "@/lib/platform/villages/subscription";
import { getAppOrigin } from "@/lib/email/app-origin";
import { sendTransactional } from "@/lib/email/send";
import { verificationResultEmail } from "@/lib/email/templates";
import { reviewVerification } from "@/lib/village-verification/service";

/** Setujui atau tolak pengajuan. Alasan wajib: saat menyetujui diisi cara konfirmasinya (mis. menelepon kantor desa). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePlatformSession(req);
  if (!auth.ok) return auth.response;

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Body tidak valid" }, { status: 400 });

  const step = await requireStepUp(auth.admin.platformUserId, body.confirmPassword, { totpCode: body.totpCode, req });
  if (!step.ok) return step.response;
  const reason = validateReason(body.reason);
  if (!reason.ok) return NextResponse.json({ error: reason.error }, { status: 400 });
  const decision = body.decision === "approve" ? "approve" : body.decision === "reject" ? "reject" : null;
  if (!decision) return NextResponse.json({ error: "Keputusan harus 'approve' atau 'reject'." }, { status: 400 });

  const res = await reviewVerification(prisma, {
    verificationId: id,
    reviewerId: auth.admin.platformUserId,
    decision,
    note: reason.value,
    wilayahCode: typeof body.wilayahCode === "string" ? body.wilayahCode : null,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });

  const [village, submitter] = await Promise.all([
    prisma.village.findUnique({ where: { id: res.data.villageId }, select: { name: true, code: true } }),
    prisma.user.findUnique({ where: { id: res.data.submittedById }, select: { email: true } }),
  ]);
  await auditPlatform(req, { platformUserId: auth.admin.platformUserId, email: auth.admin.email }, {
    action: decision === "approve" ? "village.verification_approve" : "village.verification_reject",
    targetType: "village",
    targetId: res.data.villageId,
    villageId: res.data.villageId,
    summary: `${decision === "approve" ? "Menyetujui" : "Menolak"} verifikasi ${village?.name} (${village?.code}). Alasan: ${reason.value}`,
    metadata: { verificationId: id, reason: reason.value },
  });

  if (submitter && village) {
    void sendTransactional({
      template: "verification",
      to: submitter.email,
      content: verificationResultEmail({
        villageName: village.name,
        approved: decision === "approve",
        note: decision === "approve" ? null : reason.value,
        url: `${getAppOrigin()}/verifikasi-desa`,
      }),
    });
  }
  return NextResponse.json({ ok: true, status: res.data.status });
}
