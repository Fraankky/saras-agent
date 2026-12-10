import type { Assessment } from "../../triage/contract.js";

export interface Reply {
  body: string;
  priority: "normal" | "emergency";
}

export const replyFor = (assessment: Assessment): Reply => {
  if (assessment.kind === "emergency") {
    return {
      body: "Pesan ini terdeteksi sebagai tanda bahaya. Segera menuju IGD atau puskesmas terdekat, atau hubungi layanan darurat setempat. Jangan menunggu balasan berikutnya.",
      priority: "emergency",
    };
  }

  if (assessment.kind === "clarify") {
    return {
      body: "Saya belum dapat memastikan maksud pesan ini. Jika ada nyeri dada, sesak berat, kejang, perdarahan, atau keluhan berat lain, segera ke fasilitas kesehatan terdekat.",
      priority: "normal",
    };
  }

  return {
    body: "Pesan diterima. Pada tahap demo ini saya baru dapat membantu mengenali tanda bahaya; layanan edukasi dan pendataan keluarga belum aktif.",
    priority: "normal",
  };
};

export const AMBIGUOUS_MEMBER_REPLY =
  'Saya perlu memastikan anggota keluarga yang dimaksud. Sebutkan nama atau perannya, misalnya "Mbah Sri" atau "Bapak Surya", agar saya tidak memakai profil yang salah.';

export const CONSENT_REQUIRED_REPLY =
  "Saya belum memiliki izin untuk memakai profil atau riwayat anggota keluarga ini. Berikan persetujuan penyimpanan profil terlebih dahulu; tanpa itu saya hanya dapat memberi arahan darurat jika ada tanda bahaya.";

export const MEMORY_CONSENT_REPLY =
  "Saya belum diizinkan menyimpan profil atau riwayat percakapan ini. Berikan persetujuan penyimpanan profil sebelum meminta saya mengingat kondisi anggota keluarga.";

export const REMINDER_DEFERRED_REPLY =
  "Pengingat obat/kontrol belum aktif pada fase demo ini. Jika Anda meminta pengingat, fitur tersebut akan tersedia pada fase tindak lanjut setelah persetujuan pengingat dicatat.";

export const REMINDER_CONSENT_REPLY =
  "Saya belum memiliki izin pengingat untuk anggota ini. Persetujuan pengingat harus dicatat terpisah sebelum saya membuat jadwal.";

export const REMINDER_TIME_REPLY =
  'Sebutkan jam pengingat, misalnya "jam tujuh pagi" atau "jam 19:00".';

export const REMINDER_CONFIRMED_REPLY = "Konfirmasi pengingat dicatat. Terima kasih.";

export const REMINDER_NOTHING_TO_CONFIRM_REPLY =
  "Belum ada pengingat terkirim yang dapat dikonfirmasi.";
