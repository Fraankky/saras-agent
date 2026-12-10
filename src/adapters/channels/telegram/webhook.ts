import { z } from "zod";
import type { InboundMessage } from "../../../modules/conversations/contract.js";
import { WebhookError } from "../../../platform/http/webhook-error.js";

const telegramUpdateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      message_id: z.number().int(),
      text: z.string().min(1).max(4096).optional(),
      chat: z.object({
        id: z.union([z.number(), z.string()]),
        type: z.string().optional(),
      }),
      voice: z
        .object({
          file_id: z.string().min(1),
          duration: z.number().int().positive().max(120).optional(),
          mime_type: z.string().max(100).optional(),
        })
        .optional(),
    })
    .optional(),
});

export type ParsedTelegramUpdate =
  | { status: "message"; message: InboundMessage }
  | {
      status: "voice";
      voice: {
        fileId: string;
        durationSeconds?: number | undefined;
        mimeType?: string | undefined;
      };
      externalMessageId: string;
      senderExternalId: string;
    }
  | { status: "ignored" };

export const parseTelegramUpdate = (payload: unknown): ParsedTelegramUpdate => {
  const parsed = telegramUpdateSchema.safeParse(payload);

  if (!parsed.success) {
    throw new WebhookError(400, "invalid_payload");
  }

  const message = parsed.data.message;

  if (!message) {
    return { status: "ignored" };
  }

  if (message.chat.type !== undefined && message.chat.type !== "private") {
    return { status: "ignored" };
  }

  if (!message.text && message.voice) {
    return {
      status: "voice",
      voice: {
        fileId: message.voice.file_id,
        durationSeconds: message.voice.duration,
        mimeType: message.voice.mime_type,
      },
      externalMessageId: `update:${parsed.data.update_id}`,
      senderExternalId: String(message.chat.id),
    };
  }

  if (!message.text) {
    return { status: "ignored" };
  }

  return {
    status: "message",
    message: {
      channel: "telegram",
      externalMessageId: `update:${parsed.data.update_id}`,
      senderExternalId: String(message.chat.id),
      text: message.text,
      receivedAt: new Date(),
    },
  };
};
