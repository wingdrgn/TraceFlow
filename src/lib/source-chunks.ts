import { createHash } from "node:crypto";

export const SOURCE_PROCESSOR_VERSION = "text-lines-v1";
export const MAX_CHUNK_CHARS = 4000;

export interface TextChunk {
  ordinal: number;
  start_offset: number;
  end_offset: number;
  start_line: number;
  end_line: number;
  content_text: string;
  content_sha256: string;
}

/** Keep exact decoded text and offsets so every chunk can be checked against its SourceFile. */
export function splitSourceText(text: string): TextChunk[] {
  const chunks: TextChunk[] = [];
  let start = 0;
  let line = 1;
  while (start < text.length) {
    let end = Math.min(text.length, start + MAX_CHUNK_CHARS);
    if (end < text.length) {
      const boundary = text.lastIndexOf("\n", end - 1);
      if (boundary >= start + Math.floor(MAX_CHUNK_CHARS / 4)) end = boundary + 1;
    }
    const content = text.slice(start, end);
    const newlineCount = (content.match(/\n/g) ?? []).length;
    chunks.push({
      ordinal: chunks.length,
      start_offset: start,
      end_offset: end,
      start_line: line,
      end_line: line + newlineCount - (content.endsWith("\n") ? 1 : 0),
      content_text: content,
      content_sha256: createHash("sha256").update(content).digest("hex"),
    });
    start = end;
    line += newlineCount;
  }
  return chunks;
}
