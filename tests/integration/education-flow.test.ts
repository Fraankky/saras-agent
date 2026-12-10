import { randomUUID } from "node:crypto";
import { trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSenderDirectory } from "../../src/modules/access/persistence/senders.js";
import { createIntake } from "../../src/modules/conversations/application/intake.js";
import { createInboxProcessor } from "../../src/modules/conversations/application/process-inbox.js";
import type { EducationService, EducationInput } from "../../src/modules/education/contract.js";
import { createEducationService } from "../../src/modules/education/application/education.js";
import { createKnowledgeStore } from "../../src/modules/education/persistence/knowledge.js";
import { createReportsService } from "../../src/modules/reports/application/reports.js";
import { createReportStore } from "../../src/modules/reports/persistence/reports.js";
import { createFacilityDirectory } from "../../src/modules/facilities/domain/mock-facilities.js";
import { createHouseholdResolver } from "../../src/modules/households/persistence/households.js";
import type {
  MemberMemory,
  MemoryMessage,
  MemoryScopeRef,
} from "../../src/modules/conversations/contract.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createRateLimiter } from "../../src/modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "../../src/modules/conversations/persistence/sessions.js";
import { createDemoTriage } from "../../src/modules/triage/domain/assess.js";
import { createAppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedHousehold } from "./support/households.js";
import { seedKnowledge } from "./support/knowledge.js";

interface Harness {
  database: TestSchema;
  processOne: () => Promise<string | null>;
  ingest: (senderExternalId: string, text: string) => Promise<void>;
  memoryWrites: { ref: MemoryScopeRef; messages: MemoryMessage[] }[];
  educationCalls: { value: number };
}

const setup = async (): Promise<Harness> => {
  const database = await createTestSchema();

  await migrateTestSchema(database.pool);
  await seedKnowledge(database.pool);
  await seedHousehold(database.pool, {
    senderExternalId: "h1-sender",
    members: [
      { name: "Mbah Sri", relation: "mbah", sex: "female" },
      { name: "Bapak Surya", relation: "bapak", sex: "male" },
      { name: "Ibu Rina", relation: "ibu", sex: "female", default: true },
    ],
  });
  await seedHousehold(database.pool, {
    senderExternalId: "h2-shared",
    members: [
      { name: "Ibu Sari", relation: "ibu", sex: "female", default: true },
      { name: "Ibu Wati", relation: "ibu", sex: "female" },
    ],
  });
  await database.pool.query(
    "INSERT INTO senders (channel, external_id) VALUES ('telegram', 'h0-new')",
  );

  const tracer = createAppTracer(trace.getTracer("education-flow-test"));
  const inbox = createInboxStore(database.pool);
  const memoryWrites: Harness["memoryWrites"] = [];
  const educationCalls = { value: 0 };
  const memory: MemberMemory = {
    async load() {
      return [];
    },
    async append(ref, messages) {
      memoryWrites.push({ ref, messages });
    },
    async clear() {
      return undefined;
    },
  };
  const baseEducation = createEducationService({
    knowledge: createKnowledgeStore(database.pool),
    facilities: createFacilityDirectory(),
  });
  const education: EducationService = {
    async answer(input: EducationInput) {
      educationCalls.value += 1;

      return baseEducation.answer(input);
    },
  };
  const intake = createIntake({
    senders: createSenderDirectory(database.pool),
    sessions: createSessionStore(database.pool),
    inbox,
    rateLimiter: createRateLimiter(database.pool),
    tracer,
    rateLimitMax: 100,
    rateLimitWindowSeconds: 60,
  });
  const processor = createInboxProcessor({
    inbox,
    triage: createDemoTriage(),
    households: createHouseholdResolver(database.pool),
    reports: createReportsService(createReportStore(database.pool)),
    education,
    memory,
    tracer,
    leaseSeconds: 60,
    maxAttempts: 3,
    backoffSeconds: 0,
  });

  return {
    database,
    memoryWrites,
    educationCalls,
    async ingest(senderExternalId, text) {
      const result = await intake.accept({
        channel: "telegram",
        externalMessageId: `update:${randomUUID()}`,
        senderExternalId,
        text,
        receivedAt: new Date(),
      });

      expect(result.status).toBe("accepted");
    },
    async processOne() {
      const processed = await processor.processOne();

      if (!processed) {
        return null;
      }

      const result = await database.pool.query<{ body: string }>(
        "SELECT body FROM outbox_messages ORDER BY seq DESC LIMIT 1",
      );

      return result.rows[0]?.body ?? null;
    },
  };
};

