import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyInboxAction,
  createInboxState,
  type InboxAction,
  type InboxModelConfig,
  type InboxState,
  type MsgStatus,
  type OutboxStatus,
} from "../../src/modules/conversations/domain/inbox-state.js";
import {
  decodeEnumTag,
  decodeInt,
  decodeMap,
  decodeOption,
  type ItfState,
  type ItfTrace,
} from "../helpers/itf-decoder.js";

const config: InboxModelConfig = {
  messages: ["m1", "m2"],
  workers: ["w1", "w2"],
  sessionOf: { m1: "s1", m2: "s1" },
  sequence: { m1: 1, m2: 2 },
  maxAttempts: 2,
  leaseTtl: 1,
  maxTime: 3,
};

const decodeState = (state: ItfState): InboxState => ({
  status: decodeMap(state.status, (value) => decodeEnumTag<MsgStatus>(value)),
  inboxAttempts: decodeMap(state.inboxAttempts, decodeInt),
  inboxToken: decodeMap(state.inboxToken, decodeInt),
  inboxLease: decodeMap(state.inboxLease, decodeInt),
  workerToken: decodeMap(state.workerToken, decodeInt),
  outboxStatus: decodeMap(state.outboxStatus, (value) => decodeEnumTag<OutboxStatus>(value)),
  outboxAttempts: decodeMap(state.outboxAttempts, decodeInt),
  outboxToken: decodeMap(state.outboxToken, decodeInt),
  outboxLease: decodeMap(state.outboxLease, decodeInt),
  completions: decodeMap(state.completions, decodeInt),
  deliveries: decodeMap(state.deliveries, decodeInt),
  duplicateCount: decodeInt(state.duplicateCount),
  clock: decodeInt(state.clock),
  tokenCounter: decodeInt(state.tokenCounter),
});

const ACTIONS: ReadonlySet<string> = new Set<InboxAction>([
  "ingestNew",
  "ingestDuplicate",
  "tick",
  "claimInbox",
  "completeInbox",
  "failInbox",
  "claimOutbox",
  "deliverOutbox",
  "failOutbox",
]);

const isInboxAction = (value: string): value is InboxAction => ACTIONS.has(value);

const traceDirectory = join(process.cwd(), "specs", "traces");
const traceFiles = readdirSync(traceDirectory)
  .filter((file) => file.startsWith("sim_") && file.endsWith(".itf.json"))
  .sort();

describe("inbox/outbox ITF trace conformance", () => {
  it("has generated ITF traces to replay", () => {
    expect(traceFiles.length).toBeGreaterThanOrEqual(10);
  });

  for (const file of traceFiles) {
    it(`replays ${file}`, () => {
      const trace = JSON.parse(readFileSync(join(traceDirectory, file), "utf8")) as ItfTrace;
      let actual = createInboxState(config);

      const initial = trace.states[0];

      if (!initial) {
        throw new Error(`Trace ${file} has no initial state`);
      }

      expect(actual).toEqual(decodeState(initial));

      for (let index = 1; index < trace.states.length; index += 1) {
        const state = trace.states[index];

        if (!state) {
          throw new Error(`Trace ${file} has a gap at state ${index}`);
        }

        const action = state["mbt::actionTaken"];

        if (!action || !isInboxAction(action)) {
          throw new Error(`Unknown mbt::actionTaken at state ${index}: ${String(action)}`);
        }

        const picks = state["mbt::nondetPicks"] ?? {};
        const params = {
          m: decodeOption(picks.m, (value) => String(value)),
          w: decodeOption(picks.w, (value) => String(value)),
        };

        actual = applyInboxAction(actual, config, action, params);
        expect(actual).toEqual(decodeState(state));
      }
    });
  }

  it("fails closed on illegal transitions and stale workers", () => {
    const initial = createInboxState(config);

    expect(() =>
      applyInboxAction(initial, config, "completeInbox", { m: "m1", w: "w1" }),
    ).toThrow();

    const received = applyInboxAction(initial, config, "ingestNew", { m: "m1" });
    const claimed = applyInboxAction(received, config, "claimInbox", { m: "m1", w: "w1" });

    expect(() => applyInboxAction(claimed, config, "claimInbox", { m: "m1", w: "w2" })).toThrow();

    const ticked = applyInboxAction(claimed, config, "tick");
    const reclaimed = applyInboxAction(ticked, config, "claimInbox", { m: "m1", w: "w2" });

    expect(() =>
      applyInboxAction(reclaimed, config, "completeInbox", { m: "m1", w: "w1" }),
    ).toThrow();
  });

  it("refuses a later message while an earlier session message is open", () => {
    const first = applyInboxAction(createInboxState(config), config, "ingestNew", { m: "m1" });
    const second = applyInboxAction(first, config, "ingestNew", { m: "m2" });

    expect(() => applyInboxAction(second, config, "claimInbox", { m: "m2", w: "w1" })).toThrow();
  });
});
