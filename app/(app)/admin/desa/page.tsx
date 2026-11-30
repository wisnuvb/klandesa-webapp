"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type VillageRow = {
  id: number;
  code: string;
  name: string;
  district: string;
  regency: string;
  province: string;
  subscriptionPlan: string;
  subscriptionStatus: string;
  subscriptionExpiry: string | null;
  isActive: boolean;
  createdAt: string;
  lastActiveAt: string | null;
};

type SortKey =
  | "name"
  | "code"
  | "region"
  | "subscriptionPlan"
  | "subscriptionStatus"
  | "lastActiveAt";

const DAY_MS = 86_400_000;

/** Aktif ≤ 7 hari, kurang aktif ≤ 30 hari, selebihnya (atau belum pernah) tidak aktif. */
function activityOf(iso: string | null): {
  label: string;
  relative: string;
  tone: string;
} {
  if (!iso) {
    return { label: "Tidak aktif", relative: "Belum pernah", tone: "bg-red-100 text-red-700" };
  }
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) {
    return { label: "Tidak aktif", relative: "-", tone: "bg-red-100 text-red-700" };
  }
  const days = Math.max(0, Math.floor((Date.now() - t) / DAY_MS));
  const relative =
    days === 0 ? "Hari ini" : days === 1 ? "Kemarin" : `${days} hari lalu`;
  if (days <= 7) return { label: "Aktif", relative, tone: "bg-green-100 text-green-700" };
  if (days <= 30) return { label: "Kurang aktif", relative, tone: "bg-amber-100 text-amber-700" };
  return { label: "Tidak aktif", relative, tone: "bg-red-100 text-red-700" };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

function isSubscriptionActive(
  v: Pick<VillageRow, "subscriptionStatus" | "subscriptionExpiry">,
): boolean {
  const status = String(v.subscriptionStatus ?? "").toLowerCase();
  if (status !== "active") return false;
  if (!v.subscriptionExpiry) return true;
  const d = new Date(v.subscriptionExpiry);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() > Date.now();
}

function SortTh({
  k,
  label,
  sort,
  dir,
  onSort,
}: {
  k: SortKey;
  label: string;
  sort: SortKey | null;
  dir: "asc" | "desc";
  onSort: (k: SortKey) => void;
}) {
  const active = sort === k;
  return (
    <th
      className="py-2 pr-4 font-medium"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className="inline-flex items-center gap-1 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
        <span aria-hidden className={active ? "" : "opacity-30"}>
          {active ? (dir === "asc" ? "↑" : "↓") : "↕"}
        </span>
      </button>
    </th>
  );
}

