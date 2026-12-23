import { FREE_LIMITS, PAID_FROM, VERIFICATION_SUMMARY } from "@/lib/marketing/offer";

/** FAQ halaman /harga: satu sumber untuk tampilan (DOM) dan JSON-LD FAQPage. */
export const HARGA_FAQS: { question: string; answer: string }[] = [
  {
    question: "Berapa biaya yang harus dibayar desa?",
    answer:
      "Aplikasi intinya gratis untuk desa yang sudah terverifikasi: data warga, layanan surat, keuangan, perencanaan, modul program desa, dan aplikasi seluler untuk warga. Yang berbayar hanya layanan tambahan, dan semuanya opsional.",
  },
  {
    question: "Apa syarat mendapat akses penuh?",
    answer: `${VERIFICATION_SUMMARY} Sebelum disetujui, data warga dibatasi ${FREE_LIMITS.unverifiedResidents} orang, desa belum tampil di aplikasi warga, dan website desa belum bisa diterbitkan.`,
  },
  {
    question: "Apa saja yang berbayar?",
    answer: `Website Desa kustom (${PAID_FROM.websiteSetup} di awal termasuk 12 bulan pertama, lalu ${PAID_FROM.websiteMonthly} per bulan), kapasitas absensi di atas ${FREE_LIMITS.attendanceStaff} perangkat (mulai ${PAID_FROM.attendanceCapacity} per bulan), GPS radius untuk absensi (${PAID_FROM.gps} per bulan), penyimpanan arsip di atas ${FREE_LIMITS.arsipGb} GB (mulai ${PAID_FROM.arsip} per bulan), dan isi ulang kredit Asisten Desa AI.`,
  },
  {
    question: "Berapa perangkat desa yang bisa memakai absensi?",
    answer: `Paket Gratis mencakup absensi QR untuk ${FREE_LIMITS.attendanceStaff} perangkat desa dengan riwayat ${FREE_LIMITS.attendanceHistoryDays} hari. Kapasitas lebih besar tersedia mulai ${PAID_FROM.attendanceCapacity} per bulan, dan GPS radius dijual terpisah.`,
  },
  {
    question: "Bagaimana cara kerja kredit Asisten Desa AI?",
    answer: `Desa mendapat ${FREE_LIMITS.aiCredits.toLocaleString("id-ID")} kredit awal saat lolos verifikasi, diberikan ke akun admin yang mengajukan. Satu pertanyaan memakai 1 kredit, dan kredit tidak dipotong bila jawaban gagal dibuat. Jika habis, kredit bisa diisi ulang mulai ${PAID_FROM.aiPackage} untuk ${PAID_FROM.aiPackageCredits} kredit.`,
  },
  {
    question: "Apakah Paket Gratis hanya masa percobaan?",
    answer:
      "Bukan. Paket Gratis tidak punya tanggal berakhir dan tidak meminta data pembayaran saat mendaftar.",
  },
  {
    question: "Bagaimana dengan desa yang sudah membayar Paket Lengkap atau paket lama?",
    answer:
      "Desa tetap memakai paket dan harganya sampai masa berlaku habis, dan bisa memperpanjangnya dari halaman Tagihan. Bila tidak diperpanjang, desa pindah ke Paket Gratis dan datanya tidak dihapus.",
  },
  {
    question: "Bagaimana cara pembayarannya?",
    answer:
      "Pembayaran layanan tambahan lewat transfer bank atau metode yang tersedia di halaman Tagihan. Kami juga bisa membantu kebutuhan administrasi untuk pencairan APBDes.",
  },
  {
    question: "Apakah data desa kami aman?",
    answer:
      "Kami menerapkan praktik keamanan cloud standar: koneksi HTTPS, kontrol akses berbasis peran, serta jejak audit untuk tindakan tulis di dashboard dan aplikasi seluler. Kebutuhan compliance khusus dibahas bersama tim IT/wilayah Anda.",
  },
  {
    question: "Bagaimana dengan kabupaten atau kecamatan yang ingin memantau banyak desa?",
    answer:
      "Untuk pemantauan lintas desa dan dashboard akuntabilitas wilayah, hubungi tim kami. Skema lisensi kabupaten dibahas langsung sesuai jumlah desa dan kebutuhan.",
  },
];
