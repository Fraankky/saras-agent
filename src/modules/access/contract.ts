export type Channel = "telegram" | "wa";

export interface SenderRef {
  channel: Channel;
  externalId: string;
}

export interface SenderRecord {
  id: string;
  channel: Channel;
  externalId: string;
  role: "citizen";
}

export interface SenderDirectory {
  ensureSender(ref: SenderRef): Promise<SenderRecord>;
}

export interface KaderActor {
  senderId: string;
  role: "kader" | "puskesmas" | "desa";
  dusun: string | null;
}

export interface KaderAuth {
  authenticate(apiKey: string): Promise<KaderActor | null>;
}
