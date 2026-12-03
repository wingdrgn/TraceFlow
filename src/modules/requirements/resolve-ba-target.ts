import { all, get } from "@/lib/db/client";
import { extractTerms, retrieveKnowledge, type KnowledgeHit } from "@/lib/retrieval";

type RequirementCandidate = { id: number; key: string; title: string; score: number };
export type BaTargetResolution =
  | { kind: "resolved"; requirementKey: string }
  | { kind: "ambiguous"; candidates: RequirementCandidate[] }
  | { kind: "none" };

const questionTerms = /\b(?:REQ|CR)-\d+\b|需求变更|影响范围|影响哪些|影响什么|请分析|会影响|哪些功能|需求追溯|追溯关系|关联情况|测试缺口|哪些模块|哪些测试|影响|变更|调整|修改|新增|删除|增加|移除|需求|功能|模块|分析|检查|梳理|请问|帮我|关于|哪些|什么|如何|会不会|的|吗/gi;

function linkedRequirementIds(hit: KnowledgeHit): number[] {
  if (hit.type === "requirement") return [hit.id];
  if (hit.type === "task") return all<{ id: number }>("SELECT requirement_id AS id FROM tasks WHERE id=? AND requirement_id IS NOT NULL", hit.id).map(row => row.id);
  if (hit.type === "document") return all<{ id: number }>("SELECT related_requirement_id AS id FROM documents WHERE id=? AND related_requirement_id IS NOT NULL", hit.id).map(row => row.id);
  if (hit.type === "change_request") return all<{ id: number }>("SELECT requirement_id AS id FROM change_requests WHERE id=? AND requirement_id IS NOT NULL", hit.id).map(row => row.id);
  if (hit.type === "code_module") return all<{ id: number }>("SELECT requirement_id AS id FROM requirement_code_links WHERE code_module_id=?", hit.id).map(row => row.id);
  return all<{ id: number }>("SELECT requirement_id AS id FROM test_case_requirement_links WHERE test_case_id=?", hit.id).map(row => row.id);
}

export function resolveBaTarget(question: string): BaTargetResolution {
  const normalized = question.replace(questionTerms, " ").trim();
  if (!normalized || !extractTerms(normalized).length) return { kind: "none" };
  const hits = retrieveKnowledge(normalized, 30);
  const scores = new Map<number, number>();
  for (const hit of hits) {
    const linked = linkedRequirementIds(hit);
    const weight = hit.type === "requirement" ? 1.5 : linked.length === 1 ? 0.8 : 0.35;
    for (const id of linked) scores.set(id, (scores.get(id) ?? 0) + Math.min(hit.score, 80) * weight);
  }
  const terms = extractTerms(normalized).filter(term => term.text.length >= 2).slice(0, 8);
  if (terms.length) {
    const patterns = terms.map(term => `%${term.text.replace(/[\\%_]/g, "\\$&")}%`);
    const rows = all<{ content_text: string }>(`SELECT c.content_text FROM source_chunks c JOIN source_versions v ON v.id=c.source_version_id
      JOIN sources s ON s.id=v.source_id WHERE v.status='ready' AND s.current_version_id=v.id
      AND v.current_processing_run_id=c.processing_run_id AND (${patterns.map(() => "c.content_text LIKE ? ESCAPE '\\'").join(" OR ")}) LIMIT 60`, ...patterns);
    const sourceScores = new Map<number, number>();
    for (const row of rows) {
      const matches = terms.filter(term => row.content_text.toLowerCase().includes(term.text));
      if (matches.length < 2) continue;
      for (const match of row.content_text.matchAll(/\bREQ-\d+\b/gi)) {
        const linked = get<{ id: number }>("SELECT id FROM requirements WHERE upper(key)=upper(?)", match[0]);
        if (linked) sourceScores.set(linked.id, Math.min(24, (sourceScores.get(linked.id) ?? 0) + Math.min(matches.length * 3, 12)));
      }
    }
    for (const [id, score] of sourceScores) scores.set(id, (scores.get(id) ?? 0) + score);
  }
  const candidates = [...scores].sort((a, b) => b[1] - a[1]).slice(0, 4).flatMap(([id, score]) => {
    const row = get<{ key: string; title: string }>("SELECT key,title FROM requirements WHERE id=?", id);
    return row ? [{ id, key: row.key, title: row.title, score }] : [];
  });
  if (!candidates.length) return { kind: "none" };
  if (candidates.length > 1 && candidates[1].score >= candidates[0].score * 0.7) return { kind: "ambiguous", candidates };
  return { kind: "resolved", requirementKey: candidates[0].key };
}
