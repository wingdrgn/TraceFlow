import { extractTerms } from "@/lib/retrieval";
import { listLocalRepositories, listRepositoryFiles, readRepositoryFile } from "@/lib/local-repositories";
import type { ImpactEvidence } from "@/modules/requirements/impact-analysis";

export async function searchRepositoryImpactEvidence(query: string): Promise<{ evidence: Array<Omit<ImpactEvidence, "id">>; truncated: boolean }> {
  const terms = extractTerms(query).filter(item => item.text.length >= 2).slice(0, 20);
  if (!terms.length) return { evidence: [], truncated: false };
  const matches: Array<Omit<ImpactEvidence, "id">> = [];
  const repositories = listLocalRepositories();
  let truncated = repositories.length > 3;
  for (const repository of repositories.slice(0, 3)) {
    let paths: string[];
    try { paths = await listRepositoryFiles(repository.source_id); } catch { continue; }
    const ranked = paths.map(item => ({ path: item, score: terms.filter(term => item.toLowerCase().includes(term.text.toLowerCase())).length }))
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    if (ranked.length > 24) truncated = true;
    for (const item of ranked.slice(0, 24)) {
      if (matches.length >= 6) return { evidence: matches, truncated: true };
      try {
        const file = await readRepositoryFile(repository.source_id, item.path);
        const lines = file.content.split("\n");
        const lineIndex = lines.findIndex(line => terms.some(term => line.toLowerCase().includes(term.text.toLowerCase())));
        if (lineIndex < 0 && item.score === 0) continue;
        const line = Math.max(0, lineIndex);
        const excerpt = lines.slice(Math.max(0, line - 2), line + 3).join("\n").slice(0, 700);
        matches.push({ kind: "repository", recordId: repository.source_id,
          title: `${repository.name} / ${item.path} · L${line + 1}`,
          url: `/docs/sources/${repository.source_id}?path=${encodeURIComponent(item.path)}&sha256=${file.sha256}#L${line + 1}`,
          summary: `${file.branch || "Detached HEAD"}@${file.headCommit.slice(0, 10)}${file.dirty ? " · uncommitted" : ""} · ${excerpt.slice(0, 180)}`,
          content: excerpt, revision: `${file.sha256}:${file.checkedAt}`,
          relation: "text_match", path: [repository.name, item.path, `L${line + 1}`] });
      } catch { continue; }
    }
  }
  return { evidence: matches, truncated };
}
