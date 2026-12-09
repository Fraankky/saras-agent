export type MsgStatus = "Absent" | "Received" | "Processing" | "Done" | "Failed";
export type OutboxStatus = "NoOutbox" | "Ready" | "Sending" | "Sent" | "Dead";

export interface InboxState {
  status: Record<string, MsgStatus>;
  inboxAttempts: Record<string, number>;
  inboxToken: Record<string, number>;
  inboxLease: Record<string, number>;
  workerToken: Record<string, number>;
  outboxStatus: Record<string, OutboxStatus>;
  outboxAttempts: Record<string, number>;
  outboxToken: Record<string, number>;
  outboxLease: Record<string, number>;
  completions: Record<string, number>;
  deliveries: Record<string, number>;
  duplicateCount: number;
  clock: number;
  tokenCounter: number;
}

export interface InboxModelConfig {
  messages: string[];
  workers: string[];
  sessionOf: Record<string, string>;
  sequence: Record<string, number>;
  maxAttempts: number;
  leaseTtl: number;
  maxTime: number;
}

export type InboxAction =
  | "ingestNew"
  | "ingestDuplicate"
  | "tick"
  | "claimInbox"
  | "completeInbox"
  | "failInbox"
  | "claimOutbox"
  | "deliverOutbox"
  | "failOutbox";

export interface ActionParams {
  m?: string | undefined;
  w?: string | undefined;
}

export class IllegalTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IllegalTransitionError";
  }
}

const mapBy = <T>(keys: string[], value: T): Record<string, T> =>
  Object.fromEntries(keys.map((key) => [key, value]));

export const createInboxState = (config: InboxModelConfig): InboxState => ({
  status: mapBy(config.messages, "Absent"),
  inboxAttempts: mapBy(config.messages, 0),
  inboxToken: mapBy(config.messages, 0),
  inboxLease: mapBy(config.messages, 0),
  workerToken: mapBy(config.workers, 0),
  outboxStatus: mapBy(config.messages, "NoOutbox"),
  outboxAttempts: mapBy(config.messages, 0),
  outboxToken: mapBy(config.messages, 0),
  outboxLease: mapBy(config.messages, 0),
  completions: mapBy(config.messages, 0),
  deliveries: mapBy(config.messages, 0),
  duplicateCount: 0,
  clock: 0,
  tokenCounter: 0,
});

const earlierSameSession = (config: InboxModelConfig, n: string, m: string): boolean =>
  config.sessionOf[n] === config.sessionOf[m] &&
  (config.sequence[n] ?? 0) < (config.sequence[m] ?? 0);

const noEarlierAbsent = (state: InboxState, config: InboxModelConfig, m: string): boolean =>
  config.messages.every((n) => !(earlierSameSession(config, n, m) && state.status[n] === "Absent"));

const noEarlierUnfinished = (state: InboxState, config: InboxModelConfig, m: string): boolean =>
  config.messages.every(
    (n) =>
      !(
        earlierSameSession(config, n, m) &&
        (state.status[n] === "Received" || state.status[n] === "Processing")
      ),
  );

const noEarlierUnsentOutbox = (state: InboxState, config: InboxModelConfig, m: string): boolean =>
  config.messages.every(
    (n) =>
      !(
        earlierSameSession(config, n, m) &&
        (state.outboxStatus[n] === "Ready" || state.outboxStatus[n] === "Sending")
      ),
  );

const canClaimInbox = (state: InboxState, config: InboxModelConfig, m: string): boolean =>
  (state.status[m] === "Received" ||
    (state.status[m] === "Processing" && state.clock >= (state.inboxLease[m] ?? 0))) &&
  (state.inboxAttempts[m] ?? 0) < config.maxAttempts &&
  noEarlierUnfinished(state, config, m);

const hasInboxLease = (state: InboxState, m: string, w: string): boolean =>
  state.status[m] === "Processing" &&
  state.workerToken[w] === state.inboxToken[m] &&
  (state.inboxToken[m] ?? 0) > 0 &&
  state.clock < (state.inboxLease[m] ?? 0);

const canClaimOutbox = (state: InboxState, config: InboxModelConfig, m: string): boolean =>
  state.status[m] === "Done" &&
  (state.outboxStatus[m] === "Ready" ||
    (state.outboxStatus[m] === "Sending" && state.clock >= (state.outboxLease[m] ?? 0))) &&
  (state.outboxAttempts[m] ?? 0) < config.maxAttempts &&
  noEarlierUnsentOutbox(state, config, m);

const hasOutboxLease = (state: InboxState, m: string, w: string): boolean =>
  state.outboxStatus[m] === "Sending" &&
  state.workerToken[w] === state.outboxToken[m] &&
  (state.outboxToken[m] ?? 0) > 0 &&
  state.clock < (state.outboxLease[m] ?? 0);

const requireMessage = (params: ActionParams): string => {
  if (!params.m) {
    throw new IllegalTransitionError("Message id is required");
  }

  return params.m;
};

