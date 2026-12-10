export interface RetentionPurgeResult {
  inboxDeleted: number;
  signalsDeleted: number;
}

export interface RetentionService {
  purgeExpired(days: number): Promise<RetentionPurgeResult>;
  deleteMemberData(memberId: string): Promise<boolean>;
}
