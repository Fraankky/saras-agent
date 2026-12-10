export class WebhookError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 422,
    public readonly code: string,
  ) {
    super(code);
    this.name = "WebhookError";
  }
}
