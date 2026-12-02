import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";

function respond(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 180_000,
  });
  return {
    success: result.status === 0,
    output: [result.stdout, result.stderr, result.error?.message]
      .filter(Boolean)
      .join("\n")
      .trim(),
  };
}

async function readInput() {
  let body = "";
  for await (const chunk of process.stdin) body += chunk;
  return JSON.parse(body);
}

let input;
try {
  input = await readInput();
} catch {
  respond({ systemMessage: "TraceFlow Stop check could not read its input." });
  process.exit(0);
}

const rootLookup = run("git", ["rev-parse", "--show-toplevel"], input.cwd ?? process.cwd());
if (!rootLookup.success) {
  respond({ systemMessage: "TraceFlow Stop check could not locate the Git repository." });
  process.exit(0);
}

const root = rootLookup.output;
const changes = run("git", ["status", "--porcelain", "--", "src"], root);
if (!changes.success || changes.output.length === 0) {
  respond({});
  process.exit(0);
}

if (input.stop_hook_active) {
  respond({ systemMessage: "TraceFlow checks already requested one continuation in this turn. Report any remaining failures." });
  process.exit(0);
}

const { scripts } = JSON.parse(readFileSync(`${root}/package.json`, "utf8"));
const commands = scripts?.lint ? ["lint", "typecheck"] : ["typecheck"];
const failures = [];
for (const command of commands) {
  const result = run("pnpm", [command], root);
  if (!result.success) failures.push(`pnpm ${command}\n${result.output.slice(-4_000)}`);
}

if (failures.length > 0) {
  respond({
    decision: "block",
    reason: `TraceFlow checks failed. Fix the failures and run the commands again:\n\n${failures.join("\n\n")}`,
  });
} else {
  respond(scripts?.lint ? {} : { systemMessage: "Type checking passed; ESLint is not configured yet." });
}
