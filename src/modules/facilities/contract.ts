export interface FacilityHours {
  day: string;
  open: string;
  close: string;
}

export interface Facility {
  id: string;
  name: string;
  type: "puskesmas" | "rsud" | "posyandu" | "pustu";
  address: string;
  phone: string;
  services: string[];
  hours: FacilityHours[];
  verifiedAt: string;
  mock: true;
}

export interface FacilityMatch {
  facility: Facility;
  stale: boolean;
}

export interface FacilityDirectory {
  list(): FacilityMatch[];
  search(text: string): FacilityMatch[];
  get(id: string): FacilityMatch | null;
  describe(match: FacilityMatch): string;
}
