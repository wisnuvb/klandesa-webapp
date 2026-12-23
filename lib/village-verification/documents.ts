/** Aturan berkas verifikasi (murni). Berkas disimpan privat; kunci objek terikat pada desa pemiliknya. */

export const DOCUMENT_KINDS = ["sk_jabatan", "surat_penunjukan"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  sk_jabatan: "SK jabatan pendaftar",
  surat_penunjukan: "Surat penunjukan berkop desa, bertanda tangan dan berstempel kepala desa",
};

export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export type VerificationDocument = { kind: DocumentKind; key: string; name: string; mime: string; size: number };

const MIME_BY_EXT: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png" };

export function isDocumentKind(v: unknown): v is DocumentKind {
  return typeof v === "string" && (DOCUMENT_KINDS as readonly string[]).includes(v);
}

/** Jenis berkas dari isinya (magic bytes), bukan dari nama/klaim klien. */
export function sniffDocument(bytes: Uint8Array): { ext: "pdf" | "jpg" | "png"; mime: string } | null {
  const starts = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return { ext: "pdf", mime: MIME_BY_EXT.pdf };
  if (starts([0xff, 0xd8, 0xff])) return { ext: "jpg", mime: MIME_BY_EXT.jpg };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: "png", mime: MIME_BY_EXT.png };
  return null;
}

export function documentKey(villageId: number, uuid: string, ext: string): string {
  return `village-verification/${villageId}/${uuid}.${ext}`;
}

function isOwnKey(key: string, villageId: number): boolean {
  return new RegExp(`^village-verification/${villageId}/[0-9a-f-]{36}\\.(pdf|jpg|png)$`).test(key);
}

/** Daftar berkas dari klien: tiap jenis wajib tepat satu, kunci harus milik desa ini, mime diturunkan dari ekstensi. */
export function parseDocuments(raw: unknown, villageId: number): { ok: true; value: VerificationDocument[] } | { ok: false; error: string } {
  const list = Array.isArray(raw) ? raw : [];
  const out: VerificationDocument[] = [];
  for (const kind of DOCUMENT_KINDS) {
    const d = list.find((x) => (x as { kind?: unknown })?.kind === kind) as Partial<VerificationDocument> | undefined;
    const key = typeof d?.key === "string" ? d.key : "";
    if (!d || !isOwnKey(key, villageId)) return { ok: false, error: `Unggah ${DOCUMENT_LABELS[kind]}.` };
    out.push({
      kind,
      key,
      name: String(d.name ?? "").replace(/[^\p{L}\p{N} ._()-]+/gu, "_").slice(0, 120) || kind,
      mime: MIME_BY_EXT[key.slice(key.lastIndexOf(".") + 1)],
      size: Math.max(0, Math.min(Number(d.size) || 0, DOCUMENT_MAX_BYTES)),
    });
  }
  return { ok: true, value: out };
}
