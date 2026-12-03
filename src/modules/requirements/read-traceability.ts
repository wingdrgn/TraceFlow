import { get } from "@/lib/db/client";
import { getRequirementDetail } from "@/lib/queries/requirements";
import { readRequirementImpactEvidence } from "@/modules/requirements/impact-analysis";
import type { Requirement } from "@/lib/types";

export interface RequirementTraceability {
  requirement: { key: string; title: string; status: string; description: string; url: string };
  tasks: Array<{ key: string; title: string; status: string; url: string }>;
  codeModules: Array<{ key: string; name: string; url: string }>;
  testCases: Array<{ key: string; title: string; status: string; lastResult: string; url: string }>;
  materials: Array<{ type: "document" | "source"; title: string; summary: string; content: string; url: string }>;
  counts: { tasks: number; codeModules: number; testCases: number };
  gaps: string[];
}

export function readRequirementTraceability(key: string): RequirementTraceability | null {
  const row = get<Pick<Requirement, "id">>("SELECT id FROM requirements WHERE upper(key)=upper(?)", key.trim());
  if (!row) return null;
  const detail = getRequirementDetail(row.id);
  if (!detail) return null;
  const { requirement } = detail;
  const tasks = detail.tasks.slice(0, 30).map(item => ({
    key: item.key, title: item.title.slice(0, 180), status: item.status, url: `/tasks/${item.id}`,
  }));
  const codeModules = detail.codeModules.slice(0, 30).map(item => ({
    key: item.key, name: item.name.slice(0, 180), url: `/code/${item.id}`,
  }));
  const testCases = detail.testCases.slice(0, 30).map(item => ({
    key: item.key, title: item.title.slice(0, 180), status: item.status, lastResult: item.last_result, url: `/tests/${item.id}`,
  }));
  const materials = readRequirementImpactEvidence({ requirementKey: key, proposal: "" })?.evidence
    .filter(item => item.kind === "document" || item.kind === "source")
    .map(item => ({ type: item.kind as "document" | "source", title: item.title, summary: item.summary, content: item.content, url: item.url })) ?? [];
  const gaps: string[] = [];
  if (!detail.tasks.length) gaps.push("no_linked_tasks");
  if (!detail.codeModules.length) gaps.push("no_linked_code_modules");
  if (!detail.testCases.length) gaps.push("no_linked_test_cases");
  if (detail.tasks.some(item => item.status === "blocked")) gaps.push("blocked_task");
  if (detail.testCases.some(item => item.last_result === "fail" || item.last_result === "blocked")) gaps.push("failed_or_blocked_test");
  return {
    requirement: { key: requirement.key, title: requirement.title.slice(0, 180), status: requirement.status, description: requirement.description_md.slice(0, 1200), url: `/requirements/${requirement.id}` },
    tasks, codeModules, testCases, materials,
    counts: { tasks: detail.tasks.length, codeModules: detail.codeModules.length, testCases: detail.testCases.length },
    gaps,
  };
}
