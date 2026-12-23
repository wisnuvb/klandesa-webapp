"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { isRegionalAccount } from "@/lib/regional-session";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { getModuleById, getModuleByPathSegment, resolveModulePath } from "@/lib/modules/registry";
import { Toaster } from "sonner";
import { TrialBanner } from "@/components/app/TrialBanner";
import { UpdateAvailableNotice } from "@/components/app/UpdateAvailableNotice";
import { LarasFab } from "@/components/ai/LarasFab";
import { shouldShowLarasFab } from "@/lib/ai/laras-access";
import { AI_ASSISTANT_AVATAR_SRC, AI_ASSISTANT_TAGLINE, AI_ASSISTANT_TITLE } from "@/lib/ai/persona";
import { isOnboardingFlowPath } from "@/lib/onboarding";
import { fetchJsonDeduped } from "@/lib/client/fetch-cache";
import { PageHeaderProvider, usePageHeaderOverride, usePageScrollLocked } from "@/components/layout/PageHeaderContext";

/**
 * Status langganan dipakai ulang selama 45 dtk (selain dedupe serentak): effect pengecekan jalan lagi tiap pathname/sesi
 * berubah, dan rute `/api/billing/status` ±10 query. Status hanya berubah karena pembayaran/kedaluwarsa (hari), bukan detik;
 * dibaca ulang PAKSA setelah keluar dari /billing atau onboarding (`leftFlow`) dan setelah pembayaran lunas
 * (`invalidateFetchCache("/api/billing")`). Dulu 3 dtk.
 */
const BILLING_STATUS_TTL_MS = 45_000;

