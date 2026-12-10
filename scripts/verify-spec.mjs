import { spawnSync } from "node:child_process";

const run = (command, args) => {
  const result = spawnSync(command, args, { encoding: "utf8" });

  if (result.error) {
    throw new Error(`${command} failed to start: ${result.error.message}`);
  }

  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed:\n${output}`);
  }

  return output;
};

const specs = [
  { path: "specs/ingress_outbox.qnt", main: "IngressOutboxSpec" },
  { path: "specs/tickets.qnt", main: "TicketFlow" },
  { path: "specs/reminders.qnt", main: "ReminderFlow" },
];
const observationPattern = /(\w+)\s+was observed in (\d+) trace/g;

for (const spec of specs) {
  console.log(`[typecheck/test] ${spec.main}`);
  run("quint", ["typecheck", spec.path]);
  run("quint", ["test", spec.path, `--main=${spec.main}`]);
}

for (const spec of specs) {
  console.log(`[run] ${spec.main}`);
  const simulation = run("quint", [
    "run",
    `--main=${spec.main}`,
    "--max-samples=10000",
    "--max-steps=20",
    spec.path,
  ]);
  const observations = [...simulation.matchAll(observationPattern)];

  if (observations.length === 0) {
    throw new Error(`${spec.main}: quint run produced no observation evidence`);
  }

  for (const match of observations) {
    if (Number(match[2]) === 0) {
      throw new Error(`${spec.main}: observation ${match[1]} was never reached`);
    }
  }

  if (simulation.includes("[violation]")) {
    throw new Error(`${spec.main}: quint run reported a violation`);
  }

  console.log(`      ${observations.map((match) => `${match[1]}=${match[2]}`).join(", ")}`);
}

for (const spec of specs) {
  console.log(`[verify] ${spec.main}`);
  const verification = run("quint", ["verify", `--main=${spec.main}`, "--max-steps=4", spec.path]);

  if (!verification.includes("NoError")) {
    throw new Error(`${spec.main}: quint verify did not report NoError`);
  }
}

console.log("Quint verification passed for all specs");
