import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePlatformSession } from "@/app/api/admin/_auth";
import { auditPlatformStrict } from "@/lib/platform/audit";
import type { VerificationDocument } from "@/lib/village-verification/documents";
import { getDocument } from "@/lib/village-verification/storage";

export const runtime = "nodejs";

/** Buka satu dokumen verifikasi. Memuat data pribadi perangkat desa, jadi setiap pembukaan dicatat lebih dulu. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; index: string }> }) {
  const auth = await requirePlatformSession(req);
  if (!auth.ok) return auth.response;

  const p = await params;
  const id = Number(p.id);
  const index = Number(p.index);
  if (!Number.isInteger(id) || !Number.isInteger(index) || index < 0) return NextResponse.json({ error: "Alamat tidak valid" }, { status: 400 });

  const row = await prisma.villageVerification.findUnique({ where: { id }, select: { villageId: true, documents: true } });
  const doc = (row?.documents as unknown as VerificationDocument[] | undefined)?.[index];
  if (!row || !doc) return NextResponse.json({ error: "Dokumen tidak ditemukan" }, { status: 404 });

  try {
    await auditPlatformStrict(req, { platformUserId: auth.admin.platformUserId, email: auth.admin.email }, {
      action: "village.verification_view_document",
      targetType: "village",
      targetId: row.villageId,
      villageId: row.villageId,
      summary: `Membuka dokumen verifikasi (${doc.kind})`,
      metadata: { verificationId: id, kind: doc.kind },
    });
    const bytes = await getDocument(doc.key);
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": doc.mime,
        "Content-Disposition": `inline; filename="${doc.kind}${doc.key.slice(doc.key.lastIndexOf("."))}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    console.error("[verification] gagal membuka dokumen:", e);
    return NextResponse.json({ error: "Gagal membuka dokumen" }, { status: 502 });
  }
}