// Map route keys to page metadata — urutan mengikuti sidebar & alur operasional desa
const pageConfig = {
  // --- Ringkasan ---
  dashboard: {
    title: "Dashboard",
    subtitle: "Ringkasan informasi dan statistik desa",
  },

  // --- Data master: Kependudukan ---
  "data-warga": {
    title: "Data Warga",
    subtitle: "Kelola data penduduk desa",
  },
  "data-kk": {
    title: "Kartu Keluarga",
    subtitle: "Kelola data kartu keluarga (KK)",
  },
  "data-perangkat": {
    title: "Perangkat Desa",
    subtitle: "Kelola data perangkat dan staf desa",
  },
  "data-jabatan": {
    title: "Struktur Jabatan",
    subtitle: "Kelola struktur jabatan perangkat desa",
  },

  // --- Data master: Profil & ekonomi ---
  potensi: {
    title: "Potensi Desa",
    subtitle: "Informasi potensi dan sumber daya desa",
  },
  anggaran: {
    title: "Anggaran Desa",
    subtitle: "Kelola anggaran dan realisasi keuangan desa",
  },
  koperasi: {
    title: "Koperasi Desa",
    subtitle: "Profil, anggota, dan buku kas koperasi",
  },
  bumdes: {
    title: "BUMDes",
    subtitle: "Unit usaha desa, pembukuan, dan laporan laba rugi",
  },
  statistik: {
    title: "Statistik Penduduk",
    subtitle: "Data statistik dan demografi kependudukan",
  },
  "statistik/gender": {
    title: "Statistik Jenis Kelamin",
    subtitle: "Analisis distribusi jenis kelamin",
  },
  "statistik/pendidikan": {
    title: "Statistik Pendidikan",
    subtitle: "Analisis tingkat pendidikan penduduk",
  },
  "statistik/pekerjaan": {
    title: "Statistik Pekerjaan",
    subtitle: "Analisis jenis pekerjaan penduduk",
  },

  // --- Operasional: Layanan surat ---
  "permohonan-warga": {
    title: "Antrian Permohonan",
    subtitle: "Kelola permohonan surat dari warga",
  },
  "layanan-mandiri": {
    title: "Kiosk Mandiri",
    subtitle: "Konfigurasi kiosk layanan mandiri untuk warga",
  },
  "layanan-surat": {
    title: "Surat Desa",
    subtitle: "Buat surat, lihat riwayat, dan kelola jenis surat desa",
  },
  keuangan: {
    title: "Keuangan Desa",
    subtitle: "Pencatatan keuangan, laporan, dan realisasi anggaran",
  },

  // --- Operasional: Portal warga ---
  "pengumuman-desa": {
    title: "Informasi",
    subtitle: "Kelola pengumuman dan berita untuk warga",
  },
  "forum-diskusi": {
    title: "Forum Diskusi",
    subtitle: "Platform diskusi dan komunikasi warga",
  },
  "aspirasi-publik": {
    title: "Aspirasi Publik",
    subtitle: "Tanggapi laporan warga yang tampil di halaman publik desa Anda",
  },
  "pengaduan-masyarakat": {
    title: "Pengaduan Warga",
    subtitle: "Kelola laporan dan pengaduan masyarakat",
  },
  "bantuan-program-keluarga": {
    title: "Bansos & Program",
    subtitle: "Kelola program bantuan sosial dan penerima manfaat",
  },
  "galeri-desa": {
    title: "Galeri Kegiatan",
    subtitle: "Dokumentasi foto kegiatan dan pembangunan desa",
  },

  // --- Operasional: Program lapangan ---
  absensi: {
    title: "Absensi Perangkat",
    subtitle: "Monitoring kehadiran perangkat desa",
  },
  "absensi/check-in": {
    title: "Check-in Absensi",
    subtitle: "Catat kehadiran lewat QR desa",
  },
  pkk: {
    title: "PKK & Posyandu",
    subtitle: "Posyandu, dasawisma, dan monitoring kesehatan keluarga",
  },
  pertanian: {
    title: "Pertanian",
    subtitle: "Lahan, siklus tanam, panen, dan harga komoditas",
  },
  "partisipasi-rtrw": {
    title: "Kegiatan RT/RW",
    subtitle: "Gotong royong, kegiatan warga, dan usulan tingkat RT/RW",
  },
  lingkungan: {
    title: "Lingkungan Hidup",
    subtitle: "Bank sampah, insiden lingkungan, dan titik risiko bencana",
  },

  // --- Perencanaan & SDGs ---
  sdgs: {
    title: "Skor SDGs Desa",
    subtitle: "Skor 18 goal, heatmap RT/RW, dan integrasi data modul desa",
  },
  rpjmdes: {
    title: "RPJMDes",
    subtitle: "Perencanaan pembangunan, RKP, dan usulan Musdes",
  },

  // --- Peta & integrasi ---
  "sinkronisasi-data": {
    title: "Sinkronisasi Data",
    subtitle: "Integrasi data dengan sistem eksternal desa",
  },
  "peta-infrastruktur": {
    title: "Peta Infrastruktur",
    subtitle: "Aset, proyek, dan titik risiko bencana pada peta desa",
  },
  "asisten-ai": {
    title: AI_ASSISTANT_TITLE,
    subtitle: `${AI_ASSISTANT_TAGLINE} Riwayat tersimpan per akun Anda.`,
    avatarSrc: AI_ASSISTANT_AVATAR_SRC,
  },

  // --- Konten & promosi ---
  arsip: {
    title: "Arsip Digital",
    subtitle: "Pengelolaan dokumen dan arsip desa",
  },
  ukm: {
    title: "Katalog UMKM",
    subtitle: "Katalog produk UMKM desa",
  },
  // website: {
  //   title: "Website Desa",
  //   subtitle: "Kelola konten dan tampilan website desa",
  // },

  // --- Pengaturan & langganan ---
  "pengaturan-desa": {
    title: "Profil & Kop Surat",
    subtitle: "Profil desa, kontak, dan pengaturan kop surat",
  },
  billing: {
    title: "Langganan & Billing",
    subtitle: "Kelola paket langganan, invoice, dan pembayaran",
  },
  onboarding: {
    title: "Onboarding",
    subtitle: "Persiapan awal penggunaan Klandesa",
  },

  // --- Akun ---
  profil: {
    title: "Profil Akun",
    subtitle: "Informasi pengguna yang sedang masuk",
  },

  // --- Portal Mitra ---
  mitra: {
    title: "Dashboard Mitra",
    subtitle: "Ringkasan aktivitas dan prospek Anda",
  },
  "mitra/referral": {
    title: "Kode referral",
    subtitle: "Tautan kampanye Anda, ringkasan event dan lead inbound",
  },
  "mitra/prospek": {
    title: "Prospek Desa",
    subtitle: "Catat dan pantau status desa yang Anda prospek",
  },
  "mitra/desa": {
    title: "Desa Dikelola",
    subtitle: "Desa closing yang tertaut pada akun mitra Anda",
  },
  "mitra/komisi": {
    title: "Revenue & Komisi",
    subtitle: "Ringkasan bagi hasil, grafik menurut tipe, dan ledger komisi mitra",
  },
  "mitra/disbursment": {
    title: "Disbursement",
    subtitle: "Riwayat transfer komisi oleh platform ke rekening mitra",
  },
  "mitra/profil": {
    title: "Profil & Rekening",
    subtitle: "Data mitra, rekening komisi, dan ubah password login portal",
  },

  // --- Admin Platform ---
  admin: {
    title: "Admin Klandesa",
    subtitle: "Kelola desa, mitra, dan operasional platform",
  },
  "admin/desa": {
    title: "Kelola Desa",
    subtitle: "Daftar desa dan status berlangganan",
  },
  "admin/verifikasi": {
    title: "Verifikasi Desa",
    subtitle: "Tinjau dokumen perwakilan desa sebelum fitur data warga dibuka",
  },
  "verifikasi-desa": {
    title: "Verifikasi Desa",
    subtitle: "Buktikan Anda perwakilan desa untuk membuka semua fitur gratis",
  },
  "admin/mitra": {
    title: "Kelola Mitra",
    subtitle:
      "Pendaftaran mitra, kode referral, akun dan bagi hasil (komisi & disbursement)",
  },
  "admin/kontak": {
    title: "Kontak Masuk",
    subtitle: "Lead dari formulir landing dan iklan: balas lewat WhatsApp dan tandai sudah dihubungi",
  },
  "admin/aspirasi": {
    title: "Aspirasi Warga",
    subtitle: "Moderasi laporan warga, verifikasi klaim desa, dan tangani laporan konten",
  },
  "admin/blog": {
    title: "Kelola Blog",
    subtitle: "Buat dan publish artikel blog Klandesa",
  },
  "admin/pembayaran": {
    title: "Kanal Pembayaran",
    subtitle: "Aktifkan atau matikan metode pembayaran LinkQu untuk semua desa",
  },

  // --- Alias legacy (route tidak aktif di sidebar) ---
  layanan: {
    title: "Pelayanan Surat",
    subtitle: "Kelola permohonan surat dari warga",
  },
  portal: {
    title: "Portal Warga",
    subtitle: "Kelola laporan dan pengaduan warga",
  },
} as const;

