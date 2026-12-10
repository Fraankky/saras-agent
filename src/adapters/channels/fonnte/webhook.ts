import { z } from "zod";
import type { InboundMessage } from "../../../modules/conversations/contract.js";
import { WebhookError } from "../../../platform/http/webhook-error.js";

const fonntePayloadSchema = z.object({
  device: z.string().min(1).max(64).optional(),
  sender: z.string().min(1).max(64),
  message: z.string().max(4096).optional(),
  text: z.string().max(4096).optional(),
  inboxid: z.union([z.string().min(1).max(200), z.number().int()]).optional(),
  member: z.string().optional(),
});

export type ParsedFonntePayload =
  | { status: "message"; message: InboundMessage }
  | { status: "ignored" };

export interface ParseFonnteOptions {
  expectedDeviceId?: string | undefined;
}

export const parseFonntePayload = (
  payload: unknown,
  options: ParseFonnteOptions = {},
): ParsedFonntePayload => {
  const parsed = fonntePayloadSchema.safeParse(payload);

  if (!parsed.success) {
    throw new WebhookError(400, "invalid_payload");
  }

  if (options.expectedDeviceId && parsed.data.device !== options.expectedDeviceId) {
    throw new WebhookError(403, "wrong_device");
  }

  if (parsed.data.member !== undefined) {
    return { status: "ignored" };
  }

  if (parsed.data.inboxid === undefined) {
    throw new WebhookError(400, "missing_message_id");
  }

  const text = parsed.data.message || parsed.data.text;

  if (!text) {
    return { status: "ignored" };
  }

  return {
    status: "message",
    message: {
      channel: "wa",
      externalMessageId: `inbox:${String(parsed.data.inboxid)}`,
      senderExternalId: parsed.data.sender,
      text,
      receivedAt: new Date(),
    },
  };
};
