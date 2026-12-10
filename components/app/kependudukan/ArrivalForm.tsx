"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect } from "@/components/ui/search-select";
import { ARRIVAL_LIMITS, emptyArrivalInput, validateArrival, type ArrivalInput, type ArrivalPerson, type ArrivalType } from "@/lib/kependudukan/arrival";
import { FAMILY_ROLES } from "@/lib/kependudukan/mutasi-labels";

const SELECT_CLASS =
  "flex h-11 w-full rounded-md border border-input bg-input-background px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function Field({ id, label, hint, required, children }: { id: string; label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </Label>
      {children}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const COPY: Record<ArrivalType, { intro: string; date: string; legend: string; submit: string; toast: (name: string) => string }> = {
  BIRTH: {
    intro: "Catat bayi yang baru lahir ke KK ini. Langsung berlaku tanpa persetujuan. NIK wajib diisi; bila belum terbit, ajukan lewat halaman Mutasi (menunggu NIK).",
    date: "Tanggal lahir",
    legend: "Data bayi",
    submit: "Catat kelahiran",
    toast: (n) => `${n} dicatat lahir di KK ini.`,
  },
  MOVE_IN: {
    intro: "Catat warga baru yang datang dari luar desa dan masuk ke KK ini. Langsung berlaku tanpa persetujuan. Untuk warga lama yang kembali ke desa, pakai halaman Mutasi.",
    date: "Tanggal datang",
    legend: "Data warga yang datang",
    submit: "Catat kedatangan",
    toast: (n) => `${n} dicatat datang ke KK ini.`,
  },
};

/**
 * Bayi lahir atau warga baru datang ke KK ini, langsung berlaku (tanpa pengajuan). KK, agama, dan alamat yang kosong
 * diambil dari KK ini. Isian diperiksa di layar dengan aturan Buku Mutasi yang sama dengan server.
 */
