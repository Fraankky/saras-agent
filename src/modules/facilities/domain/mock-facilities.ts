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

const normalize = (value: string): string =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const tokensOf = (value: string): string[] =>
  normalize(value)
    .split(" ")
    .filter((token) => token.length >= 3);

const scoreFacility = (facility: Facility, tokens: string[]): number => {
  const name = normalize(facility.name);
  const type = normalize(facility.type);
  const services = normalize(facility.services.join(" "));
  const address = normalize(facility.address);
  let score = 0;

  for (const token of tokens) {
    if (name.includes(token)) {
      score += 100;
    } else if (type.includes(token)) {
      score += 50;
    } else if (services.includes(token)) {
      score += 20;
    } else if (address.includes(token)) {
      score += 10;
    }
  }

  return score;
};

export const createFacilityDirectory = (
  facilities: Facility[] = MOCK_FACILITIES,
  clock: () => Date = () => new Date(),
): FacilityDirectory => ({
  list(): FacilityMatch[] {
    const now = clock();

    return facilities.map((facility) => ({ facility, stale: isStale(facility, now) }));
  },

  search(text: string): FacilityMatch[] {
    const tokens = tokensOf(text);

    if (tokens.length === 0) {
      return [];
    }

    return this.list()
      .flatMap((match) => {
        const score = scoreFacility(match.facility, tokens);

        return score > 0 ? [{ match, score }] : [];
      })
      .sort((left, right) => right.score - left.score)
      .map(({ match }) => match);
  },

  get(id: string): FacilityMatch | null {
    return this.list().find(({ facility }) => facility.id === id) ?? null;
  },

  describe(match: FacilityMatch): string {
    const hours = match.facility.hours
      .map((entry) => `${entry.day} ${entry.open}-${entry.close}`)
      .join("; ");
    const verification = new Date(match.facility.verifiedAt).toISOString().slice(0, 10);

    if (match.stale) {
      return `${match.facility.name}: jadwal belum terkonfirmasi (verifikasi terakhir ${verification}). Alamat: ${match.facility.address}. Konfirmasi langsung ke faskes sebelum berangkat.`;
    }

    return `${match.facility.name} (data mock, diverifikasi ${verification}): ${hours}. Alamat: ${match.facility.address}; telepon: ${match.facility.phone}. Konfirmasi ulang jadwal sebelum berangkat.`;
  },
});
