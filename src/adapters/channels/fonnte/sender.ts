import type { ChannelSender } from "../../../modules/conversations/contract.js";
import { ChannelDeliveryError } from "../error.js";

export interface FonnteSenderOptions {
  token: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export const createFonnteSender = (options: FonnteSenderOptions): ChannelSender => {
  const baseUrl = options.baseUrl ?? "https://api.fonnte.com";

  return {
    async send({ to, text }): Promise<void> {
      const response = await fetch(`${baseUrl}/send`, {
        method: "POST",
        headers: {
          Authorization: options.token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ target: to, message: text }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });

      if (!response.ok) {
        throw new ChannelDeliveryError("fonnte", response.status);
      }

      const body: unknown = await response.json().catch(() => null);

      if (typeof body === "object" && body !== null && "status" in body && body.status === false) {
        throw new ChannelDeliveryError("fonnte", response.status);
      }
    },
  };
};
