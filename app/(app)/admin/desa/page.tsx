"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SearchSelect } from "@/components/ui/search-select";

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
  lastLoginAt: string | null;
  lastActiveAt: string | null;
};

type Result = {
  villages: VillageRow[];
  total: number;
  page: number;
  pageSize: number;
  facets: { plans: string[]; statuses: string[] };
};

type SortKey =
  | "name"
  | "code"
  | "region"
  | "subscriptionPlan"
  | "subscriptionStatus"
  | "createdAt"
  | "lastLoginAt"
  | "lastActiveAt";

type Filters = {
  activity: string;
  plan: string;
  subscription: string;
  access: string;
};
const NO_FILTERS: Filters = { activity: "", plan: "", subscription: "", access: "" };

const DAY_MS = 86_400_000;

/** Aktif ≤ 7 hari, kurang aktif ≤ 30 hari, selebihnya (atau belum pernah) tidak aktif. Harus sama dengan lib/platform/activity.ts. */
function activityOf(iso: string | null): { label: string; relative: string; tone: string } {
  if (!iso) {
    return { label: "Tidak aktif", relative: "Belum pernah", tone: "bg-red-100 text-red-700" };
  }
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) {
    return { label: "Tidak aktif", relative: "-", tone: "bg-red-100 text-red-700" };
  }
  const days = Math.max(0, Math.floor((Date.now() - t) / DAY_MS));
  const relative = days === 0 ? "Hari ini" : days === 1 ? "Kemarin" : `${days} hari lalu`;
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

