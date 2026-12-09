import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabasePool } from "./pool.js";

const pools: Pool[] = [];

afterEach(async () => {
  vi.restoreAllMocks();

  await Promise.all(pools.map((pool) => pool.end()));
  pools.length = 0;
});

describe("createDatabasePool", () => {
  it("handles an idle client error without crashing the process", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pool = createDatabasePool({
      connectionString: "postgres://sarasi@127.0.0.1:1/sarasi",
      max: 1,
    });

    pools.push(pool);

    expect(() => pool.emit("error", new Error("connection reset"))).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith('{"event":"db.pool_error","name":"Error"}');
  });
});
