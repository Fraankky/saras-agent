import { z } from "zod";

const isPostgresUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);

    return parsed.protocol === "postgres:" || parsed.protocol === "postgresql:";
  } catch {
    return false;
  }
};

const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine(isPostgresUrl, "DATABASE_URL must use the postgres:// or postgresql:// scheme"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  TELEGRAM_WEBHOOK_SECRET: optional(z.string().min(16)),
  FONNTE_WEBHOOK_SECRET: optional(z.string().min(16)),
  FONNTE_DEVICE_ID: optional(z.string().min(1).max(64)),
  INTERNAL_API_SECRET: optional(z.string().min(16)),
  TELEGRAM_BOT_TOKEN: optional(z.string().min(1)),
  FONNTE_TOKEN: optional(z.string().min(1)),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(10),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  INBOX_LEASE_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  OUTBOX_LEASE_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  INBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(5),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(3).default(3),
  WORKER_POLL_MS: z.coerce.number().int().min(10).max(60_000).default(500),
  RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  ANVIA_LENS_BASE_URL: optional(z.string().url()),
  ANVIA_LENS_PUBLIC_KEY: optional(z.string().min(1)),
  ANVIA_LENS_SECRET_KEY: optional(z.string().min(1)),
  ANVIA_LENS_SERVICE_NAME: optional(z.string().min(1)),
  ANVIA_LENS_ENVIRONMENT: optional(z.string().min(1)),
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvError";
  }
}

export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env => {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");

    throw new EnvError(`Invalid environment: ${details}`);
  }

  return parsed.data;
};

export const requireEnvValue = (value: string | undefined, name: string): string => {
  if (!value) {
    throw new EnvError(`Missing ${name}`);
  }

  return value;
};
