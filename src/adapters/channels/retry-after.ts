export const retryAfterSeconds = (headers: Headers): number => {
  const raw = headers.get("retry-after");

  if (!raw) {
    return 0;
  }

  const seconds = Number(raw);

  if (Number.isFinite(seconds)) {
    return Math.max(0, Math.ceil(seconds));
  }

  const timestamp = Date.parse(raw);

  if (Number.isNaN(timestamp)) {
    return 0;
  }

  return Math.max(0, Math.ceil((timestamp - Date.now()) / 1_000));
};
