import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyTicketAction,
  createTicketState,
  type TicketAction,
  type TicketModelConfig,
  type TicketState,
  type TicketStatus,
} from "../../src/modules/tickets/domain/ticket-state.js";
import {
  decodeEnumTag,
  decodeInt,
  decodeMap,
  decodeOption,
  type ItfState,
  type ItfTrace,
} from "../helpers/itf-decoder.js";

const config: TicketModelConfig = {
  tickets: ["t1", "t2"],
  events: ["e1", "e2"],
  kaders: ["k1", "k2"],
  actors: ["k1", "k2", "warga"],
  slaSteps: 2,
  maxTime: 4,
};

const decodeState = (state: ItfState): TicketState => ({
  status: decodeMap(state.status, (value) => decodeEnumTag<TicketStatus>(value)),
  eventTicket: decodeMap(state.eventTicket, (value) => String(value)),
  assignee: decodeMap(state.assignee, (value) => String(value)),
  ackCount: decodeMap(state.ackCount, decodeInt),
  resolveCount: decodeMap(state.resolveCount, decodeInt),
  escalated: decodeMap(state.escalated, (value) => value === true),
  clock: decodeInt(state.clock),
});

const traceDirectory = join(process.cwd(), "specs", "traces");
const traceFiles = readdirSync(traceDirectory)
  .filter((file) => file.startsWith("tickets_sim_") && file.endsWith(".itf.json"))
  .sort();
const actions: ReadonlySet<string> = new Set<TicketAction>([
  "create",
  "ack",
  "resolve",
  "escalate",
  "tick",
]);

describe("ticket ITF trace conformance", () => {
  it("has generated ticket traces to replay", () => {
    expect(traceFiles.length).toBeGreaterThanOrEqual(5);
  });

  for (const file of traceFiles) {
    it(`replays ${file}`, () => {
      const trace = JSON.parse(readFileSync(join(traceDirectory, file), "utf8")) as ItfTrace;
      let actual = createTicketState(config);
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
          throw new Error(`Unknown ticket action at state ${index}: ${String(action)}`);
        }

        const picks = state["mbt::nondetPicks"] ?? {};

        actual = applyTicketAction(actual, config, action as TicketAction, {
          t: decodeOption(picks.t, (value) => String(value)),
          e: decodeOption(picks.e, (value) => String(value)),
          k: decodeOption(picks.k, (value) => String(value)),
        });
        expect(actual).toEqual(decodeState(state));
      }
    });
  }

  it("fails closed on duplicate create, unauthorized ACK, and early SLA", () => {
    let state = createTicketState(config);

    state = applyTicketAction(state, config, "create", { t: "t1", e: "e1" });

    expect(() => applyTicketAction(state, config, "create", { t: "t2", e: "e1" })).toThrow();
    expect(() => applyTicketAction(state, config, "ack", { t: "t1", k: "warga" })).toThrow();
    expect(() => applyTicketAction(state, config, "escalate", { t: "t1" })).toThrow();
  });
});
