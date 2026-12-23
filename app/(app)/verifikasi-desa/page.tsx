"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { CheckCircle2, Clock, Loader2, MailCheck, ShieldCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect } from "@/components/ui/search-select";
import { apiJson } from "@/components/admin/security/api";
import { DOCUMENT_KINDS, DOCUMENT_LABELS, DOCUMENT_MAX_BYTES, type DocumentKind, type VerificationDocument } from "@/lib/village-verification/documents";
import type { VerificationStatus } from "@/lib/village-verification/status";

type State = {
  status: VerificationStatus;
  village: { name: string; district: string; regency: string };
  canSubmit: boolean;
  email: string | null;
  emailVerified: boolean;
  latest: { status: string; reviewNote: string | null; createdAt: string; position: string } | null;
  residentCount: number;
  residentLimit: number;
};

type Item = { code: string; name: string };
const LEVELS = [
  { level: "provinces", label: "Provinsi" },
  { level: "regencies", label: "Kabupaten/Kota" },
  { level: "districts", label: "Kecamatan" },
  { level: "villages", label: "Desa/Kelurahan" },
] as const;

/** Pemilih wilayah bertingkat (kode Kemendagri). Gagal memuat = dibiarkan kosong; peninjau bisa melengkapinya. */
function WilayahPicker({ onChange }: { onChange: (code: string) => void }) {
  const [picked, setPicked] = useState<string[]>(["", "", "", ""]);
  const [options, setOptions] = useState<Item[][]>([[], [], [], []]);
  const base = useId();

  const load = useCallback((index: number, parent: string) => {
    const show = (items: Item[]) => setOptions((prev) => prev.map((o, i) => (i === index ? items : o)));
    return apiJson<{ items: Item[] }>(`/api/aspirasi/wilayah?level=${LEVELS[index].level}&parent=${encodeURIComponent(parent)}`)
      .then((r) => show(r.items))
      .catch(() => show([]));
  }, []);

  useEffect(() => {
    void load(0, "");
  }, [load]);

  function pick(index: number, code: string) {
    setPicked((prev) => prev.map((v, i) => (i === index ? code : i > index ? "" : v)));
    setOptions((prev) => prev.map((o, i) => (i > index ? [] : o)));
    onChange(index === 3 ? code : "");
    if (code && index < 3) void load(index + 1, code);
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {LEVELS.map((l, i) => (
        <div key={l.level} className="space-y-1.5">
          <Label htmlFor={`${base}-${i}`}>{l.label}</Label>
          <SearchSelect
            id={`${base}-${i}`}
            className="w-full"
            value={picked[i]}
            disabled={options[i].length === 0}
            onChange={(e) => pick(i, e.target.value)}
          >
            <option value="">Pilih {l.label}</option>
            {options[i].map((o) => (
              <option key={o.code} value={o.code}>
                {o.name}
              </option>
            ))}
          </SearchSelect>
        </div>
      ))}
    </div>
  );
}

