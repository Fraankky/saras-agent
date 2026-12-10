import type { Pool } from "pg";
import type { MemberMemory } from "../../conversations/contract.js";
import type { ConsentStore } from "../../households/contract.js";
import type { RetentionPurgeResult, RetentionService } from "../contract.js";

export interface RetentionDependencies {
  pool: Pool;
  consents: ConsentStore;
  memory: MemberMemory;
}

export const createRetentionService = (dependencies: RetentionDependencies): RetentionService => ({
  async purgeExpired(days): Promise<RetentionPurgeResult> {
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw new Error("invalid retention window");
    }

    const inbox = await dependencies.pool.query(
      `
        DELETE FROM inbox_messages
        WHERE received_at < now() - make_interval(days => $1)
          AND status IN ('processed', 'failed')
      `,
      [days],
    );
    const signals = await dependencies.pool.query(
      `DELETE FROM complaint_signals WHERE created_at < now() - make_interval(days => $1)`,
      [days],
    );

    return {
      inboxDeleted: inbox.rowCount ?? 0,
      signalsDeleted: signals.rowCount ?? 0,
    };
  },

  async deleteMemberData(memberId): Promise<boolean> {
    const senderIds = await dependencies.consents.senderIdsForMember(memberId);

    for (const senderId of senderIds) {
      await dependencies.memory.clear({ senderId, memberId });
    }

    const deleted = await dependencies.pool.query("DELETE FROM household_members WHERE id = $1", [
      memberId,
    ]);

    return (deleted.rowCount ?? 0) > 0;
  },
});
