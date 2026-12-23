"use client";

import Link from "next/link";
import { AlertTriangle, Clock, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SUBSCRIPTION_EXPIRING_SOON_DAYS,
  SUBSCRIPTION_EXPIRING_URGENT_DAYS,
} from "@/lib/subscription";

type TrialBannerProps = {
  phase: string;
  daysRemaining: number | null;
  writable: boolean;
  expiringSoon?: boolean;
  verificationStatus?: string | null;
};

export function TrialBanner({
  phase,
  daysRemaining,
  writable,
  expiringSoon = false,
  verificationStatus = null,
}: TrialBannerProps) {
  if (phase === "inactive") return null;

  // Mode coba: desa belum terverifikasi. Didahulukan di atas pesan langganan karena inilah yang membatasi.
  if (verificationStatus && verificationStatus !== "VERIFIED") {
    const pending = verificationStatus === "PENDING";
    return (
      <div className="bg-sky-50 border-b border-sky-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-sky-900">
        <div className="flex items-center gap-2">
          {pending ? <Clock className="h-4 w-4 shrink-0" /> : <Sparkles className="h-4 w-4 shrink-0" />}
          <span>
            {pending
              ? "Verifikasi desa sedang diperiksa. Sementara itu aplikasi berjalan dalam mode coba."
              : verificationStatus === "REJECTED"
                ? "Verifikasi desa belum disetujui. Lihat alasannya lalu ajukan ulang."
                : "Mode coba. Verifikasi desa untuk membuka semua fitur, gratis."}
          </span>
        </div>
        <Button size="sm" variant="outline" className="bg-background/60" asChild>
          <Link href="/verifikasi-desa">{pending ? "Lihat status" : "Verifikasi desa"}</Link>
        </Button>
      </div>
    );
  }

  const days = daysRemaining ?? 0;

  if (phase === "grace") {
    return (
      <div className="bg-red-50 border-b border-red-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-red-900">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Mode baca saja sementara. {days > 0 ? `${days} hari` : "Segera"}{" "}
            lagi desa beralih ke paket gratis.
          </span>
        </div>
        <Button size="sm" variant="destructive" asChild>
          <Link href="/billing">Lihat tagihan</Link>
        </Button>
      </div>
    );
  }

  if (phase === "trial") {
    const urgent = days <= 7;
    return (
      <div
        className={
          urgent
            ? "bg-amber-50 border-b border-amber-200 px-4 py-2 text-sm text-amber-900"
            : "bg-sky-50 border-b border-sky-200 px-4 py-2 text-sm text-sky-900"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {urgent ? (
              <Clock className="h-4 w-4 shrink-0" />
            ) : (
              <Sparkles className="h-4 w-4 shrink-0" />
            )}
            <span>
              Uji coba <strong>{days} hari</strong> lagi, setelah itu otomatis beralih ke paket gratis
              {!writable ? " (baca saja)" : ""}
            </span>
          </div>
          <Button size="sm" variant="outline" className="bg-background/60" asChild>
            <Link href="/asisten-ai">Coba Laras</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (
    phase === "active" &&
    expiringSoon &&
    daysRemaining != null &&
    daysRemaining <= SUBSCRIPTION_EXPIRING_SOON_DAYS
  ) {
    const urgent = daysRemaining <= SUBSCRIPTION_EXPIRING_URGENT_DAYS;
    return (
      <div
        className={
          urgent
            ? "bg-amber-50 border-b border-amber-200 px-4 py-2 text-sm text-amber-900"
            : "bg-sky-50 border-b border-sky-200 px-4 py-2 text-sm text-sky-900"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {urgent ? (
              <Clock className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>
              Paket langganan berakhir{" "}
              <strong>
                {days === 0 ? "hari ini" : `dalam ${days} hari`}
              </strong>
              . Setelah itu desa beralih ke paket gratis; perpanjang bila ingin tetap seperti sekarang.
            </span>
          </div>
          <Button size="sm" variant={urgent ? "default" : "outline"} asChild>
            <Link href="/billing">Perpanjang Paket</Link>
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
