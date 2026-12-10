import type { MemberMemory } from "../../conversations/contract.js";
import type { ConsentGrant, ConsentPurpose, ConsentStore } from "../contract.js";

export interface ConsentLifecycleDependencies {
  consents: ConsentStore;
  memory?: MemberMemory | undefined;
  reminders?: { cancelForMember(memberId: string): Promise<number> } | undefined;
}

export interface RevokeConsentInput {
  memberId: string;
  senderId: string;
  purpose: ConsentPurpose;
}

export interface ConsentLifecycle {
  grant(input: ConsentGrant): Promise<string>;
  revoke(input: RevokeConsentInput): Promise<boolean>;
}

export const createConsentLifecycle = (
  dependencies: ConsentLifecycleDependencies,
): ConsentLifecycle => ({
  grant: (input) => dependencies.consents.grant(input),

  async revoke(input) {
    const revoked = await dependencies.consents.revoke(input.memberId, input.purpose);

    if (input.purpose === "reminder" && dependencies.reminders) {
      await dependencies.reminders.cancelForMember(input.memberId);
    }

    if (input.purpose === "profile" && dependencies.memory) {
      const senderIds = new Set([
        input.senderId,
        ...(await dependencies.consents.senderIdsForMember(input.memberId)),
      ]);

      for (const senderId of senderIds) {
        await dependencies.memory.clear({ senderId, memberId: input.memberId });
      }
    }

    return revoked;
  },
});