export default function VerifikasiDesaPage() {
  const ids = { position: useId(), phone: useId(), contact: useId() };
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [officialContact, setOfficialContact] = useState("");
  const [wilayahCode, setWilayahCode] = useState("");
  const [docs, setDocs] = useState<Partial<Record<DocumentKind, VerificationDocument>>>({});
  const [uploading, setUploading] = useState<DocumentKind | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await apiJson<State>("/api/village/verification"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat status verifikasi.");
    }
  }, []);

  useEffect(() => {
    void load();
    const email = new URLSearchParams(window.location.search).get("email");
    if (email === "ok") setInfo("Email Anda sudah terkonfirmasi.");
    if (email === "invalid") setError("Tautan konfirmasi tidak berlaku. Kirim ulang tautannya.");
  }, [load]);

  async function upload(kind: DocumentKind, file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > DOCUMENT_MAX_BYTES) {
      setError("Ukuran berkas maksimal 5 MB.");
      return;
    }
    setUploading(kind);
    try {
      const form = new FormData();
      form.set("kind", kind);
      form.set("file", file);
      const res = await fetch("/api/village/verification/documents", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as VerificationDocument & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal mengunggah berkas.");
      setDocs((prev) => ({ ...prev, [kind]: data }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengunggah berkas.");
    } finally {
      setUploading(null);
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  const resend = () =>
    run(async () => {
      await apiJson("/api/village/verification/email", { method: "POST", body: {} });
      setInfo("Tautan konfirmasi sudah dikirim. Cek kotak masuk dan folder spam.");
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await apiJson("/api/village/verification", {
        method: "POST",
        body: { position, contactPhone, officialContact, wilayahCode, documents: Object.values(docs) },
      });
      await load();
    });
  };

  if (!state) {
    return error ? (
      <p role="alert" className="text-sm text-destructive">{error}</p>
    ) : (
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Memuat" />
    );
  }

  const open = state.status === "UNVERIFIED" || state.status === "REJECTED";
  const ready = state.emailVerified && position.trim().length >= 3 && contactPhone.trim().length >= 8 && DOCUMENT_KINDS.every((k) => docs[k]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div aria-live="polite">
        {info && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">{info}</p>}
      </div>

      {state.status === "VERIFIED" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              Desa {state.village.name} sudah terverifikasi
            </CardTitle>
            <CardDescription>Semua fitur gratis sudah terbuka. Tidak ada yang perlu dilakukan.</CardDescription>
          </CardHeader>
        </Card>
      )}

      {state.status === "PENDING" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-600" aria-hidden="true" />
              Dokumen sedang diperiksa
            </CardTitle>
            <CardDescription>
              Tim Klandesa memeriksanya secara manual dan bisa menghubungi kantor desa untuk konfirmasi. Hasilnya dikirim ke email Anda.
              Sementara itu Anda tetap bisa mencoba aplikasi.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {open && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-sky-600" aria-hidden="true" />
                Verifikasi Desa {state.village.name}
              </CardTitle>
              <CardDescription>
                Data warga hanya boleh dikelola perwakilan resmi desa. Selama mode coba, data warga dibatasi {state.residentLimit} (sekarang{" "}
                {state.residentCount}); impor, aplikasi warga, website, dan rapor publik terbuka setelah disetujui. Tanpa biaya.
              </CardDescription>
            </CardHeader>
            {state.status === "REJECTED" && state.latest?.reviewNote && (
              <CardContent>
                <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900">
                  Pengajuan sebelumnya belum disetujui: {state.latest.reviewNote}
                </p>
              </CardContent>
            )}
          </Card>

          {!state.canSubmit ? (
            <p className="text-sm text-muted-foreground">Minta admin desa Anda yang mengajukan verifikasi.</p>
          ) : (
            <>
              {!state.emailVerified && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <MailCheck className="h-5 w-5" aria-hidden="true" />
                      Langkah 1: konfirmasi email
                    </CardTitle>
                    <CardDescription>Buka tautan yang kami kirim ke {state.email}, lalu kembali ke halaman ini.</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" disabled={busy} onClick={resend}>Kirim ulang tautan</Button>
                    <Button type="button" variant="ghost" onClick={() => void load()}>Sudah saya konfirmasi</Button>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Langkah 2: data pengaju dan dokumen</CardTitle>
                  <CardDescription>PDF, JPG, atau PNG, maksimal 5 MB per berkas. Tidak perlu KTP.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={submit} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={ids.position}>Jabatan Anda</Label>
                        <Input id={ids.position} value={position} maxLength={120} onChange={(e) => setPosition(e.target.value)} placeholder="Mis. Sekretaris Desa" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={ids.phone}>Nomor WhatsApp Anda</Label>
                        <Input id={ids.phone} type="tel" value={contactPhone} maxLength={30} onChange={(e) => setContactPhone(e.target.value)} placeholder="08xxxxxxxxxx" />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={ids.contact}>Kontak resmi kantor desa (opsional)</Label>
                      <Input id={ids.contact} value={officialContact} maxLength={255} onChange={(e) => setOfficialContact(e.target.value)} placeholder="Telepon, email, atau alamat situs resmi" />
                    </div>
                    <WilayahPicker onChange={setWilayahCode} />
                    {DOCUMENT_KINDS.map((kind) => (
                      <div key={kind} className="space-y-1.5">
                        <Label htmlFor={`doc-${kind}`}>{DOCUMENT_LABELS[kind]}</Label>
                        <Input
                          id={`doc-${kind}`}
                          type="file"
                          accept="application/pdf,image/jpeg,image/png"
                          disabled={uploading !== null}
                          onChange={(e) => void upload(kind, e.target.files?.[0])}
                        />
                        <p className="text-xs text-muted-foreground" aria-live="polite">
                          {uploading === kind ? "Mengunggah…" : docs[kind] ? `Terunggah: ${docs[kind]!.name}` : "Belum ada berkas."}
                        </p>
                      </div>
                    ))}
                    <p className="text-xs text-muted-foreground">
                      Dokumen hanya dipakai untuk memastikan Anda mewakili desa dan hanya bisa dibuka tim Klandesa.
                    </p>
                    <Button type="submit" disabled={!ready || busy}>
                      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}
                      Ajukan verifikasi
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}

      <div aria-live="assertive">{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>
    </div>
  );
}
