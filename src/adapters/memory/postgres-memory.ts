import { PostgresMemoryClient } from "@anvia/memory-postgres";
import type { Message } from "@anvia/core";
import type { Pool } from "pg";
import type {
  MemberMemory,
  MemoryMessage,
  MemoryScopeRef,
} from "../../modules/conversations/contract.js";

const scopeFor = (ref: MemoryScopeRef) => ({
  sessionId: `${ref.senderId}:${ref.memberId}`,
  userId: ref.memberId,
});

const textOf = (message: Message): string | null => {
  if (message.role !== "user" && message.role !== "assistant") {
    return null;
  }

  return typeof message.content === "string" ? message.content : null;
};

export const createPostgresMemberMemory = async (pool: Pool): Promise<MemberMemory> => {
  const client = new PostgresMemoryClient({ client: pool });
  const store = client.memoryStore();

  await store.ensure();

  return {
    async load(ref: MemoryScopeRef): Promise<MemoryMessage[]> {
      const messages = await store.load({ scope: scopeFor(ref) });

      return messages.flatMap((message) => {
        const content = textOf(message);

        return content === null ? [] : [{ role: message.role as "user" | "assistant", content }];
      });
    },

    async append(
      ref: MemoryScopeRef,
      messages: MemoryMessage[],
      idempotencyKey: string,
      runId: string,
    ): Promise<void> {
      const result = await store.append({
        scope: scopeFor(ref),
        runId,
        turn: 1,
        messages,
        idempotencyKey,
      });

      if (result && result.status === "conflict") {
        throw new Error("memory append conflict");
      }
    },

    async clear(ref: MemoryScopeRef): Promise<void> {
      await store.clear({ scope: scopeFor(ref) });
    },
  };
};
