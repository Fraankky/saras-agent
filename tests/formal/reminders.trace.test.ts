import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyReminderAction,
  createReminderState,
  type ReminderAction,
  type ReminderModelConfig,
  type ReminderState,
  type ReminderStatus,
} from "../../src/modules/reminders/domain/reminder-state.js";
import {
  decodeEnumTag,
  decodeInt,
  decodeMap,
  decodeOption,
  type ItfState,
  type ItfTrace,
} from "../helpers/itf-decoder.js";

const config: ReminderModelConfig = {
  workers: ["w1", "w2"],
  maxAttempts: 2,
  leaseTtl: 1,
  maxTime: 4,
};

const decodeState = (state: ItfState): ReminderState => ({
  consent: state.consent === true,
  reminderStatus: decodeEnumTag<ReminderStatus>(state.reminderStatus),
  attempts: decodeInt(state.attempts),
  token: decodeInt(state.token),
  lease: decodeInt(state.lease),
  workerToken: decodeMap(state.workerToken, decodeInt),
  sentCount: decodeInt(state.sentCount),
  confirmedCount: decodeInt(state.confirmedCount),
  sentConsented: state.sentConsented === true,
  clock: decodeInt(state.clock),
  tokenCounter: decodeInt(state.tokenCounter),
});

const traceDirectory = join(process.cwd(), "specs", "traces");
const traceFiles = readdirSync(traceDirectory)
  .filter((file) => file.startsWith("reminders_sim_") && file.endsWith(".itf.json"))
  .sort();
const actions: ReadonlySet<string> = new Set<ReminderAction>([
  "schedule",
  "grantConsent",
  "revokeConsent",
  "tick",
  "claim",
  "send",
  "confirm",
  "failSend",
]);

describe("reminder ITF trace conformance", () => {
  it("has generated reminder traces to replay", () => {
    expect(traceFiles.length).toBeGreaterThanOrEqual(5);
  });

  for (const file of traceFiles) {
    it(`replays ${file}`, () => {
      const trace = JSON.parse(readFileSync(join(traceDirectory, file), "utf8")) as ItfTrace;
      let actual = createReminderState(config);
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

        if (!action || !actions.has(action)) {
          throw new Error(`Unknown reminder action at state ${index}: ${String(action)}`);
        }

        const picks = state["mbt::nondetPicks"] ?? {};

        actual = applyReminderAction(actual, config, action as ReminderAction, {
          w: decodeOption(picks.w, (value) => String(value)),
        });
        expect(actual).toEqual(decodeState(state));
      }
    });
  }

  it("fails closed without consent, on early claim, and on stale worker send", () => {
    let state = createReminderState(config);

    expect(() => applyReminderAction(state, config, "send", { w: "w1" })).toThrow();

    state = applyReminderAction(state, config, "schedule");
    state = applyReminderAction(state, config, "claim", { w: "w1" });

    expect(() => applyReminderAction(state, config, "confirm")).toThrow();

    state = applyReminderAction(state, config, "tick");
    state = applyReminderAction(state, config, "claim", { w: "w2" });

    expect(() => applyReminderAction(state, config, "send", { w: "w1" })).toThrow();
    expect(() => applyReminderAction(state, config, "send", { w: "w2" })).not.toThrow();
  });
});
