import type { Facility, FacilityDirectory, FacilityMatch } from "../contract.js";

export const MOCK_FACILITIES: Facility[] = [
  {
    id: "pkm-prambanan",
    name: "Puskesmas Prambanan",
    type: "puskesmas",
    address: "Jl. Raya Prambanan, Sleman (data mock)",
    phone: "0274-0000001",
    services: ["Poli Umum", "KIA", "Gizi", "PTM", "Imunisasi"],
    hours: [
      { day: "Senin-Jumat", open: "07:30", close: "14:00" },
      { day: "Sabtu", open: "07:30", close: "11:00" },
    ],
    verifiedAt: "2026-12-01T00:00:00.000Z",
    mock: true,
  },
  {
    id: "rsud-prambanan",
    name: "RSUD Prambanan",
    type: "rsud",
    address: "Jl. Raya Solo-Yogyakarta, Prambanan (data mock)",
    phone: "0274-0000002",
    services: ["IGD 24 jam", "Rawat jalan", "Rawat inap"],
    hours: [{ day: "Setiap hari", open: "00:00", close: "24:00" }],
    verifiedAt: "2026-12-01T00:00:00.000Z",
    mock: true,
  },
  {
    id: "posyandu-sambirejo",
    name: "Posyandu Sambirejo",
    type: "posyandu",
    address: "Balai Dusun Sambirejo (data mock)",
    phone: "-",
    services: ["Posbindu", "Imunisasi", "Penimbangan"],
    hours: [{ day: "Jadwal bergilir", open: "08:00", close: "11:00" }],
    verifiedAt: "2024-01-10T00:00:00.000Z",
    mock: true,
  },
];

const STALE_AFTER_MS = 180 * 24 * 60 * 60 * 1_000;

const isStale = (facility: Facility, now: Date): boolean =>
  now.getTime() - Date.parse(facility.verifiedAt) > STALE_AFTER_MS;

const normalize = (value: string): string => value.toLowerCase().replace(/\s+/g, " ").trim();

export const createFacilityDirectory = (
  facilities: Facility[] = MOCK_FACILITIES,
  now: Date = new Date(),
): FacilityDirectory => ({
  list(): FacilityMatch[] {
    return facilities.map((facility) => ({ facility, stale: isStale(facility, now) }));
  },

  search(text: string): FacilityMatch[] {
    const query = normalize(text);

    if (query.length === 0) {
      return [];
    }

    return this.list().filter(({ facility }) => {
      const haystack = normalize(
        [facility.name, facility.type, facility.address, ...facility.services].join(" "),
      );

      return query
        .split(" ")
        .filter((token) => token.length >= 3)
        .some((token) => haystack.includes(token));
    });
  },

  describe(match: FacilityMatch): string {
    const hours = match.facility.hours
      .map((entry) => `${entry.day} ${entry.open}-${entry.close}`)
      .join("; ");
    const verification = new Date(match.facility.verifiedAt).toISOString().slice(0, 10);

    if (match.stale) {
      return `${match.facility.name}: jadwal belum terkonfirmasi (verifikasi terakhir ${verification}). Konfirmasi langsung ke faskes sebelum berangkat.`;
    }

    return `${match.facility.name} (data mock, diverifikasi ${verification}): ${hours}. Konfirmasi ulang jadwal sebelum berangkat.`;
  },
});
