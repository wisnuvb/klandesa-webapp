"use client";

import { useId, useMemo, useState } from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect } from "@/components/ui/search-select";
import {
  DEPARTURE_LIMITS,
  departureNeedsNewHead,
  emptyDepartureInput,
  firstDepartureIssue,
  hasDepartureIssues,
  validateDeparture,
  type DepartureInput,
  type DepartureIssues,
  type DepartureMember,
  type DepartureType,
} from "@/lib/kependudukan/departure";

const SELECT_CLASS =
  "flex h-11 w-full rounded-md border border-input bg-input-background px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function FieldError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

export interface DepartureHouseholdMember {
  id: number;
  name: string;
  nikLast4: string;
  familyRole: string;
  /** Hidup dan belum pindah keluar. */
  active: boolean;
}

const COPY: Record<DepartureType, { intro: string; who: string; date: string; submit: string; busy: string; summary: (n: number, dest: string) => string; toast: (n: number, dest: string) => string }> = {
  MOVE_OUT: {
    intro: "Catat anggota yang pindah ke desa lain. Langsung berlaku tanpa persetujuan. Mereka tetap tercatat di KK ini dengan status “Sudah pindah”, dan akun aplikasi warganya dinonaktifkan.",
    who: "Siapa yang pindah desa?",
    date: "Tanggal pindah",
    submit: "Catat pindah desa",
    busy: "Menyimpan…",
    summary: (n, dest) => `${n} orang dicatat pindah${dest ? ` ke ${dest}` : ""}`,
    toast: (n, dest) => `${n} anggota dicatat pindah ke ${dest}.`,
  },
  DEATH: {
    intro: "Catat anggota yang meninggal. Langsung berlaku tanpa persetujuan. Mereka tetap tercatat di KK ini dengan status “Meninggal”, dan akun aplikasi warganya dinonaktifkan.",
    who: "Siapa yang meninggal?",
    date: "Tanggal meninggal",
    submit: "Catat meninggal",
    busy: "Menyimpan…",
    summary: (n) => `${n} orang dicatat meninggal`,
    toast: (n) => `${n} anggota dicatat meninggal.`,
  },
};

/**
 * Anggota yang pindah ke desa lain atau meninggal dicatat sekaligus, langsung berlaku (tanpa pengajuan). Mereka tetap
 * tercatat di KK ini dan tidak diberi nomor KK baru. Isian diperiksa di layar (aturan yang sama dengan server).
 */
