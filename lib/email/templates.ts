import { renderEmail, type EmailContent } from "./render";

const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(d) + " WIB";

/** Undangan akun baru: tautan sekali pakai untuk membuat kata sandi sendiri. */
export function inviteEmail(o: { name: string; villageName: string; invitedBy?: string | null; link: string; expiresAt: Date }): EmailContent {
  return renderEmail({
    subject: `Undangan akun Klandesa — ${o.villageName}`,
    title: `Halo ${o.name}, akun Klandesa Anda siap`,
    paragraphs: [
      `${o.invitedBy ? `${o.invitedBy} dari ` : ""}${o.villageName} telah membuatkan akun Klandesa untuk Anda.`,
      `Klik tombol di bawah untuk membuat kata sandi Anda sendiri, lalu masuk dengan email ini. Tautan berlaku sampai ${fmtDate(o.expiresAt)} dan hanya bisa dipakai satu kali.`,
    ],
    cta: { label: "Buat kata sandi", url: o.link },
    note: "Jika Anda tidak merasa menjadi bagian dari desa ini, abaikan email ini; tidak ada yang terjadi pada akun tanpa tindakan Anda.",
  });
}

/** Atur ulang kata sandi (lupa sandi atau diminta admin). */
export function resetEmail(o: { name: string; link: string; expiresAt: Date; byAdmin: boolean }): EmailContent {
  return renderEmail({
    subject: "Atur ulang kata sandi Klandesa",
    title: `Halo ${o.name}, atur ulang kata sandi Anda`,
    paragraphs: [
      o.byAdmin
        ? "Admin desa Anda meminta atur ulang kata sandi untuk akun ini. Kata sandi lama sudah tidak berlaku."
        : "Kami menerima permintaan untuk mengatur ulang kata sandi akun Klandesa Anda.",
      `Klik tombol di bawah untuk membuat kata sandi baru. Tautan berlaku sampai ${fmtDate(o.expiresAt)} dan hanya bisa dipakai satu kali.`,
    ],
    cta: { label: "Buat kata sandi baru", url: o.link },
    note: o.byAdmin
      ? "Jika Anda tidak mengenali permintaan ini, hubungi admin desa Anda."
      : "Jika bukan Anda yang meminta, abaikan email ini; kata sandi Anda tetap seperti semula.",
  });
}

/** Pemberitahuan keamanan setelah kata sandi diganti. */
export function passwordChangedEmail(o: { name: string; at: Date; loginUrl: string }): EmailContent {
  return renderEmail({
    subject: "Kata sandi akun Klandesa Anda diganti",
    title: `Halo ${o.name}, kata sandi Anda baru saja diganti`,
    paragraphs: [
      `Kata sandi akun Klandesa Anda diganti pada ${fmtDate(o.at)}. Semua sesi sebelumnya (web dan aplikasi seluler) telah dikeluarkan.`,
      "Jika ini memang Anda, tidak ada yang perlu dilakukan.",
    ],
    cta: { label: "Amankan akun saya (atur ulang kata sandi)", url: o.loginUrl },
    note: "Jika bukan Anda, segera atur ulang kata sandi lewat tombol di atas dan beri tahu admin desa Anda.",
  });
}

/** Sambutan untuk desa yang baru mendaftar (satu kali). */
export function welcomeEmail(o: { name: string; villageName: string; confirmUrl: string }): EmailContent {
  return renderEmail({
    subject: `Konfirmasi email Anda — ${o.villageName}`,
    title: `Selamat datang, ${o.name}`,
    paragraphs: [
      `Desa ${o.villageName} sudah terdaftar di Klandesa. Saat ini akun berjalan dalam mode coba: semua menu bisa dijelajahi dengan data warga terbatas.`,
      "Untuk membuka penuh secara gratis: (1) konfirmasi email lewat tombol di bawah, lalu (2) unggah SK jabatan dan surat penunjukan berkop desa di menu Verifikasi Desa. Tim kami memeriksanya secara manual.",
    ],
    cta: { label: "Konfirmasi email", url: o.confirmUrl },
    note: "Tautan berlaku 7 hari. Jika bukan Anda yang mendaftar, abaikan saja email ini.",
  });
}

export function confirmEmailEmail(o: { name: string; confirmUrl: string }): EmailContent {
  return renderEmail({
    subject: "Konfirmasi email akun Klandesa",
    title: `Halo, ${o.name}`,
    paragraphs: ["Tekan tombol di bawah untuk mengonfirmasi alamat email akun Klandesa Anda."],
    cta: { label: "Konfirmasi email", url: o.confirmUrl },
    note: "Tautan berlaku 7 hari. Jika Anda tidak memintanya, abaikan saja email ini.",
  });
}

export function verificationResultEmail(o: { villageName: string; approved: boolean; note: string | null; url: string }): EmailContent {
  return renderEmail({
    subject: o.approved ? `Desa ${o.villageName} sudah terverifikasi` : `Verifikasi desa ${o.villageName} perlu diperbaiki`,
    title: o.approved ? "Verifikasi disetujui" : "Verifikasi belum bisa disetujui",
    paragraphs: o.approved
      ? [`Desa ${o.villageName} sudah terverifikasi. Impor data warga, aplikasi warga, dan halaman publik desa kini terbuka, tanpa biaya.`]
      : [`Pengajuan verifikasi desa ${o.villageName} belum bisa kami setujui.`, `Alasan: ${o.note ?? "-"}`, "Silakan perbaiki dan ajukan lagi."],
    cta: { label: o.approved ? "Buka Klandesa" : "Ajukan ulang", url: o.url },
  });
}
