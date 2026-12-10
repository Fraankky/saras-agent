import { timingSafeEqual } from "node:crypto";

export const verifySharedSecret = (provided: string | undefined, expected: string): boolean => {
  if (!provided) {
    return false;
  }

  const providedBytes = Buffer.from(provided, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");

  if (providedBytes.length !== expectedBytes.length) {
    return false;
  }

  return timingSafeEqual(providedBytes, expectedBytes);
};