type PageKey = keyof typeof pageConfig;

function isKnownPageKey(key: string): key is PageKey {
  return key in pageConfig || getModuleById(key) != null;
}

type PageMeta = { title: string; subtitle: string; /** Gambar bulat di kiri judul (mis. avatar asisten). */ avatarSrc?: string };

function resolvePageMeta(pageId: string): PageMeta {
  const known = pageConfig[pageId as PageKey];
  if (known) return known;

  const mod = getModuleById(pageId);
  if (mod) {
    return { title: mod.label, subtitle: `Modul ${mod.label}` };
  }

  return pageConfig.dashboard;
}

/** Halaman anak yang judulnya berbeda dari menu induknya (sorotan menu tetap mengikuti induk). */
const SUBPAGE_META: Array<PageMeta & { prefix: string }> = [
  { prefix: "/statistik/cetak", title: "Cetak Statistik", subtitle: "Rekap statistik kependudukan siap cetak atau simpan sebagai PDF" },
  { prefix: "/billing/riwayat", title: "Riwayat Pembayaran", subtitle: "Lihat kembali tagihan, nomor VA, dan status pembayaran" },
  { prefix: "/layanan-surat/buat", title: "Buat Surat", subtitle: "Isi data, lihat hasilnya di kertas, lalu terbitkan" },
  { prefix: "/layanan-surat/editor", title: "Editor Jenis Surat", subtitle: "Ubah isi dan tampilan surat langsung di kertas" },
];

