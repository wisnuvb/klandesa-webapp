"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileText, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StepUpDialog, type StepUpSubmit } from "@/components/admin/StepUpDialog";
import { apiJson, formatWib } from "@/components/admin/security/api";
import { DOCUMENT_LABELS, type DocumentKind } from "@/lib/village-verification/documents";

type Row = {
  id: number;
  status: "PENDING" | "APPROVED" | "REJECTED";
  position: string;
  contactPhone: string;
  officialContact: string | null;
  wilayahCode: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  documents: Array<{ index: number; kind: DocumentKind; name: string }>;
  village: { id: number; code: string; name: string; district: string; regency: string; province: string; email: string | null };
  submitter: { name: string; email: string } | null;
  similarVillages: Array<{ id: number; code: string; name: string }>;
};

const TABS = [
  { value: "PENDING", label: "Menunggu" },
  { value: "APPROVED", label: "Disetujui" },
  { value: "REJECTED", label: "Ditolak" },
] as const;

export function VerificationQueue() {
  const [status, setStatus] = useState<(typeof TABS)[number]["value"]>("PENDING");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [action, setAction] = useState<{ row: Row; decision: "approve" | "reject" } | null>(null);

  const load = useCallback(
    () =>
      apiJson<{ items: Row[]; pendingCount: number }>(`/api/admin/verifications?status=${status}`)
        .then((r) => {
          setError(null);
          setRows(r.items);
          setPending(r.pendingCount);
        })
        .catch((e) => {
          setRows([]);
          setError(e instanceof Error ? e.message : "Gagal memuat antrean.");
        }),
    [status],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(v: StepUpSubmit) {
    if (!action) return;
    await apiJson(`/api/admin/verifications/${action.row.id}`, {
      method: "PATCH",
      body: { ...v, decision: action.decision, wilayahCode: codes[action.row.id] ?? action.row.wilayahCode ?? "" },
    });
    await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status pengajuan">
        {TABS.map((t) => (
          <Button key={t.value} type="button" size="sm" variant={status === t.value ? "default" : "outline"} aria-pressed={status === t.value} onClick={() => { if (t.value !== status) { setRows(null); setStatus(t.value); } }}>
            {t.label}
            {t.value === "PENDING" && pending > 0 ? ` (${pending})` : ""}
          </Button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {rows === null && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Memuat" />}
      {rows?.length === 0 && !error && <p className="text-sm text-muted-foreground">Tidak ada pengajuan.</p>}

      {rows?.map((r) => (
        <Card key={r.id}>
          <CardContent className="space-y-3 pt-6 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <Link href={`/admin/desa/${r.village.id}`} className="text-base font-semibold hover:underline">
                  Desa {r.village.name}
                </Link>
                <p className="text-muted-foreground">
                  Kec. {r.village.district}, {r.village.regency}, {r.village.province} · {r.village.code}
                </p>
              </div>
              <Badge variant="outline">Diajukan {formatWib(r.createdAt)}</Badge>
            </div>

            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">Pengaju</dt>
              <dd>{r.submitter ? `${r.submitter.name} (${r.submitter.email})` : "-"} · {r.position}</dd>
              <dt className="text-muted-foreground">WhatsApp</dt>
              <dd>{r.contactPhone}</dd>
              <dt className="text-muted-foreground">Kontak resmi desa</dt>
              <dd>{r.officialContact ?? "-"}</dd>
              {r.reviewNote && (
                <>
                  <dt className="text-muted-foreground">Catatan peninjau</dt>
                  <dd>{r.reviewNote}</dd>
                </>
              )}
            </dl>

            {r.similarVillages.length > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                Perhatian: sudah ada akun desa dengan nama dan kabupaten yang sama ({r.similarVillages.map((s) => s.code).join(", ")}). Pastikan ini bukan akun tandingan.
              </p>
            )}

            <ul className="flex flex-wrap gap-2">
              {r.documents.map((d) => (
                <li key={d.index}>
                  <Button asChild size="sm" variant="outline">
                    <a href={`/api/admin/verifications/${r.id}/documents/${d.index}`} target="_blank" rel="noopener noreferrer" title={d.name}>
                      <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
                      {d.kind === "sk_jabatan" ? "SK jabatan" : "Surat penunjukan"}
                      <span className="sr-only">: {DOCUMENT_LABELS[d.kind]}</span>
                    </a>
                  </Button>
                </li>
              ))}
            </ul>

            {r.status === "PENDING" && (
              <div className="flex flex-wrap items-end gap-2 border-t pt-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`wilayah-${r.id}`}>Kode wilayah desa</Label>
                  <Input
                    id={`wilayah-${r.id}`}
                    className="w-44 font-mono"
                    placeholder="33.13.12.2001"
                    value={codes[r.id] ?? r.wilayahCode ?? ""}
                    onChange={(e) => setCodes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  />
                </div>
                <Button type="button" onClick={() => setAction({ row: r, decision: "approve" })}>Setujui</Button>
                <Button type="button" variant="outline" onClick={() => setAction({ row: r, decision: "reject" })}>Tolak</Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      <StepUpDialog
        open={action !== null}
        onOpenChange={(open) => !open && setAction(null)}
        title={action?.decision === "approve" ? `Setujui Desa ${action.row.village.name}` : `Tolak Desa ${action?.row.village.name ?? ""}`}
        description={
          action?.decision === "approve"
            ? "Desa bisa mengimpor data warga, muncul di aplikasi warga, dan menerbitkan halaman publik. Isi alasan dengan cara Anda mengonfirmasinya (mis. menelepon kantor desa)."
            : "Desa tetap dalam mode coba dan bisa mengajukan ulang. Alasan ini dikirim ke email pengaju, jadi tulis untuk dibaca mereka."
        }
        confirmLabel={action?.decision === "approve" ? "Setujui" : "Tolak"}
        destructive={action?.decision === "reject"}
        onConfirm={decide}
      />
    </div>
  );
}
