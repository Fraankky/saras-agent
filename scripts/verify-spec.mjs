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

const spec = "specs/ingress_outbox.qnt";
const main = "IngressOutboxSpec";

console.log("[1/4] quint typecheck");
run("quint", ["typecheck", spec]);

console.log("[2/4] quint test");
run("quint", ["test", spec, `--main=${main}`]);

console.log("[3/4] quint run");
const simulation = run("quint", [
  "run",
  `--main=${main}`,
  "--max-samples=10000",
  "--max-steps=20",
  spec,
]);
const observationPattern = /(\w+)\s+was observed in (\d+) trace/g;
const observations = [...simulation.matchAll(observationPattern)];

if (observations.length === 0) {
  throw new Error("quint run produced no observation evidence");
}

for (const match of observations) {
  if (Number(match[2]) === 0) {
    throw new Error(`Observation ${match[1]} was never reached`);
  }
}

if (simulation.includes("[violation]") || /Observation .* was never reached/.test(simulation)) {
  throw new Error("quint run reported a violation");
}

console.log(
  `      observations: ${observations.map((match) => `${match[1]}=${match[2]}`).join(", ")}`,
);

console.log("[4/4] quint verify (bounded)");
const verification = run("quint", ["verify", `--main=${main}`, "--max-steps=5", spec]);

if (!verification.includes("NoError")) {
  throw new Error("quint verify did not report NoError");
}

console.log("Quint verification passed");
