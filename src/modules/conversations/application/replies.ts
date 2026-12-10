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