export function ArrivalForm({
  type,
  kkKey,
  kkNumber,
  onDone,
  onCancel,
}: {
  type: ArrivalType;
  /** Nomor KK, atau `ref` (id salah satu anggota) bila pemanggil tidak boleh melihat nomor lengkap. */
  kkKey: string | number;
  /** Nomor KK untuk pemeriksaan di layar; bila tersamar (bukan 16 angka), pemeriksaan KK diserahkan ke server. */
  kkNumber: string;
  onDone: (info: { movedIds: number[] }) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const copy = COPY[type];
  const birth = type === "BIRTH";
  const [input, setInput] = useState<ArrivalInput>(() => ({ ...emptyArrivalInput(type), effectiveDate: todayIso() }));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const maskedKk = !/^\d{16}$/.test(kkNumber);

  useEffect(() => {
    if (errors.length) summaryRef.current?.focus();
  }, [errors]);

  const person = input.person;
  const setP = <K extends keyof ArrivalPerson>(k: K, v: ArrivalPerson[K]) => setInput((cur) => ({ ...cur, person: { ...cur.person, [k]: v } }));
  const patch = (p: Partial<ArrivalInput>) => setInput((cur) => ({ ...cur, ...p }));
  // Nomor KK tersamar bila pemanggil tak boleh melihatnya: pemeriksaan KK dilakukan server, jadi dipakai KK semu 16 angka di layar.
  const local = useMemo(() => validateArrival(input, maskedKk ? "0".repeat(16) : kkNumber), [input, kkNumber, maskedKk]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (local.length) return setErrors(local);
    setErrors([]);
    setBusy(true);
    try {
      const res = await fetch(`/api/kk/${kkKey}/mutasi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        setErrors(Array.isArray(j?.errors) && j.errors.length ? (j.errors as string[]) : [typeof j?.error === "string" ? j.error : "Gagal mencatat mutasi. Coba lagi."]);
        return;
      }
      toast.success(copy.toast(person.name));
      onDone({ movedIds: [] });
    } catch {
      setErrors(["Tidak bisa terhubung. Periksa koneksi lalu coba lagi."]);
    } finally {
      setBusy(false);
    }
  }

  const id = (k: string) => `${uid}-${k}`;
  const today = todayIso();

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <p className="text-sm text-muted-foreground">{copy.intro}</p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={id("date")} label={copy.date} required>
          <Input id={id("date")} type="date" className="h-11" max={today} value={input.effectiveDate} onChange={(e) => patch({ effectiveDate: e.target.value })} />
        </Field>
        {!birth ? (
          <Field id={id("origin")} label="Datang dari mana" required>
            <Input id={id("origin")} className="h-11" autoComplete="off" maxLength={ARRIVAL_LIMITS.origin} placeholder="Contoh: Kab. Malang" value={input.origin} onChange={(e) => patch({ origin: e.target.value })} />
          </Field>
        ) : null}
      </div>

      <fieldset className="space-y-4 rounded-md border p-4">
        <legend className="px-1 text-sm font-medium">{copy.legend}</legend>
        <Field id={id("name")} label="Nama lengkap" required>
          <Input id={id("name")} className="h-11" autoComplete="off" maxLength={ARRIVAL_LIMITS.name} value={person.name} onChange={(e) => setP("name", e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={id("gender")} label="Jenis kelamin" required>
            <SearchSelect id={id("gender")} className={SELECT_CLASS} value={person.gender} onChange={(e) => setP("gender", e.target.value as ArrivalPerson["gender"])}>
              <option value="">Pilih…</option>
              <option value="Laki-laki">Laki-laki</option>
              <option value="Perempuan">Perempuan</option>
            </SearchSelect>
          </Field>
          <Field id={id("role")} label="Hubungan dalam KK ini">
            <SearchSelect id={id("role")} className={SELECT_CLASS} value={person.familyRole} onChange={(e) => setP("familyRole", e.target.value)}>
              {FAMILY_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </SearchSelect>
          </Field>
          <Field id={id("place")} label="Tempat lahir" required>
            <Input id={id("place")} className="h-11" autoComplete="off" maxLength={ARRIVAL_LIMITS.place} value={person.birthplace} onChange={(e) => setP("birthplace", e.target.value)} />
          </Field>
          {!birth ? (
            <Field id={id("birth")} label="Tanggal lahir" required>
              <Input id={id("birth")} type="date" className="h-11" max={today} value={person.birthDate} onChange={(e) => setP("birthDate", e.target.value)} />
            </Field>
          ) : null}
        </div>
        <Field id={id("nik")} label="NIK" hint="16 angka. NIK tidak disimpan di catatan mutasi." required>
          <Input id={id("nik")} inputMode="numeric" autoComplete="off" maxLength={16} className="h-11 font-mono" value={person.nik} onChange={(e) => setP("nik", e.target.value.replace(/\D/g, "").slice(0, 16))} />
        </Field>
        {!birth ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={id("religion")} label="Agama" hint="Bila dikosongkan, diambil dari KK ini.">
              <Input id={id("religion")} className="h-11" maxLength={ARRIVAL_LIMITS.religion} value={person.religion} onChange={(e) => setP("religion", e.target.value)} />
            </Field>
            <Field id={id("address")} label="Alamat" hint="Bila dikosongkan, diambil dari KK ini.">
              <Input id={id("address")} className="h-11" maxLength={ARRIVAL_LIMITS.address} value={person.address} onChange={(e) => setP("address", e.target.value)} />
            </Field>
          </div>
        ) : null}
      </fieldset>

      <div role="status" aria-live="polite" className="flex gap-2 rounded-md bg-muted p-3 text-sm">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p>Warga baru masuk ke KK ini dan langsung aktif. Tercatat di Buku Mutasi sebagai {birth ? "Kelahiran" : "Datang / pindah masuk"}.</p>
      </div>

      {errors.length ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive outline-none">
          <p className="font-medium">Belum bisa disimpan:</p>
          <ul className="list-disc pl-5">
            {errors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" className="min-h-11" disabled={busy}>
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {busy ? "Menyimpan…" : copy.submit}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onCancel}>
          Batal
        </Button>
      </div>
    </form>
  );
}