function derivePageKey(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return "dashboard";

  // Konsol owner: menu aktif mengikuti segmen kedua (/admin/akun/... -> "admin/akun"); selain itu "admin" (Dasbor Owner).
  if (segments[0] === "admin") {
    const sub = segments[1];
    return sub && ["akun", "desa", "verifikasi", "pendapatan", "mitra", "kontak", "blog", "pembayaran", "audit", "keamanan"].includes(sub) ? `admin/${sub}` : "admin";
  }

  // Try two-level path first (e.g. statistik/gender)
  const twoLevel = segments.slice(0, 2).join("/");
  if (isKnownPageKey(twoLevel)) return twoLevel;

  // Fallback to first segment
  const oneLevel = segments[0];
  if (isKnownPageKey(oneLevel)) return oneLevel;

  // Id modul bisa berbeda dari path-nya (mis. laporan-kades → /laporan-kepala-desa).
  const byPath = getModuleByPathSegment(oneLevel);
  if (byPath) return byPath.id;

  return "dashboard";
}

/** Halaman boleh menggantikan judul header lewat `usePageHeader`, jadi penyedianya ada di luar badan shell. */
export function AppShell({
  children,
  buildId,
}: {
  children: React.ReactNode;
  buildId: string;
}) {
  return (
    <PageHeaderProvider>
      <AppShellInner buildId={buildId}>{children}</AppShellInner>
    </PageHeaderProvider>
  );
}

