import { trace } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { Resource } from "@opentelemetry/resources";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { createAppTracer, type AppTracer } from "./app-tracer.js";

export interface TelemetryConfig {
  baseUrl?: string | undefined;
  publicKey?: string | undefined;
  secretKey?: string | undefined;
  serviceName: string;
  environment: string;
}

export interface Telemetry {
  tracer: AppTracer;
  enabled: boolean;
  shutdown: () => Promise<void>;
}

export const createTelemetry = (config: TelemetryConfig): Telemetry => {
  if (!config.baseUrl || !config.publicKey || !config.secretKey) {
    return {
      tracer: createAppTracer(trace.getTracer("sarasi")),
      enabled: false,
      shutdown: async () => undefined,
    };
  }

  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const exporter = new OTLPTraceExporter({
    url: `${baseUrl}/api/public/otel/v1/traces`,
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.publicKey}:${config.secretKey}`).toString("base64")}`,
    },
  });
  const provider = new NodeTracerProvider({
    resource: new Resource({
      "service.name": config.serviceName,
      "deployment.environment": config.environment,
    }),
  });

  provider.addSpanProcessor(new BatchSpanProcessor(exporter));

  return {
    tracer: createAppTracer(provider.getTracer(config.serviceName)),
    enabled: true,
    shutdown: () => provider.shutdown(),
  };
};
