import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAgentAssets } from "./guardrails/check-agent-assets.mjs";

const projectRoot = process.cwd();
const fixtureRoot = mkdtempSync(join(tmpdir(), "traceflow-agent-assets-"));
const assets = [
  "definitions/business-analyst.ts",
  "definitions/business-analyst.md",
  "configurations/business-analyst.ts",
  "skills/requirement-traceability/index.ts",
  "skills/requirement-traceability/SKILL.md",
  "skills/requirement-change-impact/index.ts",
  "skills/requirement-change-impact/SKILL.md",
  "tools/requirements/read-traceability.ts",
  "tools/requirements/read-impact-evidence.ts",
];
function fixturePath(asset) { return join(fixtureRoot, "src/agent", asset); }
function edit(asset, before, after) {
  const path = fixturePath(asset);
  const original = readFileSync(path, "utf8");
  assert.ok(original.includes(before), `missing fixture text in ${asset}: ${before}`);
  writeFileSync(path, original.replace(before, after));
  return () => writeFileSync(path, original);
}
function expectFailure(fragment, fix) {
  const errors = checkAgentAssets(fixtureRoot);
  assert.ok(errors.some(error => error.includes(fragment) && error.includes(fix)), errors.join("\n"));
}
try {
  for (const asset of assets) {
    mkdirSync(join(fixtureRoot, "src/agent", asset, ".."), { recursive: true });
    cpSync(join(projectRoot, "src/agent", asset), fixturePath(asset));
  }
  assert.deepEqual(checkAgentAssets(fixtureRoot), []);

  let restore = edit("definitions/business-analyst.ts", 'id: "agent.business-analyst"', 'id: "agent.ba"');
  expectFailure("definitions/business-analyst.ts", "agent.business-analyst");
  restore();

  restore = edit("configurations/business-analyst.ts", 'id: "configuration.business-analyst.default"', 'id: "agent.ba.default"');
  expectFailure("configurations/business-analyst.ts", "configuration.business-analyst.default");
  restore();

  restore = edit("configurations/business-analyst.ts", "agentRef: assetRef(businessAnalystDefinition.id, businessAnalystDefinition.version)", 'agentRef: "agent.ba@2"');
  expectFailure("configurations/business-analyst.ts", "derive agentRef");
  restore();

  restore = edit("definitions/business-analyst.ts", "version: 1", "version: 0");
  expectFailure("definitions/business-analyst.ts", "positive integer");
  restore();

  restore = edit("skills/requirement-traceability/index.ts", 'id: "skill.requirement-traceability"', 'id: "skill.ba-trace"');
  expectFailure("skills/requirement-traceability/index.ts", "skill.requirement-traceability");
  restore();

  restore = edit("skills/requirement-traceability/SKILL.md", "name: requirement-traceability", "name: ba-trace");
  expectFailure("skills/requirement-traceability/SKILL.md", "frontmatter name");
  restore();

  restore = edit("tools/requirements/read-traceability.ts", 'id: "tool.requirements.read-traceability"', 'id: "tool.req.read"');
  expectFailure("tools/requirements/read-traceability.ts", "tool.requirements.read-traceability");
  restore();

  renameSync(fixturePath("definitions/business-analyst.ts"), fixturePath("definitions/ba-v2.ts"));
  expectFailure("definitions/ba-v2.ts", "semantic kebab-case role name");
  renameSync(fixturePath("definitions/ba-v2.ts"), fixturePath("definitions/business-analyst.ts"));

  mkdirSync(join(fixtureRoot, "src/agent/configurations/versions/1"), { recursive: true });
  cpSync(fixturePath("configurations/business-analyst.ts"), fixturePath("configurations/versions/1/business-analyst.ts"));
  expectFailure("configurations/versions/1/business-analyst.ts", "remove historical");
  rmSync(join(fixtureRoot, "src/agent/configurations/versions"), { recursive: true });

  cpSync(fixturePath("skills/requirement-traceability/SKILL.md"), fixturePath("skills/requirement-traceability/legacy-v1.md"));
  expectFailure("skills/requirement-traceability/legacy-v1.md", "remove historical");
  rmSync(fixturePath("skills/requirement-traceability/legacy-v1.md"));

  assert.deepEqual(checkAgentAssets(fixtureRoot), []);
  assert.deepEqual(checkAgentAssets(projectRoot), []);
  process.stdout.write("PASS: canonical Agent assets and exact old naming failures.\n");
} finally {
  rmSync(fixtureRoot, { recursive: true, force: true });
}
