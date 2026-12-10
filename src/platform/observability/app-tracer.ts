import {
  context,
  defaultTextMapGetter,
  defaultTextMapSetter,
  SpanStatusCode,
  type Tracer,
} from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";

export type SpanAttributes = Record<string, string | number | boolean>;

export interface AppSpan {
  setAttribute(key: string, value: string | number | boolean): void;
  traceparent: string | null;
}

export interface AppTracer {
  withSpan<T>(
    name: string,
    attributes: SpanAttributes,
    callback: (span: AppSpan) => Promise<T>,
    parentTraceparent?: string | null,
  ): Promise<T>;
}

const propagator = new W3CTraceContextPropagator();
let contextManagerInitialized = false;

const ensureContextManager = (): void => {
  if (contextManagerInitialized) {
    return;
  }

  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  contextManagerInitialized = true;
};

export const createAppTracer = (tracer: Tracer): AppTracer => {
  ensureContextManager();

  return {
    async withSpan<T>(
      name: string,
      attributes: SpanAttributes,
      callback: (span: AppSpan) => Promise<T>,
      parentTraceparent?: string | null,
    ): Promise<T> {
      const parentContext = parentTraceparent
        ? propagator.extract(
            context.active(),
            { traceparent: parentTraceparent },
            defaultTextMapGetter,
          )
        : context.active();

      return tracer.startActiveSpan(name, { attributes }, parentContext, async (span) => {
        const carrier: Record<string, string> = {};
        propagator.inject(context.active(), carrier, defaultTextMapSetter);

        try {
          return await callback({
            setAttribute: (key, value) => span.setAttribute(key, value),
            traceparent: carrier.traceparent ?? null,
          });
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          span.recordException(error instanceof Error ? error : String(error));

          throw error;
        } finally {
          span.end();
        }
      });
    },
  };
};