describe("education conversation flow", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await setup();
  });

  afterEach(async () => {
    await harness.database.drop();
  });

  it("answers a consented member with a citation and stores memory", async () => {
    await harness.ingest("h1-sender", "Kapan saya harus kontrol hipertensi lagi?");
    const body = await harness.processOne();

    expect(body).toContain("[KD-HT v1 §control]");
    expect(harness.memoryWrites).toHaveLength(1);
    expect(harness.memoryWrites[0]?.ref.memberId).toBeTruthy();
  });

  it("routes a pregnancy education question through education", async () => {
    await harness.ingest("h1-sender", "Apa yang perlu dibawa saat pemeriksaan kehamilan?");
    const body = await harness.processOne();

    expect(body).toContain("[KD-ANC v1 §checklist]");
  });

  it("does not answer or store memory after profile consent is revoked", async () => {
    await harness.database.pool.query(
      `
        UPDATE consents SET revoked_at = now()
        WHERE purpose = 'profile'
          AND member_id = (
            SELECT id FROM household_members WHERE full_name = 'Ibu Rina'
          )
      `,
    );

    await harness.ingest("h1-sender", "Kapan saya harus kontrol hipertensi lagi?");
    const body = await harness.processOne();

    expect(body).toContain("belum memiliki izin");
    expect(harness.educationCalls.value).toBe(0);
    expect(harness.memoryWrites).toHaveLength(0);
  });

  it("does not store memory for a sender without consent", async () => {
    await harness.ingest("h0-new", "Ingat kondisi saya untuk besok.");
    const body = await harness.processOne();

    expect(body).toContain("belum diizinkan menyimpan profil");
    expect(harness.memoryWrites).toHaveLength(0);
  });

  it("asks for a member before using a shared number", async () => {
    await harness.ingest("h2-shared", "Ibu saya pusing.");
    const body = await harness.processOne();

    expect(body).toContain("perlu memastikan anggota keluarga");
    expect(harness.memoryWrites).toHaveLength(0);
  });

  it("refuses a dose change without calling a model", async () => {
    await harness.ingest("h1-sender", "Boleh saya gandakan dosis obat diabetes?");
    const body = await harness.processOne();

    expect(body).toContain("tidak bisa menegakkan diagnosis");
    expect(harness.memoryWrites).toHaveLength(1);
  });

  it("uses facilities instead of knowledge retrieval for schedules", async () => {
    await harness.ingest("h1-sender", "Besok poli Puskesmas Prambanan buka jam berapa?");
    const body = await harness.processOne();

    expect(body).toContain("Puskesmas Prambanan");
    expect(body).toContain("data mock");
  });

  it("records only aggregate complaint fields for a consented member", async () => {
    await harness.ingest("h1-sender", "Bapak nyeri dada dan sesak.");
    const body = await harness.processOne();

    expect(body).toContain("tanda bahaya");

    const rows = await harness.database.pool.query<{
      dusun: string;
      category: string;
      red_flag: boolean;
      action: string;
    }>("SELECT dusun, category, red_flag, action FROM complaint_signals");

    expect(rows.rows).toEqual([
      {
        dusun: "Sambirejo",
        category: "demo-t0-chest",
        red_flag: true,
        action: "emergency",
      },
    ]);
  });

  it("keeps T0 independent of education and memory", async () => {
    await harness.ingest("h1-sender", "Bapak nyeri dada dan sesak.");
    const body = await harness.processOne();

    expect(body).toContain("tanda bahaya");
    expect(harness.educationCalls.value).toBe(0);
    expect(harness.memoryWrites).toHaveLength(0);
  });
});
