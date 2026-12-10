export type TicketStatus = "Absent" | "New" | "Acked" | "Resolved";

export interface TicketState {
  status: Record<string, TicketStatus>;
  eventTicket: Record<string, string>;
  assignee: Record<string, string>;
  ackCount: Record<string, number>;
  resolveCount: Record<string, number>;
  escalated: Record<string, boolean>;
  clock: number;
}

export interface TicketModelConfig {
  tickets: string[];
  events: string[];
  kaders: string[];
  actors: string[];
  slaSteps: number;
  maxTime: number;
}

export type TicketAction = "create" | "ack" | "resolve" | "escalate" | "tick";

export interface TicketActionParams {
  t?: string | undefined;
  e?: string | undefined;
  k?: string | undefined;
}

export class IllegalTicketTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IllegalTicketTransitionError";
  }
}

const mapBy = <T>(keys: string[], value: T): Record<string, T> =>
  Object.fromEntries(keys.map((key) => [key, value]));

export const createTicketState = (config: TicketModelConfig): TicketState => ({
  status: mapBy(config.tickets, "Absent"),
  eventTicket: mapBy(config.events, ""),
  assignee: mapBy(config.tickets, ""),
  ackCount: mapBy(config.tickets, 0),
  resolveCount: mapBy(config.tickets, 0),
  escalated: mapBy(config.tickets, false),
  clock: 0,
});

const ticketHasEvent = (state: TicketState, config: TicketModelConfig, ticket: string): boolean =>
  config.events.some((event) => state.eventTicket[event] === ticket);

const canCreate = (
  state: TicketState,
  config: TicketModelConfig,
  ticket: string,
  event: string,
): boolean =>
  state.status[ticket] === "Absent" &&
  state.eventTicket[event] === "" &&
  !ticketHasEvent(state, config, ticket);

const canAck = (state: TicketState, config: TicketModelConfig, ticket: string, actor: string) =>
  state.status[ticket] === "New" && config.kaders.includes(actor);

const canResolve = (state: TicketState, config: TicketModelConfig, ticket: string, actor: string) =>
  state.status[ticket] === "Acked" && state.assignee[ticket] === actor;

const canEscalate = (state: TicketState, config: TicketModelConfig, ticket: string): boolean =>
  state.status[ticket] === "New" &&
  state.clock >= config.slaSteps &&
  state.escalated[ticket] !== true;

const requireParam = (value: string | undefined, name: string): string => {
  if (!value) {
    throw new IllegalTicketTransitionError(`${name} is required`);
  }

  return value;
};

export const applyTicketAction = (
  state: TicketState,
  config: TicketModelConfig,
  action: TicketAction,
  params: TicketActionParams = {},
): TicketState => {
  if (action === "tick") {
    if (state.clock >= config.maxTime) {
      throw new IllegalTicketTransitionError("Clock is already at its bound");
    }

    return { ...state, clock: state.clock + 1 };
  }

  if (action === "create") {
    const ticket = requireParam(params.t, "ticket");
    const event = requireParam(params.e, "event");

    if (!canCreate(state, config, ticket, event)) {
      throw new IllegalTicketTransitionError(`Cannot create ticket ${ticket}`);
    }

    return {
      ...state,
      status: { ...state.status, [ticket]: "New" },
      eventTicket: { ...state.eventTicket, [event]: ticket },
    };
  }

  if (action === "ack") {
    const ticket = requireParam(params.t, "ticket");
    const actor = requireParam(params.k, "actor");

    if (!canAck(state, config, ticket, actor)) {
      throw new IllegalTicketTransitionError(`Cannot ACK ticket ${ticket}`);
    }

    return {
      ...state,
      status: { ...state.status, [ticket]: "Acked" },
      assignee: { ...state.assignee, [ticket]: actor },
      ackCount: { ...state.ackCount, [ticket]: (state.ackCount[ticket] ?? 0) + 1 },
    };
  }

  if (action === "resolve") {
    const ticket = requireParam(params.t, "ticket");
    const actor = requireParam(params.k, "actor");

    if (!canResolve(state, config, ticket, actor)) {
      throw new IllegalTicketTransitionError(`Cannot resolve ticket ${ticket}`);
    }

    return {
      ...state,
      status: { ...state.status, [ticket]: "Resolved" },
      resolveCount: {
        ...state.resolveCount,
        [ticket]: (state.resolveCount[ticket] ?? 0) + 1,
      },
    };
  }

  const ticket = requireParam(params.t, "ticket");

  if (!canEscalate(state, config, ticket)) {
    throw new IllegalTicketTransitionError(`Cannot escalate ticket ${ticket}`);
  }

  return {
    ...state,
    escalated: { ...state.escalated, [ticket]: true },
  };
};
