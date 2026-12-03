import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

const skillMetadataSchema = z.object({
  name: z.string().trim().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().min(1).max(1024),
  license: z.string().optional(),
  compatibility: z.string().min(1).max(500).optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  "allowed-tools": z.string().optional(),
});

export function loadProductSkill(instructionsRef: string) {
  if (basename(instructionsRef) !== "SKILL.md") throw new Error("Product Skills must use SKILL.md.");
  const content = readFileSync(join(process.cwd(), instructionsRef), "utf8");
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(content);
  if (!frontmatter) throw new Error("Product Skill must have YAML frontmatter.");
  const metadata = skillMetadataSchema.parse(parse(frontmatter[1]));
  if (metadata.name !== basename(dirname(instructionsRef))) throw new Error("Skill name must match its directory.");
  const instructions = frontmatter[2].trim();
  if (!instructions) throw new Error("Product Skill has no instructions.");
  return { metadata, instructions, contentDigest: createHash("sha256").update(content).digest("hex") };
}