export default function AdminDesaPage() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<VillageRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey | null>(null);
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const toggleSort = (key: SortKey) => {
    if (sort === key) {
      setDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSort(key);
      // Waktu aktif: yang terbaru dulu; kolom teks: A–Z dulu.
      setDir(key === "lastActiveAt" ? "desc" : "asc");
    }
  };

  const q = useMemo(() => query.trim(), [query]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setLoading(true);
        setError(null);
        const params = new URLSearchParams({ query: q });
        if (sort) {
          params.set("sort", sort);
          params.set("dir", dir);
        }
        const url = `/api/admin/villages?${params.toString()}`;
        const res = await fetch(url, { cache: "no-store", signal });
        const data = (await res.json().catch(() => null)) as {
          villages?: VillageRow[];
          error?: string;
        } | null;
        if (!res.ok) throw new Error(data?.error || "Gagal memuat desa");
        setRows(data?.villages ?? []);
      } catch (e) {
        // abort("cleanup") membuat fetch menolak dengan string (bukan AbortError); permintaan yang dibatalkan tidak boleh
        // memunculkan galat atau mematikan indikator muat milik permintaan penggantinya.
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : "Gagal memuat desa");
      }
      if (!signal?.aborted) setLoading(false);
    },
    [q, sort, dir],
  );

  useEffect(() => {
    const c = new AbortController();
    void load(c.signal);
    return () => {
      try {
        c.abort("cleanup");
      } catch {
        return;
      }
    };
  }, [load]);

  return (
    <div className="p-4 md:p-6 space-y-4 md:space-y-6">
      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="text-base">Kelola desa</CardTitle>
          <div className="text-sm text-muted-foreground">
            Cari berdasarkan nama, kode, kecamatan, kabupaten, atau provinsi.
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari desa…"
              aria-label="Cari desa"
            />
            <Button
              className="w-full sm:w-auto"
              variant="outline"
              onClick={() => setQuery("")}
            >
              Reset
            </Button>
          </div>
          {error ? (
            <div className="text-sm text-red-600" role="alert">
              {error}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Daftar desa</CardTitle>
          <div className="text-sm text-muted-foreground">
            {loading ? "Memuat…" : `${rows.length} desa`}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="text-sm text-muted-foreground">Memuat…</div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-muted-foreground">Tidak ada data.</div>
          ) : (
            <>
              <div className="md:hidden flex gap-2 mb-3">
                <select
                  className="flex-1 h-10 rounded-md border border-border bg-background px-2 text-sm"
                  aria-label="Urutkan desa"
                  value={sort ?? ""}
                  onChange={(e) => {
                    const v = e.target.value as SortKey | "";
                    if (v) {
                      setSort(v);
                      setDir(v === "lastActiveAt" ? "desc" : "asc");
                    } else setSort(null);
                  }}
                >
                  <option value="">Urutan: terbaru didaftarkan</option>
                  <option value="lastActiveAt">Urutan: waktu aktif</option>
                  <option value="name">Urutan: nama</option>
                  <option value="code">Urutan: kode</option>
                  <option value="region">Urutan: wilayah</option>
                  <option value="subscriptionPlan">Urutan: paket</option>
                  <option value="subscriptionStatus">Urutan: langganan</option>
                </select>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => setDir((d) => (d === "asc" ? "desc" : "asc"))}
                  disabled={!sort}
                  aria-label="Balik arah urutan"
                >
                  {dir === "asc" ? "↑" : "↓"}
                </Button>
              </div>
              <div className="space-y-3 md:hidden">
                {rows.map((v) => (
                  <div
                    key={v.id}
                    className="rounded-lg border border-border p-3 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/admin/desa/${v.id}`} className="block min-h-10 font-medium truncate underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{v.name}</Link>
                        <div className="text-xs text-muted-foreground truncate">
                          {v.code} ·{" "}
                          {[v.district, v.regency, v.province]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                      <div className="text-xs font-medium text-muted-foreground shrink-0">
                        {v.isActive && isSubscriptionActive(v) ? "aktif" : "nonaktif"}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Paket: {v.subscriptionPlan} · Langganan:{" "}
                      {v.subscriptionStatus}
                    </div>
                    <div className="text-xs text-muted-foreground flex items-center gap-2">
                      Waktu aktif:
                      <span className={`rounded px-1.5 py-0.5 font-medium ${activityOf(v.lastActiveAt).tone}`}>
                        {activityOf(v.lastActiveAt).label}
                      </span>
                      {activityOf(v.lastActiveAt).relative}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left border-b border-border">
                      {(
                        [
                          ["name", "Desa"],
                          ["code", "Kode"],
                          ["region", "Wilayah"],
                          ["subscriptionPlan", "Paket"],
                          ["subscriptionStatus", "Langganan"],
                        ] as [SortKey, string][]
                      ).map(([key, label]) => (
                        <SortTh key={key} k={key} label={label} sort={sort} dir={dir} onSort={toggleSort} />
                      ))}
                      <th className="py-2 pr-4 font-medium">Akses</th>
                      <SortTh k="lastActiveAt" label="Waktu aktif" sort={sort} dir={dir} onSort={toggleSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((v) => (
                      <tr key={v.id} className="border-b border-border">
                        <td className="py-2 pr-4 font-medium">
                          <Link href={`/admin/desa/${v.id}`} className="inline-block py-1 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{v.name}</Link>
                        </td>
                        <td className="py-2 pr-4 text-muted-foreground">
                          {v.code}
                        </td>
                        <td className="py-2 pr-4 text-muted-foreground">
                          {[v.district, v.regency, v.province]
                            .filter(Boolean)
                            .join(" · ")}
                        </td>
                        <td className="py-2 pr-4">{v.subscriptionPlan}</td>
                        <td className="py-2 pr-4">{v.subscriptionStatus}</td>
                        <td className="py-2 pr-4">
                          {v.isActive && isSubscriptionActive(v) ? "ya" : "tidak"}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap" title={formatDateTime(v.lastActiveAt)}>
                          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${activityOf(v.lastActiveAt).tone}`}>
                            {activityOf(v.lastActiveAt).label}
                          </span>{" "}
                          <span className="text-muted-foreground">{activityOf(v.lastActiveAt).relative}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