function formatDate(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", { dateStyle: "medium" });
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
      className="py-2 pr-4 font-medium whitespace-nowrap"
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

const DESC_FIRST: SortKey[] = ["createdAt", "lastLoginAt", "lastActiveAt"];

export default function AdminDesaPage() {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey | null>(null);
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const q = useMemo(() => query.trim(), [query]);
  const rows = data?.villages ?? [];
  const total = data?.total ?? 0;
  const pageSize = data?.pageSize ?? 25;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = Object.values(filters).some(Boolean) || q !== "";

  const applySort = (key: SortKey | null) => {
    setPage(1);
    setSort(key);
    // Tanggal/aktivitas: yang terbaru dulu; kolom teks: A–Z dulu.
    if (key) setDir(DESC_FIRST.includes(key) ? "desc" : "asc");
  };
  const toggleSort = (key: SortKey) => {
    if (sort === key) {
      setPage(1);
      setDir((d) => (d === "asc" ? "desc" : "asc"));
    } else applySort(key);
  };
  const setFilter = (patch: Partial<Filters>) => {
    setPage(1);
    setFilters((f) => ({ ...f, ...patch }));
  };

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setLoading(true);
        setError(null);
        const params = new URLSearchParams({ query: q, page: String(page) });
        for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
        if (sort) {
          params.set("sort", sort);
          params.set("dir", dir);
        }
        const res = await fetch(`/api/admin/villages?${params.toString()}`, {
          cache: "no-store",
          signal,
        });
        const body = (await res.json().catch(() => null)) as (Result & { error?: string }) | null;
        if (!res.ok || !body) throw new Error(body?.error || "Gagal memuat desa");
        setData(body);
      } catch (e) {
        // abort("cleanup") membuat fetch menolak dengan string (bukan AbortError); permintaan yang dibatalkan tidak boleh
        // memunculkan galat atau mematikan indikator muat milik permintaan penggantinya.
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : "Gagal memuat desa");
      }
      if (!signal?.aborted) setLoading(false);
    },
    [q, page, filters, sort, dir],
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

  function resetAll() {
    setQuery("");
    setFilters(NO_FILTERS);
    setPage(1);
  }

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
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari desa…"
              aria-label="Cari desa"
            />
            <Button className="w-full sm:w-auto" variant="outline" onClick={resetAll} disabled={!filtered}>
              Reset
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <SearchSelect
              aria-label="Filter aktivitas"
              className="w-full"
              value={filters.activity}
              onChange={(e) => setFilter({ activity: e.target.value })}
            >
              <option value="">Semua aktivitas</option>
              <option value="active">Aktif (≤ 7 hari)</option>
              <option value="low">Kurang aktif (8–30 hari)</option>
              <option value="inactive">Tidak aktif (&gt; 30 hari)</option>
              <option value="never">Belum pernah aktif</option>
            </SearchSelect>
            <SearchSelect
              aria-label="Filter paket"
              className="w-full"
              value={filters.plan}
              onChange={(e) => setFilter({ plan: e.target.value })}
            >
              <option value="">Semua paket</option>
              {(data?.facets.plans ?? []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </SearchSelect>
            <SearchSelect
              aria-label="Filter langganan"
              className="w-full"
              value={filters.subscription}
              onChange={(e) => setFilter({ subscription: e.target.value })}
            >
              <option value="">Semua langganan</option>
              {(data?.facets.statuses ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </SearchSelect>
            <SearchSelect
              aria-label="Filter akses"
              className="w-full"
              value={filters.access}
              onChange={(e) => setFilter({ access: e.target.value })}
            >
              <option value="">Semua akses</option>
              <option value="1">Desa aktif</option>
              <option value="0">Desa dinonaktifkan</option>
            </SearchSelect>
          </div>
          <p className="text-xs text-muted-foreground">
            Aktivitas = yang terbaru dari login staf/warga, pemakaian aplikasi mobile, dan perubahan data oleh staf di web.
            Hanya membuka halaman di web tidak tercatat.
          </p>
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
          <div className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {loading && !data ? "Memuat…" : `${total.toLocaleString("id-ID")} desa`}
          </div>
        </CardHeader>
        <CardContent>
          {loading && !data ? (
            <div className="text-sm text-muted-foreground">Memuat…</div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-muted-foreground">Tidak ada data.</div>
          ) : (
            <div className={loading ? "opacity-60" : ""}>
              <div className="md:hidden flex gap-2 mb-3">
                <select
                  className="flex-1 h-10 rounded-md border border-border bg-background px-2 text-sm"
                  aria-label="Urutkan desa"
                  value={sort ?? ""}
                  onChange={(e) => applySort((e.target.value || null) as SortKey | null)}
                >
                  <option value="">Urutan: terbaru didaftarkan</option>
                  <option value="lastActiveAt">Urutan: waktu aktif</option>
                  <option value="lastLoginAt">Urutan: login terakhir</option>
                  <option value="createdAt">Urutan: tanggal daftar</option>
                  <option value="name">Urutan: nama</option>
                  <option value="code">Urutan: kode</option>
                  <option value="region">Urutan: wilayah</option>
                  <option value="subscriptionPlan">Urutan: paket</option>
                  <option value="subscriptionStatus">Urutan: langganan</option>
                </select>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => {
                    setPage(1);
                    setDir((d) => (d === "asc" ? "desc" : "asc"));
                  }}
                  disabled={!sort}
                  aria-label="Balik arah urutan"
                >
                  {dir === "asc" ? "↑" : "↓"}
                </Button>
              </div>

              <div className="space-y-3 md:hidden">
                {rows.map((v) => {
                  const act = activityOf(v.lastActiveAt);
                  return (
                    <div key={v.id} className="rounded-lg border border-border p-3 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/admin/desa/${v.id}`}
                            className="block min-h-10 font-medium truncate underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {v.name}
                          </Link>
                          <div className="text-xs text-muted-foreground truncate">
                            {v.code} · {[v.district, v.regency, v.province].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                        <div className="text-xs font-medium text-muted-foreground shrink-0">
                          {v.isActive && isSubscriptionActive(v) ? "aktif" : "nonaktif"}
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Paket: {v.subscriptionPlan} · Langganan: {v.subscriptionStatus}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Terdaftar: {formatDate(v.createdAt)} · Login terakhir: {formatDateTime(v.lastLoginAt)}
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-2">
                        Waktu aktif:
                        <span className={`rounded px-1.5 py-0.5 font-medium ${act.tone}`}>{act.label}</span>
                        {act.relative}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left border-b border-border">
                      <SortTh k="name" label="Desa" sort={sort} dir={dir} onSort={toggleSort} />
                      <SortTh k="code" label="Kode" sort={sort} dir={dir} onSort={toggleSort} />
                      <SortTh k="region" label="Wilayah" sort={sort} dir={dir} onSort={toggleSort} />
                      <SortTh k="subscriptionPlan" label="Paket" sort={sort} dir={dir} onSort={toggleSort} />
                      <SortTh k="subscriptionStatus" label="Langganan" sort={sort} dir={dir} onSort={toggleSort} />
                      <th className="py-2 pr-4 font-medium">Akses</th>
                      <SortTh k="createdAt" label="Terdaftar" sort={sort} dir={dir} onSort={toggleSort} />
                      <SortTh k="lastLoginAt" label="Login terakhir" sort={sort} dir={dir} onSort={toggleSort} />
                      <SortTh k="lastActiveAt" label="Waktu aktif" sort={sort} dir={dir} onSort={toggleSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((v) => {
                      const act = activityOf(v.lastActiveAt);
                      return (
                        <tr key={v.id} className="border-b border-border">
                          <td className="py-2 pr-4 font-medium">
                            <Link
                              href={`/admin/desa/${v.id}`}
                              className="inline-block py-1 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {v.name}
                            </Link>
                          </td>
                          <td className="py-2 pr-4 text-muted-foreground">{v.code}</td>
                          <td className="py-2 pr-4 text-muted-foreground">
                            {[v.district, v.regency, v.province].filter(Boolean).join(" · ")}
                          </td>
                          <td className="py-2 pr-4">{v.subscriptionPlan}</td>
                          <td className="py-2 pr-4">{v.subscriptionStatus}</td>
                          <td className="py-2 pr-4">{v.isActive && isSubscriptionActive(v) ? "ya" : "tidak"}</td>
                          <td className="py-2 pr-4 whitespace-nowrap text-muted-foreground" title={formatDateTime(v.createdAt)}>
                            {formatDate(v.createdAt)}
                          </td>
                          <td className="py-2 pr-4 whitespace-nowrap text-muted-foreground">
                            {formatDateTime(v.lastLoginAt)}
                          </td>
                          <td className="py-2 pr-4 whitespace-nowrap" title={formatDateTime(v.lastActiveAt)}>
                            <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${act.tone}`}>{act.label}</span>{" "}
                            <span className="text-muted-foreground">{act.relative}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <nav aria-label="Halaman hasil" className="mt-4 flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-10"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft aria-hidden="true" className="h-4 w-4" /> Sebelumnya
                </Button>
                <span className="text-sm tabular-nums text-muted-foreground">
                  Halaman {page} dari {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-10"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Berikutnya <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </Button>
              </nav>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
