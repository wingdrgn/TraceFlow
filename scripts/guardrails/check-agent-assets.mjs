import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const slugPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const versionTokenPattern = /(?:^|-)(?:legacy|v\d+|version\d+)(?:-|$)/;

function filesIn(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

function literal(source, field) {
  return new RegExp(`\\b${field}:\\s*["']([^"']+)["']`).exec(source)?.[1];
}

function version(source, field) {
  return Number(new RegExp(`\\b${field}:\\s*(\\d+)`).exec(source)?.[1]);
}

function checkAsset(errors, root, path, expectedId, versionField, seen) {
  const source = readFileSync(path, "utf8");
  const actualId = literal(source, "id");
  const relativePath = relative(root, path);
  if (actualId !== expectedId) errors.push(`${relativePath}: asset ID must be ${expectedId}; found ${actualId ?? "no literal ID"}. Match the source path and use the full semantic name.`);
  const currentVersion = version(source, versionField);
  if (!Number.isSafeInteger(currentVersion) || currentVersion < 1) errors.push(`${relativePath}: ${versionField} must be a positive integer starting at 1; do not put versions in IDs or filenames.`);
  if (actualId && seen.has(actualId)) errors.push(`${relativePath}: duplicate asset ID ${actualId}; first declared in ${seen.get(actualId)}.`);
  if (actualId) seen.set(actualId, relativePath);
  return source;
}

export function checkAgentAssets(root) {
  const errors = [];
  const seen = new Map();
  const agentRoot = join(root, "src", "agent");
  for (const assetKind of ["definitions", "configurations"]) {
    const directory = join(agentRoot, assetKind);
    const paths = filesIn(directory);
    for (const path of paths) {
      if (!/\.(?:ts|md)$/.test(path)) continue;
      const parts = relative(directory, path).split(sep);
      const stem = basename(path).replace(/\.(?:ts|md)$/, "");
      const relativePath = relative(root, path);
      if (parts.length !== 1) {
        errors.push(`${relativePath}: remove historical Agent asset directories; keep only ${assetKind}/<role-name>.*.`);
        continue;
      }
      if (!slugPattern.test(stem) || !stem.includes("-") || versionTokenPattern.test(stem)) errors.push(`${relativePath}: use a full semantic kebab-case role name, such as business-analyst; no abbreviations or version tokens.`);
      if (path.endsWith(".md")) {
        if (!paths.includes(path.replace(/\.md$/, ".ts"))) errors.push(`${relativePath}: pair instructions with ${stem}.ts.`);
        continue;
      }
      const expectedId = assetKind === "definitions" ? `agent.${stem}` : `configuration.${stem}.default`;
      const source = checkAsset(errors, root, path, expectedId, assetKind === "definitions" ? "version" : "revision", seen);
      if (assetKind === "configurations" && !/\bagentRef:\s*assetRef\(/.test(source)) errors.push(`${relativePath}: derive agentRef with assetRef(Definition.id, Definition.version); do not hard-code a pinned Agent ref.`);
    }
  }
  const skillsDirectory = join(agentRoot, "skills");
  for (const path of filesIn(skillsDirectory)) {
    const relativePath = relative(root, path);
    if (path.endsWith(".md") && basename(path) !== "SKILL.md") {
      errors.push(`${relativePath}: remove historical Skill text; keep the current SKILL.md only.`);
      continue;
    }
    if (basename(path) !== "index.ts") continue;
    const parts = relative(skillsDirectory, path).split(sep);
    if (parts.length !== 2 || !slugPattern.test(parts[0]) || versionTokenPattern.test(parts[0])) {
      errors.push(`${relativePath}: place each Skill in skills/<semantic-kebab-case>/index.ts.`);
      continue;
    }
    checkAsset(errors, root, path, `skill.${parts[0]}`, "version", seen);
    const skillPath = join(skillsDirectory, parts[0], "SKILL.md");
    if (!existsSync(skillPath)) errors.push(`${relativePath}: add the matching SKILL.md.`);
    else if (!new RegExp(`^name:\\s*["']?${parts[0]}["']?\\s*$`, "m").test(readFileSync(skillPath, "utf8"))) errors.push(`${relative(root, skillPath)}: Skill frontmatter name must match directory ${parts[0]}.`);
  }
  const toolsDirectory = join(agentRoot, "tools");
  for (const path of filesIn(toolsDirectory)) {
    if (!path.endsWith(".ts")) continue;
    const parts = relative(toolsDirectory, path).split(sep);
    const stem = basename(path, ".ts");
    const relativePath = relative(root, path);
    if (parts.length !== 2 || !slugPattern.test(parts[0]) || !slugPattern.test(stem) || versionTokenPattern.test(stem)) {
      errors.push(`${relativePath}: place each Tool in tools/<domain>/<semantic-operation>.ts.`);
      continue;
    }
    checkAsset(errors, root, path, `tool.${parts[0]}.${stem}`, "version", seen);
  }
  return errors;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const errors = checkAgentAssets(process.cwd());
  if (errors.length) {
    process.stderr.write(`${errors.join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("Agent asset identities and file names passed.\n");
  }
}
