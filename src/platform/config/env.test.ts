import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "./env.js";

const databaseUrl = "postgres://sarasi:sarasi_local_dev@localhost:5432/sarasi";

describe("loadEnv", () => {
  it("applies development defaults", () => {
    expect(loadEnv({ DATABASE_URL: databaseUrl })).toMatchObject({
      NODE_ENV: "development",
      PORT: 3000,
      DATABASE_URL: databaseUrl,
      DB_POOL_MAX: 10,
      RATE_LIMIT_MAX: 10,
      RATE_LIMIT_WINDOW_SECONDS: 60,
      INBOX_LEASE_SECONDS: 60,
      OUTBOX_LEASE_SECONDS: 60,
      INBOX_MAX_ATTEMPTS: 5,
      OUTBOX_MAX_ATTEMPTS: 3,
      WORKER_POLL_MS: 500,
    });
  });

  it("accepts a postgresql scheme and explicit values", () => {
    const env = loadEnv({
      NODE_ENV: "production",
      PORT: "8080",
      DATABASE_URL: "postgresql://user:pass@db.internal:5432/sarasi",
      DB_POOL_MAX: "25",
    });

    expect(env.NODE_ENV).toBe("production");
    expect(env.PORT).toBe(8080);
    expect(env.DB_POOL_MAX).toBe(25);
  });

  it("rejects a missing database URL", () => {
    expect(() => loadEnv({})).toThrow(EnvError);
    expect(() => loadEnv({})).toThrow("DATABASE_URL");
  });

  it("rejects non-postgres schemes without leaking the URL", () => {
    const password = "not-a-real-secret";
    const url = `mysql://user:${password}@localhost:3306/sarasi`;

    expect(() => loadEnv({ DATABASE_URL: url })).toThrow("postgres:// or postgresql://");
    expect(() => loadEnv({ DATABASE_URL: url })).not.toThrow(password);
  });

  it("treats empty optional values as unset", () => {
    const env = loadEnv({
      DATABASE_URL: databaseUrl,
      ANVIA_LENS_BASE_URL: "",
      ANVIA_LENS_PUBLIC_KEY: "",
      TELEGRAM_BOT_TOKEN: "",
      INTERNAL_API_SECRET: "",
    });

    expect(env.ANVIA_LENS_BASE_URL).toBeUndefined();
    expect(env.ANVIA_LENS_PUBLIC_KEY).toBeUndefined();
    expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined();
    expect(env.INTERNAL_API_SECRET).toBeUndefined();
  });

  it("rejects out-of-range ports", () => {
    expect(() => loadEnv({ DATABASE_URL: databaseUrl, PORT: "0" })).toThrow(EnvError);
    expect(() => loadEnv({ DATABASE_URL: databaseUrl, PORT: "70000" })).toThrow(EnvError);
    expect(() => loadEnv({ DATABASE_URL: databaseUrl, PORT: "not-a-port" })).toThrow(EnvError);
  });
});
