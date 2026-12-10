import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPostgresMemberMemory } from "../../src/adapters/memory/postgres-memory.js";
import type { MemberMemory } from "../../src/modules/conversations/contract.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";

describe("Postgres member memory", () => {
  let database: TestSchema;
  let memory: MemberMemory;

  beforeEach(async () => {
    database = await createTestSchema();
    await migrateTestSchema(database.pool);
    memory = await createPostgresMemberMemory(database.pool);
  });

  afterEach(async () => {
    await database.drop();
  });

  it("persists a scoped conversation and is idempotent by inbox key", async () => {
    const scope = { senderId: "sender-1", memberId: "member-1" };
    const messages = [
      { role: "user" as const, content: "Saya minum obat tiap pagi." },
      { role: "assistant" as const, content: "Baik, saya catat dalam riwayat percakapan." },
    ];

    await memory.append(scope, messages, "inbox:one", "inbox:one");
    await memory.append(scope, messages, "inbox:one", "inbox:one");

    expect(await memory.load(scope)).toEqual(messages);

    await expect(
      memory.append(scope, [{ role: "user", content: "isi berbeda" }], "inbox:one", "inbox:one"),
    ).rejects.toThrow("memory append conflict");
  });

  it("does not expose one member's memory to another scope", async () => {
    await memory.append(
      { senderId: "sender-1", memberId: "member-1" },
      [{ role: "user", content: "rahasia anggota satu" }],
      "inbox:a",
      "inbox:a",
    );

    expect(await memory.load({ senderId: "sender-1", memberId: "member-2" })).toEqual([]);
  });

  it("clears memory for revocation", async () => {
    const scope = { senderId: "sender-1", memberId: "member-1" };

    await memory.append(scope, [{ role: "user", content: "riwayat" }], "inbox:b", "inbox:b");
    await memory.clear(scope);

    expect(await memory.load(scope)).toEqual([]);
  });
});
