import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePlatformSession } from "@/app/api/admin/_auth";
import type { VerificationDocument } from "@/lib/village-verification/documents";

const STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;

/** Antrean verifikasi desa. PENDING: yang paling lama menunggu di atas. */
export async function GET(req: NextRequest) {
  const auth = await requirePlatformSession(req);
  if (!auth.ok) return auth.response;

  const wanted = req.nextUrl.searchParams.get("status") ?? "PENDING";
  const status = (STATUSES as readonly string[]).includes(wanted) ? wanted : "PENDING";

  const [rows, pendingCount] = await Promise.all([
    prisma.villageVerification.findMany({
      where: { status },
      orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
      take: 50,
      include: { village: { select: { id: true, code: true, name: true, district: true, regency: true, province: true, email: true, phone: true, createdAt: true } } },
    }),
    prisma.villageVerification.count({ where: { status: "PENDING" } }),
  ]);

  const submitters = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.submittedById) } },
    select: { id: true, name: true, email: true },
  });
  const submitterById = new Map(submitters.map((u) => [u.id, u]));

  // Peringatan akun ganda: desa lain dengan nama dan kabupaten sama (desa lama tidak punya kode wilayah).
  const similar = rows.length
    ? await prisma.village.findMany({
        where: { OR: rows.map((r) => ({ name: r.village.name, regency: r.village.regency, id: { not: r.villageId } })) },
        select: { id: true, code: true, name: true, regency: true },
        take: 100,
      })
    : [];

  return NextResponse.json(
    {
      pendingCount,
      items: rows.map((r) => ({
        id: r.id,
        status: r.status,
        position: r.position,
        contactPhone: r.contactPhone,
        officialContact: r.officialContact,
        wilayahCode: r.wilayahCode,
        reviewNote: r.reviewNote,
        createdAt: r.createdAt.toISOString(),
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        documents: (r.documents as unknown as VerificationDocument[]).map((d, index) => ({ index, kind: d.kind, name: d.name, mime: d.mime, size: d.size })),
        village: r.village,
        submitter: submitterById.get(r.submittedById) ?? null,
        similarVillages: similar.filter(
          (s) => s.id !== r.villageId && s.name.toLowerCase() === r.village.name.toLowerCase() && s.regency.toLowerCase() === r.village.regency.toLowerCase(),
        ),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
