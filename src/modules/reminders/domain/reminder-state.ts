export type ReminderStatus =
  | "Absent"
  | "Scheduled"
  | "Leased"
  | "Sent"
  | "Confirmed"
  | "Cancelled"
  | "Failed";

export interface ReminderState {
  consent: boolean;
  reminderStatus: ReminderStatus;
  attempts: number;
  token: number;
  lease: number;
  workerToken: Record<string, number>;
  sentCount: number;
  confirmedCount: number;
  sentConsented: boolean;
  clock: number;
  tokenCounter: number;
}

export interface ReminderModelConfig {
  workers: string[];
  maxAttempts: number;
  leaseTtl: number;
  maxTime: number;
}

export type ReminderAction =
  | "schedule"
  | "grantConsent"
  | "revokeConsent"
  | "tick"
  | "claim"
  | "send"
  | "confirm"
  | "failSend";

export interface ReminderActionParams {
  w?: string | undefined;
}

export class IllegalReminderTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IllegalReminderTransitionError";
  }
}

export const createReminderState = (config: ReminderModelConfig): ReminderState => ({
  consent: true,
  reminderStatus: "Absent",
  attempts: 0,
  token: 0,
  lease: 0,
  workerToken: Object.fromEntries(config.workers.map((worker) => [worker, 0])),
  sentCount: 0,
  confirmedCount: 0,
  sentConsented: false,
  clock: 0,
  tokenCounter: 0,
});

const canSchedule = (state: ReminderState): boolean =>
  state.consent && state.reminderStatus === "Absent";

const canClaim = (state: ReminderState, config: ReminderModelConfig): boolean =>
  state.consent &&
  (state.reminderStatus === "Scheduled" ||
    (state.reminderStatus === "Leased" && state.clock >= state.lease)) &&
  state.attempts < config.maxAttempts;

const canSend = (state: ReminderState, worker: string): boolean =>
  state.consent &&
  state.reminderStatus === "Leased" &&
  state.workerToken[worker] === state.token &&
  state.token > 0 &&
  state.clock < state.lease &&
  state.sentCount === 0;

const canConfirm = (state: ReminderState): boolean =>
  state.consent && state.reminderStatus === "Sent" && state.confirmedCount === 0;

const requireWorker = (params: ReminderActionParams): string => {
  if (!params.w) {
    throw new IllegalReminderTransitionError("Worker is required");
  }

  return params.w;
};

export const applyReminderAction = (
  state: ReminderState,
  config: ReminderModelConfig,
  action: ReminderAction,
  params: ReminderActionParams = {},
): ReminderState => {
  if (action === "tick") {
    if (state.clock >= config.maxTime) {
      throw new IllegalReminderTransitionError("Clock is already at its bound");
    }

    return { ...state, clock: state.clock + 1 };
  }

  if (action === "schedule") {
    if (!canSchedule(state)) {
      throw new IllegalReminderTransitionError("Cannot schedule reminder");
    }

    return { ...state, reminderStatus: "Scheduled" };
  }

  if (action === "grantConsent") {
    if (state.consent) {
      throw new IllegalReminderTransitionError("Consent is already granted");
    }

    return { ...state, consent: true };
  }

  if (action === "revokeConsent") {
    if (!state.consent) {
      throw new IllegalReminderTransitionError("Consent is already revoked");
    }

    return {
      ...state,
      consent: false,
      reminderStatus:
        state.reminderStatus === "Scheduled" || state.reminderStatus === "Leased"
          ? "Cancelled"
          : state.reminderStatus,
    };
  }

  if (action === "claim") {
    const worker = requireWorker(params);

    if (!canClaim(state, config)) {
      throw new IllegalReminderTransitionError("Cannot claim reminder");
    }

    const nextToken = state.tokenCounter + 1;

    return {
      ...state,
      reminderStatus: "Leased",
      attempts: state.attempts + 1,
      token: nextToken,
      lease: state.clock + config.leaseTtl,
      workerToken: { ...state.workerToken, [worker]: nextToken },
      tokenCounter: nextToken,
    };
  }

  if (action === "send") {
    const worker = requireWorker(params);

    if (!canSend(state, worker)) {
      throw new IllegalReminderTransitionError("Cannot send reminder");
    }

    return {
      ...state,
      reminderStatus: "Sent",
      sentCount: 1,
      sentConsented: true,
    };
  }

  if (action === "confirm") {
    if (!canConfirm(state)) {
      throw new IllegalReminderTransitionError("Cannot confirm reminder");
    }

    return {
      ...state,
      reminderStatus: "Confirmed",
      confirmedCount: state.confirmedCount + 1,
    };
  }

  const worker = requireWorker(params);

  if (!canSend(state, worker)) {
    throw new IllegalReminderTransitionError("Cannot fail reminder send");
  }

  return {
    ...state,
    reminderStatus: state.attempts >= config.maxAttempts ? "Failed" : "Scheduled",
  };
};
