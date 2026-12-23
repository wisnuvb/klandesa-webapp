import { NextRequest, NextResponse } from "next/server";
import { requireVillageApiContext } from "@/lib/api-village-context";
import { auditWeb } from "@/lib/audit/web-audit";
import { checkRateLimitDb, limiterKey } from "@/lib/mobile/rate-limit";
import { DOCUMENT_MAX_BYTES, documentKey, isDocumentKind, sniffDocument } from "@/lib/village-verification/documents";
import { putDocument } from "@/lib/village-verification/storage";

export const runtime = "nodejs";

/** Unggah SATU berkas verifikasi (multipart: kind, file). Disimpan privat di folder desa sendiri. */
export async function POST(req: NextRequest) {
  const loaded = await requireVillageApiContext(req);
  if (!loaded.ok) return loaded.response;
  const { village, dbUser } = loaded.ctx;
  if (dbUser.role !== "admin") return NextResponse.json({ error: "Hanya admin desa yang bisa mengunggah dokumen." }, { status: 403 });
  if (village.verificationStatus !== "UNVERIFIED" && village.verificationStatus !== "REJECTED") {
    return NextResponse.json({ error: "Desa ini sudah terverifikasi atau pengajuannya sedang diperiksa." }, { status: 409 });
  }

  const rl = await checkRateLimitDb(limiterKey("verif-upload", village.id), { max: 20, windowMs: 60 * 60_000 });
  if (!rl.ok) {
    return NextResponse.json({ error: "Terlalu banyak unggahan. Coba lagi nanti." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  }

  if (Number(req.headers.get("content-length") ?? 0) > DOCUMENT_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Ukuran berkas maksimal 5 MB." }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const kind = form?.get("kind");
  if (!isDocumentKind(kind)) return NextResponse.json({ error: "Jenis dokumen tidak dikenal." }, { status: 400 });
  if (!(file instanceof File) || file.size <= 0) return NextResponse.json({ error: "Berkas tidak ditemukan." }, { status: 400 });
  if (file.size > DOCUMENT_MAX_BYTES) return NextResponse.json({ error: "Ukuran berkas maksimal 5 MB." }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffDocument(bytes);
  if (!type) return NextResponse.json({ error: "Format harus PDF, JPG, atau PNG." }, { status: 415 });

  const key = documentKey(village.id, globalThis.crypto.randomUUID(), type.ext);
  try {
    await putDocument(key, bytes, type.mime);
  } catch (e) {
    console.error("[verification] gagal menyimpan dokumen:", e);
    return NextResponse.json({ error: "Gagal menyimpan berkas. Coba lagi." }, { status: 502 });
  }
  await auditWeb(req, loaded.ctx, "create", "village_verification_document", village.id, { kind });
  return NextResponse.json({ kind, key, name: file.name.slice(0, 120), mime: type.mime, size: bytes.length }, { status: 201 });
}
