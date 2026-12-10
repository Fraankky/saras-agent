import {
  ChannelDeliveryError,
  type ChannelSender,
} from "../../../modules/conversations/contract.js";
import { retryAfterSeconds } from "../retry-after.js";

export interface TelegramSenderOptions {
  token: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export const createTelegramSender = (options: TelegramSenderOptions): ChannelSender => {
  const baseUrl = options.baseUrl ?? "https://api.telegram.org";

  return {
    async send({ to, text }): Promise<void> {
      const response = await fetch(`${baseUrl}/bot${options.token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: to, text }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });

      if (!response.ok) {
        throw new ChannelDeliveryError(
          "telegram",
          response.status,
          retryAfterSeconds(response.headers),
        );
      }

      const body: unknown = await response.json().catch(() => null);

      if (typeof body === "object" && body !== null && "ok" in body && body.ok !== true) {
        throw new ChannelDeliveryError(
          "telegram",
          response.status,
          retryAfterSeconds(response.headers),
        );
      }
    },
  };
};
