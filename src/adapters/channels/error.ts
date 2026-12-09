export class ChannelDeliveryError extends Error {
  constructor(
    public readonly channel: string,
    public readonly httpStatus: number | undefined,
  ) {
    super("channel_delivery_failed");
    this.name = "ChannelDeliveryError";
  }
}
