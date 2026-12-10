import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createConsentStore,
  createHouseholdResolver,
} from "../../src/modules/households/persistence/households.js";
import { createConsentLifecycle } from "../../src/modules/households/application/consent.js";
import type { MemberMemory, MemoryScopeRef } from "../../src/modules/conversations/contract.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedHousehold } from "./support/households.js";

describe("households and consent", () => {
  let database: TestSchema;

  beforeEach(async () => {
    database = await createTestSchema();
    await migrateTestSchema(database.pool);
  });

  afterEach(async () => {
    await database.drop();
  });

  const seedH1 = async () =>
    seedHousehold(database.pool, {
      senderExternalId: "h1-sender",
      members: [
        { name: "Mbah Sri", relation: "mbah", sex: "female" },
        { name: "Bapak Surya", relation: "bapak", sex: "male" },
        { name: "Ibu Rina", relation: "ibu", sex: "female", default: true, reminderConsent: true },
        { name: "Bima", relation: "balita", sex: "male" },
        { name: "Nina", relation: "bayi", sex: "female" },
      ],
    });

  const seedH2 = async () =>
    seedHousehold(database.pool, {
      senderExternalId: "h2-shared",
      members: [
        { name: "Ibu Sari", relation: "ibu", sex: "female", default: true },
        { name: "Ibu Wati", relation: "ibu", sex: "female" },
      ],
    });

  it("resolves an explicit member and the sender default", async () => {
    const h1 = await seedH1();
    const resolver = createHouseholdResolver(database.pool);

    const explicit = await resolver.resolve(h1.senderId, "Mbah Sri, tensi 180/110.");

    expect(explicit).toMatchObject({
      status: "resolved",
      member: { name: "Mbah Sri", profileConsent: true },
    });

    const fallback = await resolver.resolve(h1.senderId, "Kapan kontrol hipertensi?");

    expect(fallback).toMatchObject({
      status: "resolved",
      member: { name: "Ibu Rina", profileConsent: true },
    });
  });

  it("clarifies a shared number with two matching female members", async () => {
    const h2 = await seedH2();
    const resolver = createHouseholdResolver(database.pool);

    expect(await resolver.resolve(h2.senderId, "Ibu saya pusing.")).toEqual({
      status: "ambiguous",
      candidateCount: 2,
    });
  });

  it("does not grant cross-channel or unregistered senders a household", async () => {
    await seedH1();
    const otherChannel = await database.pool.query<{ id: string }>(
      "INSERT INTO senders (channel, external_id) VALUES ('wa', 'telegram-friend') RETURNING id",
    );
    const senderId = otherChannel.rows[0]?.id ?? "";

    expect(
      await createHouseholdResolver(database.pool).resolve(senderId, "Ibu saya pusing."),
    ).toEqual({ status: "no_household" });
  });

  it("resolves the only member when no default is set", async () => {
    const h3 = await seedHousehold(database.pool, {
      senderExternalId: "h3-single",
      members: [{ name: "Budi", relation: "kepala keluarga", sex: "male" }],
    });

    expect(
      await createHouseholdResolver(database.pool).resolve(h3.senderId, "Kapan kontrol?"),
    ).toMatchObject({
      status: "resolved",
      member: { name: "Budi" },
    });
  });

  it("does not resolve a member from a substring", async () => {
    const h3 = await seedHousehold(database.pool, {
      senderExternalId: "h3-word",
      members: [
        { name: "Budi", relation: "kepala keluarga", sex: "male", default: true },
        { name: "Ani", relation: "anak", sex: "female" },
      ],
    });

    expect(
      await createHouseholdResolver(database.pool).resolve(
        h3.senderId,
        "Saya ikut organisasi desa besok.",
      ),
    ).toMatchObject({ status: "resolved", member: { name: "Budi" } });
  });

  it("clears memory for every linked sender and can retry a failed clear", async () => {
    const h1 = await seedH1();
    const secondSender = await database.pool.query<{ id: string }>(
      "INSERT INTO senders (channel, external_id) VALUES ('wa', 'h1-second') RETURNING id",
    );
    const secondSenderId = secondSender.rows[0]?.id ?? "";
    await database.pool.query(
      "INSERT INTO household_senders (sender_id, household_id) VALUES ($1, $2)",
      [secondSenderId, h1.householdId],
    );

    const mbahId = h1.memberIds["Mbah Sri"] ?? "";
    const clears: MemoryScopeRef[] = [];
    let failOnce = true;
    const memory: MemberMemory = {
      load: async () => [],
      append: async () => undefined,
      clear: async (ref) => {
        if (failOnce && ref.senderId === secondSenderId) {
          failOnce = false;
          throw new Error("transient clear failure");
        }

        clears.push(ref);
      },
    };
    const lifecycle = createConsentLifecycle({
      consents: createConsentStore(database.pool),
      memory,
    });

    await expect(
      lifecycle.revoke({ memberId: mbahId, senderId: h1.senderId, purpose: "profile" }),
    ).rejects.toThrow("transient clear failure");

    await expect(
      lifecycle.revoke({ memberId: mbahId, senderId: h1.senderId, purpose: "profile" }),
    ).resolves.toBe(false);
    expect(new Set(clears.map((ref) => ref.senderId))).toEqual(
      new Set([h1.senderId, secondSenderId]),
    );
  });

  it("clears member memory when profile consent is revoked", async () => {
    const h1 = await seedH1();
    const cleared: MemoryScopeRef[] = [];
    const memory: MemberMemory = {
      load: async () => [],
      append: async () => undefined,
      clear: async (ref) => {
        cleared.push(ref);
      },
    };
    const lifecycle = createConsentLifecycle({
      consents: createConsentStore(database.pool),
      memory,
    });
    const mbahId = h1.memberIds["Mbah Sri"] ?? "";

    await expect(
      lifecycle.revoke({ memberId: mbahId, senderId: h1.senderId, purpose: "profile" }),
    ).resolves.toBe(true);
    expect(cleared).toEqual([{ senderId: h1.senderId, memberId: mbahId }]);
  });

  it("revokes and re-grants profile consent", async () => {
    const h1 = await seedH1();
    const consents = createConsentStore(database.pool);
    const resolver = createHouseholdResolver(database.pool);
    const mbahId = h1.memberIds["Mbah Sri"] ?? "";

    expect(await consents.has(mbahId, "profile")).toBe(true);
    expect(await consents.revoke(mbahId, "profile")).toBe(true);
    expect(await consents.has(mbahId, "profile")).toBe(false);
    expect(await resolver.resolve(h1.senderId, "Mbah Sri pusing.")).toEqual({
      status: "consent_required",
    });

    await consents.grant({
      memberId: mbahId,
      purpose: "profile",
      documentVersion: "test-v2",
      grantedBySenderId: h1.senderId,
    });

    expect(await consents.has(mbahId, "profile")).toBe(true);
    expect(await resolver.resolve(h1.senderId, "Mbah Sri pusing.")).toMatchObject({
      status: "resolved",
    });
  });
});