const requireWorker = (params: ActionParams): string => {
  if (!params.w) {
    throw new IllegalTransitionError("Worker id is required");
  }

  return params.w;
};

const update = (state: InboxState, changes: Partial<InboxState>): InboxState => ({
  ...state,
  ...changes,
});

export const applyInboxAction = (
  state: InboxState,
  config: InboxModelConfig,
  action: InboxAction,
  params: ActionParams = {},
): InboxState => {
  if (action === "tick") {
    if (state.clock >= config.maxTime) {
      throw new IllegalTransitionError("Clock is already at its bound");
    }

    return update(state, { clock: state.clock + 1 });
  }

  if (action === "ingestNew") {
    const m = requireMessage(params);

    if (state.status[m] !== "Absent" || !noEarlierAbsent(state, config, m)) {
      throw new IllegalTransitionError(`Cannot ingest ${m} in this state`);
    }

    return update(state, {
      status: { ...state.status, [m]: "Received" },
      outboxStatus: { ...state.outboxStatus, [m]: "NoOutbox" },
    });
  }

  if (action === "ingestDuplicate") {
    const m = requireMessage(params);

    if (state.status[m] === "Absent") {
      throw new IllegalTransitionError(`Cannot duplicate an absent message ${m}`);
    }

    return update(state, { duplicateCount: state.duplicateCount + 1 });
  }

  if (action === "claimInbox") {
    const m = requireMessage(params);
    const w = requireWorker(params);

    if (!canClaimInbox(state, config, m)) {
      throw new IllegalTransitionError(`Cannot claim inbox ${m}`);
    }

    const nextToken = state.tokenCounter + 1;

    return update(state, {
      status: { ...state.status, [m]: "Processing" },
      inboxAttempts: { ...state.inboxAttempts, [m]: (state.inboxAttempts[m] ?? 0) + 1 },
      inboxToken: { ...state.inboxToken, [m]: nextToken },
      inboxLease: { ...state.inboxLease, [m]: state.clock + config.leaseTtl },
      workerToken: { ...state.workerToken, [w]: nextToken },
      tokenCounter: nextToken,
    });
  }

  if (action === "completeInbox") {
    const m = requireMessage(params);
    const w = requireWorker(params);

    if (!hasInboxLease(state, m, w) || state.outboxStatus[m] !== "NoOutbox") {
      throw new IllegalTransitionError(`Cannot complete inbox ${m}`);
    }

    return update(state, {
      status: { ...state.status, [m]: "Done" },
      outboxStatus: { ...state.outboxStatus, [m]: "Ready" },
      completions: { ...state.completions, [m]: (state.completions[m] ?? 0) + 1 },
    });
  }

  if (action === "failInbox") {
    const m = requireMessage(params);
    const w = requireWorker(params);

    if (!hasInboxLease(state, m, w) || state.outboxStatus[m] !== "NoOutbox") {
      throw new IllegalTransitionError(`Cannot fail inbox ${m}`);
    }

    const exhausted = (state.inboxAttempts[m] ?? 0) >= config.maxAttempts;

    return update(state, {
      status: { ...state.status, [m]: exhausted ? "Failed" : "Received" },
      inboxLease: { ...state.inboxLease, [m]: 0 },
    });
  }

  if (action === "claimOutbox") {
    const m = requireMessage(params);
    const w = requireWorker(params);

    if (!canClaimOutbox(state, config, m)) {
      throw new IllegalTransitionError(`Cannot claim outbox ${m}`);
    }

    const nextToken = state.tokenCounter + 1;

    return update(state, {
      outboxStatus: { ...state.outboxStatus, [m]: "Sending" },
      outboxAttempts: { ...state.outboxAttempts, [m]: (state.outboxAttempts[m] ?? 0) + 1 },
      outboxToken: { ...state.outboxToken, [m]: nextToken },
      outboxLease: { ...state.outboxLease, [m]: state.clock + config.leaseTtl },
      workerToken: { ...state.workerToken, [w]: nextToken },
      tokenCounter: nextToken,
    });
  }

  if (action === "deliverOutbox") {
    const m = requireMessage(params);
    const w = requireWorker(params);

    if (!hasOutboxLease(state, m, w) || state.deliveries[m] !== 0) {
      throw new IllegalTransitionError(`Cannot deliver outbox ${m}`);
    }

    return update(state, {
      outboxStatus: { ...state.outboxStatus, [m]: "Sent" },
      deliveries: { ...state.deliveries, [m]: (state.deliveries[m] ?? 0) + 1 },
    });
  }

  const m = requireMessage(params);
  const w = requireWorker(params);

  if (!hasOutboxLease(state, m, w) || state.deliveries[m] !== 0) {
    throw new IllegalTransitionError(`Cannot fail outbox ${m}`);
  }

  const exhausted = (state.outboxAttempts[m] ?? 0) >= config.maxAttempts;

  return update(state, {
    outboxStatus: { ...state.outboxStatus, [m]: exhausted ? "Dead" : "Ready" },
    outboxLease: { ...state.outboxLease, [m]: 0 },
  });
};
