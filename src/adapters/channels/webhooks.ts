import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Context } from "hono";
import { parseFonntePayload } from "./fonnte/webhook.js";
import type { SpeechTranscriber } from "../speech/contract.js";
import { parseTelegramUpdate } from "./telegram/webhook.js";
import { verifySharedSecret } from "../../platform/security/secret.js";
import { WebhookError } from "../../platform/http/webhook-error.js";
import type { Intake, IntakeResult } from "../../modules/conversations/contract.js";

export interface WebhookRouteDependencies {
  intake: Intake;
  telegramWebhookSecret: string;
  fonnteWebhookSecret: string;
  fonnteDeviceId?: string | undefined;
  maxBodyBytes?: number;
  speech?: SpeechTranscriber | undefined;
}

const respond = (context: Context, result: IntakeResult): Response => {
  if (result.status === "rate_limited") {
    context.header("Retry-After", String(result.retryAfterSeconds));

    return context.json({ status: result.status }, 429);
  }

  return context.json({ status: result.status }, result.status === "accepted" ? 202 : 200);
};

const handleError = (context: Context, error: unknown): Response => {
  if (error instanceof WebhookError) {
    return context.json({ error: error.code }, error.statusCode);
  }

  throw error;
};

export const createWebhookRoutes = (dependencies: WebhookRouteDependencies): Hono => {
  const router = new Hono();
  const limit = bodyLimit({
    maxSize: dependencies.maxBodyBytes ?? 64 * 1024,
    onError: (context) => context.json({ error: "payload_too_large" }, 413),
  });
  const requireTelegramSecret = async (context: Context, next: () => Promise<void>) => {
    const provided = context.req.header("x-telegram-bot-api-secret-token");

    if (!verifySharedSecret(provided, dependencies.telegramWebhookSecret)) {
      return context.json({ error: "unauthorized" }, 401);
    }

    await next();
  };
  const requireFonnteSecret = async (context: Context, next: () => Promise<void>) => {
    const provided = context.req.header("x-sarasi-webhook-secret") ?? context.req.query("secret");

    if (!verifySharedSecret(provided, dependencies.fonnteWebhookSecret)) {
      return context.json({ error: "unauthorized" }, 401);
    }

    await next();
  };

  router.post("/telegram", requireTelegramSecret, limit, async (context) => {
    let payload: unknown;

    try {
      payload = await context.req.json();
    } catch {
      return context.json({ error: "invalid_json" }, 400);
    }

    try {
      const parsed = parseTelegramUpdate(payload);

      if (parsed.status === "ignored") {
        return context.json({ status: "ignored" }, 202);
      }

      if (parsed.status === "voice") {
        if (!dependencies.speech) {
          return context.json({ status: "ignored" }, 202);
        }

        if (await dependencies.intake.findDuplicate?.("telegram", parsed.externalMessageId)) {
          return context.json({ status: "duplicate" }, 200);
        }

        try {
          const transcription = await dependencies.speech.transcribe(parsed.voice);
          const emptyTranscript = transcription.text.trim().length === 0;
          const text = emptyTranscript ? "Voice tidak jelas" : transcription.text.slice(0, 4096);

          return respond(
            context,
            await dependencies.intake.accept({
              channel: "telegram",
              externalMessageId: parsed.externalMessageId,
              senderExternalId: parsed.senderExternalId,
              text,
              receivedAt: new Date(),
              inputKind: "voice",
              transcriptConfidence: emptyTranscript ? 0 : transcription.confidence,
              transcription: {
                latencyMs: transcription.latencyMs,
                costIdr: transcription.costIdr,
              },
            }),
          );
        } catch {
          return context.json({ error: "stt_failed" }, 503);
        }
      }

      return respond(context, await dependencies.intake.accept(parsed.message));
    } catch (error) {
      return handleError(context, error);
    }
  });

  router.post("/wa", requireFonnteSecret, limit, async (context) => {
    let payload: unknown;

    try {
      payload = await context.req.json();
    } catch {
      return context.json({ error: "invalid_json" }, 400);
    }

    try {
      const parsed = parseFonntePayload(payload, {
        expectedDeviceId: dependencies.fonnteDeviceId,
      });

      if (parsed.status === "ignored") {
        return context.json({ status: "ignored" }, 202);
      }

      return respond(context, await dependencies.intake.accept(parsed.message));
    } catch (error) {
      return handleError(context, error);
    }
  });

  return router;
};
