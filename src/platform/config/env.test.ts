import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "./env.js";

const databaseUrl = "postgres://sarasi:SI_SECRET_DBPASSWORD_8R7Y2DFC@localhost:5432/sarasi";

describe("loadEnv", () => {
  it("applies development defaults", () => {
    expect(loadEnv({ DATABASE_URL: databaseUrl })).toEqual({
      NODE_ENV: "development",
      PORT: 3000,
      DATABASE_URL: databaseUrl,
      DB_POOL_MAX: 10,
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
    const password = "SI_SECRET_PASSWORD_K5W8QH4M";
    const url = `mysql://user:${password}@localhost:3306/sarasi`;

    expect(() => loadEnv({ DATABASE_URL: url })).toThrow("postgres:// or postgresql://");
    expect(() => loadEnv({ DATABASE_URL: url })).not.toThrow(password);
  });

  it("rejects out-of-range ports", () => {
    expect(() => loadEnv({ DATABASE_URL: databaseUrl, PORT: "0" })).toThrow(EnvError);
    expect(() => loadEnv({ DATABASE_URL: databaseUrl, PORT: "70000" })).toThrow(EnvError);
    expect(() => loadEnv({ DATABASE_URL: databaseUrl, PORT: "not-a-port" })).toThrow(EnvError);
  });
});
