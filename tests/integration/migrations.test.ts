import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MigrationError, runMigrations } from "../../src/platform/db/migrations.js";
import { createPoolForSchema, createTestSchema, type TestSchema } from "./support/database.js";

describe("runMigrations", () => {
  let database: TestSchema;
  let directory: string;

  beforeEach(async () => {
    database = await createTestSchema();
    directory = await mkdtemp(join(tmpdir(), "sarasi-migrations-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
    await database.drop();
  });

  it("applies pending migrations once and skips them on rerun", async () => {
    await writeFile(
      join(directory, "0001_probe.sql"),
      "CREATE TABLE probe (id integer PRIMARY KEY);\n",
    );
    await writeFile(join(directory, "0002_seed.sql"), "INSERT INTO probe (id) VALUES (1);\n");

    const first = await runMigrations(database.pool, { directory });
    const second = await runMigrations(database.pool, { directory });

    expect(first).toEqual({ applied: ["0001_probe", "0002_seed"], skipped: [] });
    expect(second).toEqual({ applied: [], skipped: ["0001_probe", "0002_seed"] });
    expect((await database.pool.query("SELECT id FROM probe")).rowCount).toBe(1);
  });

  it("rejects a modified migration that was already applied", async () => {
    const file = join(directory, "0001_probe.sql");

    await writeFile(file, "CREATE TABLE probe (id integer PRIMARY KEY);\n");
    await runMigrations(database.pool, { directory });
    await writeFile(file, "CREATE TABLE probe (id integer PRIMARY KEY, extra text);\n");

    await expect(runMigrations(database.pool, { directory })).rejects.toThrow(MigrationError);
    await expect(runMigrations(database.pool, { directory })).rejects.toThrow("Checksum mismatch");
  });

  it("rejects when an applied migration disappeared from the directory", async () => {
    const file = join(directory, "0001_probe.sql");

    await writeFile(file, "CREATE TABLE probe (id integer PRIMARY KEY);\n");
    await runMigrations(database.pool, { directory });
    await rm(file);

    await expect(runMigrations(database.pool, { directory })).rejects.toThrow(
      "Applied migration 0001_probe is missing",
    );
  });

  it("rolls back a failing migration and does not record it", async () => {
    await writeFile(
      join(directory, "0001_broken.sql"),
      "CREATE TABLE probe (id integer PRIMARY KEY);\nTHIS IS NOT SQL;\n",
    );

    await expect(runMigrations(database.pool, { directory })).rejects.toThrow();
    expect(
      (await database.pool.query("SELECT to_regclass('probe') AS table_name")).rows[0],
    ).toEqual({
      table_name: null,
    });
    expect((await database.pool.query("SELECT version FROM schema_migrations")).rowCount).toBe(0);
  });

  it("serializes concurrent runners so each migration applies once", async () => {
    await writeFile(
      join(directory, "0001_probe.sql"),
      "CREATE TABLE probe (id integer PRIMARY KEY);\n",
    );
    await writeFile(join(directory, "0002_seed.sql"), "INSERT INTO probe (id) VALUES (1);\n");
    const otherPool = createPoolForSchema(database.schema);

    try {
      const results = await Promise.all([
        runMigrations(database.pool, { directory }),
        runMigrations(otherPool, { directory }),
      ]);

      expect(results.flatMap((result) => result.applied).sort()).toEqual([
        "0001_probe",
        "0002_seed",
      ]);
      expect((await database.pool.query("SELECT id FROM probe")).rowCount).toBe(1);
      expect((await database.pool.query("SELECT version FROM schema_migrations")).rowCount).toBe(2);
    } finally {
      await otherPool.end();
    }
  });

  it("rejects invalid SQL filenames instead of ignoring them", async () => {
    await writeFile(
      join(directory, "create-probe.sql"),
      "CREATE TABLE probe (id integer PRIMARY KEY);\n",
    );

    await expect(runMigrations(database.pool, { directory })).rejects.toThrow(
      "Invalid migration filename",
    );
  });
});