function AppShellInner({
  children,
  buildId,
}: {
  children: React.ReactNode;
  buildId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();

  const [isNavPending, startNavTransition] = useTransition();
  const [activePage, setActivePage] = useState("dashboard");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [billingBanner, setBillingBanner] = useState<{
    phase: string;
    daysRemaining: number | null;
    writable: boolean;
    active: boolean;
    onboardingDone: boolean;
    expiringSoon: boolean;
    verificationStatus: string | null;
  } | null>(null);

  useEffect(() => {
    setActivePage(derivePageKey(pathname));
  }, [pathname]);

  // Primitif, bukan objek `session`: SessionProvider membuat objek baru tiap tab difokuskan ulang,
  // yang dulu memicu fetch status tagihan dan render ulang seluruh shell setiap kali.
  const userId = session?.user?.id;
  const accountType = session?.user?.accountType;
  const regional = session ? isRegionalAccount(session) : false;

  // Pathname sebelumnya (yang berbeda): bila baru keluar dari /billing atau alur onboarding, status mungkin baru saja
  // berubah (bayar lunas / onboarding selesai), jadi TTL dilewati dan status dimuat segar agar tidak salah mengalihkan.
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (sessionStatus !== "authenticated" || !userId) return;
    if (regional || accountType === "partner" || accountType === "platform") return;

    const current = pathname || "/";
    if (current.startsWith("/auth")) return;

    const prevPath = lastPathRef.current;
    lastPathRef.current = current;
    const leftFlow =
      prevPath !== null && prevPath !== current && (prevPath.startsWith("/billing") || isOnboardingFlowPath(prevPath));

    const check = async () => {
      try {
        // Dedupe + TTL pendek: effect ini jalan lagi tiap pathname/sesi berubah (dan dua kali di StrictMode dev).
        // Pembayaran lunas memanggil invalidateFetchCache("/api/billing") (usePaymentFlow).
        const res = await fetchJsonDeduped<unknown>("/api/billing/status", { ttlMs: BILLING_STATUS_TTL_MS, force: leftFlow });
        if (!res.ok) return;
        const data = res.body as {
          subscription?: {
            active?: boolean;
            writable?: boolean;
            phase?: string;
            daysRemaining?: number | null;
            expiringSoon?: boolean;
          };
          village?: { onboardingCompletedAt?: string | null; verificationStatus?: string | null };
        } | null;
        const sub = data?.subscription;
        if (!sub || typeof sub.active !== "boolean") return;

        const next = {
          phase: String(sub.phase ?? "inactive"),
          daysRemaining: sub.daysRemaining ?? null,
          writable: sub.writable !== false,
          active: sub.active,
          onboardingDone: Boolean(data?.village?.onboardingCompletedAt),
          expiringSoon: sub.expiringSoon === true,
          verificationStatus: data?.village?.verificationStatus ?? null,
        };
        // Isi sama = tidak ada render ulang.
        setBillingBanner((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));

        if (!sub.active && !current.startsWith("/billing")) {
          router.replace("/billing");
          return;
        }

        if (
          sub.active &&
          !data?.village?.onboardingCompletedAt &&
          !isOnboardingFlowPath(current) &&
          !current.startsWith("/billing")
        ) {
          router.replace("/onboarding");
        }
      } catch {
        return;
      }
    };

    void check();
  }, [pathname, router, sessionStatus, userId, accountType, regional]);

  const { title, subtitle, avatarSrc } = useMemo<PageMeta>(
    () =>
      SUBPAGE_META.find((m) => pathname === m.prefix || pathname.startsWith(`${m.prefix}/`)) ??
      resolvePageMeta(activePage),
    [activePage, pathname],
  );

  const headerOverride = usePageHeaderOverride();
  const scrollLocked = usePageScrollLocked();

  const handlePageChange = (page: string) => {
    setActivePage(page);
    startNavTransition(() => router.push(resolveModulePath(page)));
  };

  const showLarasFab =
    sessionStatus === "authenticated" &&
    session?.user?.accountType !== "regional" &&
    session?.user?.accountType !== "partner" &&
    session?.user?.accountType !== "platform" &&
    shouldShowLarasFab(pathname);

  return (
    // overflow-clip (bukan hidden): kontainer hidden tetap bisa digulir lewat scrollIntoView/fokus sehingga sidebar & header ikut bergeser.
    // relative: elemen absolute tanpa induk berposisi (sr-only, input tersembunyi Radix) memakai viewport sebagai acuan,
    // lolos dari pemotongan, dan memperpanjang dokumen sehingga seluruh halaman bisa digulir.
    <div className="relative flex h-screen bg-background overflow-clip">
      <Sidebar
        activePage={activePage}
        onPageChange={handlePageChange}
        isOpen={isSidebarOpen}
        onToggle={() => setIsSidebarOpen((v) => !v)}
        isCollapsed={isSidebarCollapsed}
        onCollapse={() => setIsSidebarCollapsed((v) => !v)}
      />

      <div className="flex-1 flex flex-col overflow-hidden">
        {billingBanner && (
          <TrialBanner
            phase={billingBanner.phase}
            daysRemaining={billingBanner.daysRemaining}
            writable={billingBanner.writable}
            expiringSoon={billingBanner.expiringSoon}
            verificationStatus={billingBanner.verificationStatus}
          />
        )}
        <Header
          title={headerOverride?.title ?? title}
          subtitle={headerOverride ? headerOverride.subtitle : subtitle}
          avatarSrc={headerOverride ? undefined : avatarSrc}
          back={headerOverride?.back}
          onMenuClick={() => setIsSidebarOpen(true)}
        />

        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity duration-150 ${
            isNavPending ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="nav-progress-bar h-full w-1/3 rounded-full bg-primary" />
        </div>

        <main className={scrollLocked ? "min-h-0 flex-1 overflow-hidden" : "flex-1 overflow-y-auto"}>
          <div className={scrollLocked ? "h-full p-6" : "p-6"}>{children}</div>
        </main>
      </div>

      {showLarasFab ? <LarasFab /> : null}
      <UpdateAvailableNotice currentBuildId={buildId} />
      <Toaster />
    </div>
  );
}
