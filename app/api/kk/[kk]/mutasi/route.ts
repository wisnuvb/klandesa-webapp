import { NextRequest, NextResponse } from "next/server";
import { requireVillageApiContext } from "@/lib/api-village-context";
import { auditWeb } from "@/lib/audit/web-audit";
import { prisma } from "@/lib/prisma";
import { addArrival } from "@/lib/kependudukan/arrival-service";
import { checkDeparture, departFamily } from "@/lib/kependudukan/departure-service";
import { isVillageSubscriptionActive, subscriptionBlockedResponse } from "@/lib/subscription";
import { resolveKkKey } from "@/lib/kependudukan/kk-list-service";
import { roleCan } from "@/lib/permissions";

/**
 * Mutasi anggota satu KK dari Detail KK, langsung berlaku (tanpa pengajuan). Pecah KK ke nomor KK baru punya rute sendiri (/pecah).
 * Body: { type, effectiveDate, ... } dengan `type`:
 *  - "MOVE_OUT" / "DEATH": { destination | cause, certificateNumber, residentIds: number[], newSourceHeadId? } (banyak anggota sekaligus).
 *  - "BIRTH" / "MOVE_IN": { origin?, person: { name, nik, gender, birthplace, birthDate?, familyRole, religion?, address? } } (warga baru masuk KK ini).
 * `?periksa=1` hanya memeriksa (tanpa menulis) dan mengembalikan `issues`; hanya untuk MOVE_OUT/DEATH.
 * Izin: residents:update (peta izin API). Atomik: gagal sebagian = tidak ada yang berubah. MOVE_OUT/DEATH bekerja di semua desa;
 * BIRTH/MOVE_IN butuh Kependudukan v2. Buku Mutasi dan sinkronisasi rumah tangga ikut hanya bila Kependudukan v2 aktif.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ kk: string }> }) {
  try {
    const guard = await requireVillageApiContext(req);
    if (!guard.ok) return guard.response;
    const { ctx } = guard;
    if (!isVillageSubscriptionActive(ctx.village)) return subscriptionBlockedResponse(ctx.village);

    // `[kk]` boleh berupa `ref` (id salah satu anggota; halaman /data-kk tidak menerima nomor KK utuh) atau nomor KK.
    const { kk: key } = await params;
    const kk = await resolveKkKey(prisma, ctx.village.id, key);
    if (!kk) return NextResponse.json({ error: "KK tidak ditemukan." }, { status: 404 });
    const body = await req.json().catch(() => null);
    const type = body && typeof body === "object" ? (body as { type?: unknown }).type : null;

    if (type === "BIRTH" || type === "MOVE_IN") {
      // Menambah warga baru: gerbang rute hanya memeriksa "update", jadi izin "tambah warga" dicek di sini.
      if (!roleCan("residents", "create", ctx.dbUser)) return NextResponse.json({ error: "Peran Anda tidak boleh menambah warga baru." }, { status: 403 });
      const r = await addArrival(prisma, { village: ctx.village, userId: ctx.userId ?? null, sourceKk: kk, body });
      if (!r.ok) return NextResponse.json({ error: r.error, ...(r.errors ? { errors: r.errors } : {}) }, { status: r.status });
      // Tanpa NIK, nama, atau alamat: hanya jenis dan 4 digit akhir KK.
      await auditWeb(req, ctx, "create", "residents", `kk-${r.data.sourceKk.slice(-4)}`, { via: "mutasi-kk", type: r.data.type, kkLast4: r.data.sourceKk.slice(-4) });
      return NextResponse.json({ success: true, resident: r.data.resident });
    }
    if (type !== "MOVE_OUT" && type !== "DEATH") return NextResponse.json({ error: "Jenis mutasi tidak dikenal." }, { status: 400 });

    if (req.nextUrl.searchParams.get("periksa") === "1") {
      const c = await checkDeparture(prisma, ctx.village.id, kk, body);
      if (c === "not_found") return NextResponse.json({ error: "KK tidak ditemukan." }, { status: 404 });
      if (!c) return NextResponse.json({ error: "Data mutasi tidak valid." }, { status: 400 });
      return NextResponse.json({ issues: c.issues, blocking: c.blocking });
    }

    const r = await departFamily(prisma, { village: ctx.village, userId: ctx.userId ?? null, sourceKk: kk, body });
    if (!r.ok) return NextResponse.json({ error: r.error, ...(r.issues ? { issues: r.issues } : {}) }, { status: r.status });

    // Tanpa NIK, nama, atau tujuan: hanya jenis, jumlah, dan 4 digit akhir KK.
    await auditWeb(req, ctx, type === "DEATH" ? "death" : "move_out", "residents", `kk-${r.data.sourceKk.slice(-4)}`, {
      kkLast4: r.data.sourceKk.slice(-4),
      type: r.data.type,
      count: r.data.moved.length,
      newSourceHead: r.data.newSourceHeadId != null,
    });
    return NextResponse.json({ success: true, moved: r.data.moved, mutations: r.data.mutations });
  } catch (e) {
    console.error("POST /api/kk/[kk]/mutasi error:", e);
    return NextResponse.json({ error: "Gagal mencatat mutasi" }, { status: 500 });
  }
}
