import { createHash } from "node:crypto";
import { all, get } from "@/lib/db/client";
import { extractTerms } from "@/lib/retrieval";
import { getRequirementDetail } from "@/lib/queries/requirements";
import type { ChangeRequest, Requirement } from "@/lib/types";

export type ImpactEvidenceKind = "requirement" | "task" | "code" | "test" | "document" | "neighbor" | "source" | "repository";

export interface ImpactEvidence {
  id: string;
  kind: ImpactEvidenceKind;
  recordId: number;
  title: string;
  url: string;
  summary: string;
  content: string;
  revision: string;
  relation: "baseline" | "direct" | "shared_module" | "shared_test" | "text_match";
  path: string[];
}

export interface ImpactEvidenceBundle {
  requirement: { id: number; key: string; title: string; description: string; version: number; updatedAt: string; url: string };
  change: { id: number; key: string; title: string; url: string } | null;
  proposal: string;
  evidence: ImpactEvidence[];
  gaps: string[];
  truncated: boolean;
  digest: string;
}

type SourceRow = { id: number; source_id: number; source_version_id: number; processing_run_id: number; source_file_id: number; name: string; relative_path: string; start_line: number; content_text: string; content_sha256: string };

export function isConcreteImpactProposal(text: string): boolean {
  return /(?:从|由|将).{1,100}(?:改为|变为|调整为|改成)|改为|变为|调整为|改成|新增|删除|增加|移除|延长[至到]|缩短[至到]|\bfrom\b.{1,100}\bto\b|\b(?:add|remove|replace)\b/i.test(text);
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function relevantSourceRows(query: string): SourceRow[] {
  const normalized = query.replace(/\b(?:REQ|CR)-\d+\b|需求变更|影响范围|影响哪些|影响什么|请分析|会影响|哪些功能/gi, "");
  const generic = new Set(["新增", "删除", "修改", "变更", "影响", "需求", "要求", "功能", "模块", "哪些", "分析"]);
  const terms = extractTerms(normalized).filter(item => !generic.has(item.text)).slice(0, 12);
  if (!terms.length) return [];
  const patterns = terms.map(item => `%${item.text.replace(/[\\%_]/g, "\\$&")}%`);
  const where = patterns.map(() => "c.content_text LIKE ? ESCAPE '\\'").join(" OR ");
  const facts = all<SourceRow>(`SELECT k.id,s.id AS source_id,k.source_version_id,r.processing_run_id,k.source_file_id,s.name,f.relative_path,k.line_number AS start_line,
      (k.fact || '\n' || k.quote) AS content_text,'' AS content_sha256
    FROM knowledge_facts k JOIN agent_runs r ON r.id=k.run_id JOIN source_versions v ON v.id=k.source_version_id
    JOIN sources s ON s.id=v.source_id JOIN source_files f ON f.id=k.source_file_id
    WHERE k.status='published' AND r.status='completed' AND r.review_state='published' AND v.status='ready'
      AND s.current_version_id=v.id AND v.current_processing_run_id=r.processing_run_id
      AND (${patterns.map(() => "(k.fact LIKE ? ESCAPE '\\' OR k.quote LIKE ? ESCAPE '\\')").join(" OR ")})
    ORDER BY k.id LIMIT 30`, ...patterns.flatMap(item => [item, item]));
  const chunks = all<SourceRow>(`SELECT c.id,s.id AS source_id,c.source_version_id,c.processing_run_id,c.source_file_id,s.name,f.relative_path,c.start_line,c.content_text,c.content_sha256
    FROM source_chunks c JOIN source_versions v ON v.id=c.source_version_id
    JOIN sources s ON s.id=v.source_id JOIN source_files f ON f.id=c.source_file_id
    WHERE v.status='ready' AND s.current_version_id=v.id AND v.current_processing_run_id=c.processing_run_id
      AND (${where}) ORDER BY c.id LIMIT 60`, ...patterns);
  return [...facts, ...chunks].map((row, index) => {
    const content = row.content_text.toLowerCase();
    const matches = terms.filter(term => content.includes(term.text));
    return { row, score: matches.reduce((sum, term) => sum + term.weight, index < facts.length ? 1 : 0),
      strong: matches.some(term => term.weight >= 2), gramCount: matches.filter(term => term.weight < 2).length };
  }).filter(item => item.strong || item.gramCount >= 2)
    .sort((a, b) => b.score - a.score || a.row.id - b.row.id).slice(0, 6).map(item => item.row);
}

export function readRequirementImpactEvidence(input: { requirementKey: string; changeKey?: string; proposal: string }): ImpactEvidenceBundle | null {
  const requirementRow = get<Pick<Requirement, "id">>("SELECT id FROM requirements WHERE upper(key)=upper(?)", input.requirementKey.trim());
  if (!requirementRow) return null;
  const detail = getRequirementDetail(requirementRow.id);
  if (!detail) return null;
  const requirement = detail.requirement;
  const change = input.changeKey ? get<ChangeRequest>("SELECT * FROM change_requests WHERE upper(key)=upper(?) AND requirement_id=?", input.changeKey, requirement.id) : undefined;
  if (input.changeKey && !change) throw new Error("Change request does not match the selected requirement.");
  const changeDescription = change ? `${change.title}\n${change.description_md}`.trim() : "";
  const proposal = input.proposal.trim() || (isConcreteImpactProposal(changeDescription) ? changeDescription : "");
  const evidence: ImpactEvidence[] = [];
  const push = (item: Omit<ImpactEvidence, "id">) => {
    evidence.push({ ...item, id: `E${evidence.length + 1}` });
  };
  push({ kind: "requirement", recordId: requirement.id, title: `${requirement.key} · ${requirement.title}`, url: `/requirements/${requirement.id}`,
    summary: requirement.description_md.slice(0, 220), content: requirement.description_md.slice(0, 1600), revision: `${requirement.version}:${requirement.updated_at}`,
    relation: "baseline", path: [requirement.key] });
  for (const item of detail.tasks.slice(0, 12)) push({ kind: "task", recordId: item.id, title: `${item.key} · ${item.title}`, url: `/tasks/${item.id}`,
    summary: item.status, content: `${item.title}\n${item.description_md}`.slice(0, 700), revision: item.updated_at,
    relation: "direct", path: [requirement.key, item.key] });
  for (const item of detail.codeModules.slice(0, 12)) push({ kind: "code", recordId: item.id, title: `${item.key} · ${item.name}`, url: `/code/${item.id}`,
    summary: `${item.layer} · ${item.risk}`, content: `${item.name}\n${item.description_md}\n${item.note}`.slice(0, 700), revision: item.updated_at,
    relation: "direct", path: [requirement.key, item.key] });
  for (const item of detail.testCases.slice(0, 12)) push({ kind: "test", recordId: item.id, title: `${item.key} · ${item.title}`, url: `/tests/${item.id}`,
    summary: `${item.status} · ${item.last_result}`, content: `${item.title}\n${item.steps_md}\n${item.expected_md}`.slice(0, 700), revision: item.updated_at,
    relation: "direct", path: [requirement.key, item.key] });
  for (const item of detail.documents.slice(0, 8)) push({ kind: "document", recordId: item.id, title: item.title, url: `/docs/${item.slug}`,
    summary: item.summary.slice(0, 220), content: item.content_md.slice(0, 700), revision: `${item.version}:${item.updated_at}`,
    relation: "direct", path: [requirement.key, item.title] });
  const neighbors = all<{ id: number; key: string; title: string; description_md: string; updated_at: string; via: string; relation: "shared_module" | "shared_test" }>(`SELECT DISTINCT r.id,r.key,r.title,r.description_md,r.updated_at,m.key AS via,'shared_module' AS relation
    FROM requirement_code_links own JOIN code_modules m ON m.id=own.code_module_id
    JOIN requirement_code_links other ON other.code_module_id=m.id JOIN requirements r ON r.id=other.requirement_id
    WHERE own.requirement_id=? AND r.id<>? ORDER BY r.key LIMIT 8`, requirement.id, requirement.id);
  const testNeighbors = all<{ id: number; key: string; title: string; description_md: string; updated_at: string; via: string; relation: "shared_module" | "shared_test" }>(`SELECT DISTINCT r.id,r.key,r.title,r.description_md,r.updated_at,t.key AS via,'shared_test' AS relation
    FROM test_case_requirement_links own JOIN test_cases t ON t.id=own.test_case_id
    JOIN test_case_requirement_links other ON other.test_case_id=t.id JOIN requirements r ON r.id=other.requirement_id
    WHERE own.requirement_id=? AND r.id<>? ORDER BY r.key LIMIT 8`, requirement.id, requirement.id);
  const uniqueNeighbors = [...new Map([...neighbors, ...testNeighbors].map(item => [item.id, item])).values()];
  for (const item of uniqueNeighbors.slice(0, 12)) push({ kind: "neighbor", recordId: item.id, title: `${item.key} · ${item.title}`, url: `/requirements/${item.id}`,
    summary: `${item.relation}: ${item.via}`, content: item.description_md.slice(0, 700), revision: item.updated_at,
    relation: item.relation, path: [requirement.key, item.via, item.key] });
  const searchText = proposal || `${requirement.title}\n${requirement.description_md}`;
  for (const item of relevantSourceRows(searchText)) push({ kind: "source", recordId: item.id,
    title: `${item.name} / ${item.relative_path} · L${item.start_line}`,
    url: `/docs/sources/${item.source_id}?version=${item.source_version_id}&file=${item.source_file_id}#L${item.start_line}`,
    summary: item.content_text.slice(0, 220), content: item.content_text.slice(0, 700),
    revision: `${item.source_version_id}:${item.processing_run_id}:${item.content_sha256 || digest(item.content_text)}`, relation: "text_match", path: [item.relative_path] });
  const gaps: string[] = [];
  if (!detail.tasks.length) gaps.push("no_linked_tasks");
  if (!detail.codeModules.length) gaps.push("no_linked_modules");
  if (!detail.testCases.length) gaps.push("no_linked_tests");
  if (detail.testCases.some(item => item.last_result === "fail" || item.last_result === "blocked")) gaps.push("failing_test");
  const truncated = detail.tasks.length > 12 || detail.codeModules.length > 12 || detail.testCases.length > 12 || detail.documents.length > 8 || uniqueNeighbors.length > 12;
  const result = { requirement: { id: requirement.id, key: requirement.key, title: requirement.title, description: requirement.description_md.slice(0, 1600), version: requirement.version, updatedAt: requirement.updated_at, url: `/requirements/${requirement.id}` },
    change: change ? { id: change.id, key: change.key, title: change.title, url: `/changes/${change.id}` } : null, proposal: proposal.slice(0, 2000), evidence, gaps, truncated };
  return { ...result, digest: digest(result) };
}
