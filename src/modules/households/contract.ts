export type ConsentPurpose = "profile" | "reminder" | "escalation";

export interface MemberContext {
  id: string;
  householdId: string;
  dusun: string;
  name: string;
  relation: string;
  language: "id" | "jv";
  sex: "female" | "male" | "other" | "unknown";
  ageBand: "0-4" | "5-17" | "18-59" | "60+" | "unknown";
  profileConsent: boolean;
  reminderConsent: boolean;
  escalationConsent: boolean;
}

export type MemberResolution =
  | { status: "resolved"; member: MemberContext }
  | { status: "ambiguous"; candidateCount: number }
  | { status: "consent_required" }
  | { status: "no_household" };

export interface HouseholdResolver {
  resolve(senderId: string, text: string): Promise<MemberResolution>;
}

export interface ConsentGrant {
  memberId: string;
  purpose: ConsentPurpose;
  documentVersion: string;
  grantedBySenderId: string;
}

export interface ConsentStore {
  grant(input: ConsentGrant): Promise<string>;
  revoke(memberId: string, purpose: ConsentPurpose): Promise<boolean>;
  has(memberId: string, purpose: ConsentPurpose): Promise<boolean>;
  senderIdsForMember(memberId: string): Promise<string[]>;
}