export function DepartureForm({
  type,
  kkKey,
  members,
  onDone,
  onCancel,
}: {
  type: DepartureType;
  /** Nomor KK, atau `ref` (id salah satu anggota) bila pemanggil tidak boleh melihat nomor lengkap. */
  kkKey: string | number;
  members: DepartureHouseholdMember[];
  onDone: (info: { movedIds: number[] }) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const copy = COPY[type];
  const death = type === "DEATH";
  const [input, setInput] = useState<DepartureInput>(() => ({ ...emptyDepartureInput(type), effectiveDate: todayIso() }));
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverIssues, setServerIssues] = useState<DepartureIssues | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const ctxMembers: DepartureMember[] = useMemo(() => members.map((m) => ({ id: m.id, name: m.name, familyRole: m.familyRole, active: m.active })), [members]);
  const active = members.filter((m) => m.active);
  const leaving = useMemo(() => new Set(input.residentIds), [input.residentIds]);
  const remaining = active.filter((m) => !leaving.has(m.id));
  const needsHead = departureNeedsNewHead(ctxMembers, leaving);

  const local = useMemo(() => validateDeparture(input, { members: ctxMembers, now: new Date() }), [input, ctxMembers]);
  const issues: DepartureIssues = serverIssues && !hasDepartureIssues(local) ? serverIssues : local;
  const show = submitted;

  const patch = (p: Partial<DepartureInput>) => {
    setInput((cur) => ({ ...cur, ...p }));
    setServerIssues(null);
    setFormError(null);
  };
  const toggle = (id: number, checked: boolean) =>
    patch({ residentIds: checked ? [...input.residentIds, id] : input.residentIds.filter((x) => x !== id), newSourceHeadId: null });

  async function submit() {
    setSubmitted(true);
    setFormError(null);
    if (hasDepartureIssues(local)) return setFormError(firstDepartureIssue(local));
    setBusy(true);
    try {
      const res = await fetch(`/api/kk/${kkKey}/mutasi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        if (j?.issues) setServerIssues(j.issues as DepartureIssues);
        setFormError(typeof j?.error === "string" ? j.error : "Gagal mencatat mutasi. Coba lagi.");
        return;
      }
      toast.success(copy.toast(j?.moved?.length ?? input.residentIds.length, input.destination));
      // Anggota yang dicatat tetap berada di KK ini, jadi pemanggil tidak perlu mencari KK lain untuk dimuat ulang.
      onDone({ movedIds: [] });
    } catch {
      setFormError("Tidak bisa terhubung. Periksa koneksi lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  const destId = `${uid}-dest`;
  const causeId = `${uid}-cause`;
  const certId = `${uid}-cert`;
  const dateId = `${uid}-date`;
  const headId = `${uid}-head`;

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">{copy.intro}</p>

      <fieldset className="space-y-2" aria-describedby={show && issues.members ? `${uid}-members-err` : undefined}>
        <legend className="mb-1 text-sm font-medium">{copy.who}</legend>
        <ul className="divide-y rounded-md border">
          {active.map((m) => (
            <li key={m.id} className="p-3">
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="checkbox" className="size-5 shrink-0" checked={leaving.has(m.id)} onChange={(e) => toggle(m.id, e.target.checked)} />
                <span className="min-w-0">
                  <span className="block font-medium [overflow-wrap:anywhere]">{m.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {m.familyRole} · NIK ••••{m.nikLast4}
                  </span>
                </span>
              </label>
              <FieldError id={`${uid}-m-${m.id}-err`}>{show ? issues.byMember[m.id] : undefined}</FieldError>
            </li>
          ))}
        </ul>
        {show ? <FieldError id={`${uid}-members-err`}>{issues.members}</FieldError> : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        {death ? (
          <div className="space-y-1.5">
            <Label htmlFor={causeId}>Sebab meninggal (boleh dikosongkan)</Label>
            <Input id={causeId} className="h-11" autoComplete="off" maxLength={DEPARTURE_LIMITS.causeMax} value={input.cause} onChange={(e) => patch({ cause: e.target.value })} />
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor={destId}>
              Pindah ke mana<span aria-hidden="true"> *</span>
            </Label>
            <Input
              id={destId}
              className="h-11"
              autoComplete="off"
              maxLength={DEPARTURE_LIMITS.destinationMax}
              placeholder="Desa, kecamatan, kabupaten/kota"
              value={input.destination}
              aria-invalid={show && issues.destination ? true : undefined}
              aria-describedby={show && issues.destination ? `${destId}-err` : undefined}
              onChange={(e) => patch({ destination: e.target.value })}
            />
            {show ? <FieldError id={`${destId}-err`}>{issues.destination}</FieldError> : null}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={dateId}>{copy.date}</Label>
          <Input
            id={dateId}
            type="date"
            className="h-11"
            max={todayIso()}
            value={input.effectiveDate}
            aria-invalid={show && issues.effectiveDate ? true : undefined}
            aria-describedby={show && issues.effectiveDate ? `${dateId}-err` : undefined}
            onChange={(e) => patch({ effectiveDate: e.target.value })}
          />
          {show ? <FieldError id={`${dateId}-err`}>{issues.effectiveDate}</FieldError> : null}
        </div>
        {death ? (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={certId}>Nomor surat/akta kematian (boleh dikosongkan)</Label>
            <Input id={certId} className="h-11" autoComplete="off" maxLength={DEPARTURE_LIMITS.certificateMax} value={input.certificateNumber} onChange={(e) => patch({ certificateNumber: e.target.value })} />
          </div>
        ) : null}
      </div>

      {needsHead ? (
        <div className="space-y-2">
          <p className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Kepala Keluarga ikut {death ? "meninggal" : "pindah"}. KK ini perlu Kepala Keluarga baru dari anggota yang tinggal. Hubungan anggota lain tidak diubah otomatis.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor={headId}>Kepala Keluarga baru untuk KK ini</Label>
            <SearchSelect
              id={headId}
              className={SELECT_CLASS}
              value={input.newSourceHeadId == null ? "" : String(input.newSourceHeadId)}
              aria-invalid={show && issues.newSourceHead ? true : undefined}
              onChange={(e) => patch({ newSourceHeadId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Pilih anggota yang tinggal…</option>
              {remaining.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.familyRole})
                </option>
              ))}
            </SearchSelect>
            {show ? <FieldError id={`${headId}-err`}>{issues.newSourceHead}</FieldError> : null}
          </div>
        </div>
      ) : null}

      <div role="status" aria-live="polite" className="flex gap-2 rounded-md bg-muted p-3 text-sm">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p>
          {input.residentIds.length === 0
            ? "Pilih anggota untuk melihat ringkasannya."
            : `${copy.summary(input.residentIds.length, input.destination)}; ${remaining.length} orang tetap aktif di KK ini. Langsung berlaku dan tercatat di Buku Mutasi sebagai ${death ? "Kematian" : "Pindah keluar"}.`}
        </p>
      </div>

      {formError ? (
        <p role="alert" className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button type="button" className="min-h-11" disabled={busy} onClick={() => void submit()}>
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {busy ? copy.busy : copy.submit}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onCancel}>
          Batal
        </Button>
      </div>
    </div>
  );
}
