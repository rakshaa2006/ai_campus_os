import { CHUNKING_CONFIG } from "./config.ts";

export interface PreparedChunk {
  chunk_index: number;
  page_number: number;
  heading: string;
  content: string;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function isHeadingLine(line: string): boolean {
  const s = line.trim();
  if (s.length < 4 || s.length > 95) return false;
  if (/[.;?!]$/.test(s) && !/^\d+(?:\.\d+)*\./.test(s)) return false;
  if (/^(?:Page\s*\d+|VTU,\s*Belagavi\s*-?\s*\d+\s*-?)$/i.test(s)) return false;
  if (/^(?:21|22|25)OB\s*\d+(?:\.\d+)*[:.]?\s+\S+/i.test(s)) return true;
  if (
    /^(?:Module|MODULE|Unit|UNIT|Chapter|CHAPTER|Section|SECTION)[-\s]+\d+/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^\d+(?:\.\d+){0,2}\.?\s+[A-Z][A-Za-z0-9\s,&/()-]{3,}$/.test(s)) {
    return true;
  }
  if (/^[A-Z][A-Z0-9\s,&/():-]{5,}$/.test(s) && /[A-Z]{3,}/.test(s)) {
    return true;
  }
  return false;
}

function splitOversizedSegment(segment: string, maxTokens: number): string[] {
  if (estimateTokens(segment) <= maxTokens) return [segment];
  const sentences = segment.split(/(?<=[.!?])\s+/);
  const parts: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (estimateTokens(candidate) <= maxTokens) {
      current = candidate;
      continue;
    }
    if (current) parts.push(current);
    if (estimateTokens(sentence) <= maxTokens) {
      current = sentence;
    } else {
      const words = sentence.split(/\s+/);
      let wordBuf = "";
      for (const word of words) {
        const next = wordBuf ? `${wordBuf} ${word}` : word;
        if (estimateTokens(next) <= maxTokens) {
          wordBuf = next;
        } else {
          if (wordBuf) parts.push(wordBuf);
          wordBuf = word;
        }
      }
      current = wordBuf;
    }
  }

  if (current) parts.push(current);
  return parts;
}

export function chunkPageTexts(pageTexts: string[]): PreparedChunk[] {
  const chunks: PreparedChunk[] = [];
  const overlapBudget = Math.max(
    40,
    Math.round(CHUNKING_CONFIG.maxTokens * CHUNKING_CONFIG.overlapRatio)
  );

  let runningHeading = "";
  let chunkIndex = 0;

  for (let i = 0; i < pageTexts.length; i++) {
    const pageNumber = i + 1;
    const rawLines = (pageTexts[i] ?? "")
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    if (rawLines.length === 0) continue;

    const annotated: Array<{ text: string; heading: string; tokens: number }> =
      [];
    let firstHeadingOnPage = "";

    for (const line of rawLines) {
      if (isHeadingLine(line)) {
        runningHeading = line;
        if (!firstHeadingOnPage) firstHeadingOnPage = line;
      }
      for (const part of splitOversizedSegment(line, CHUNKING_CONFIG.maxTokens)) {
        annotated.push({
          text: part,
          heading: runningHeading,
          tokens: estimateTokens(part),
        });
      }
    }

    const fullPageText = annotated.map((item) => item.text).join("\n");
    if (fullPageText.length < 20) continue;

    if (estimateTokens(fullPageText) <= CHUNKING_CONFIG.maxTokens) {
      chunks.push({
        chunk_index: chunkIndex++,
        page_number: pageNumber,
        heading: (firstHeadingOnPage || runningHeading).slice(0, 300),
        content: fullPageText,
      });
      continue;
    }

    let idx = 0;
    while (idx < annotated.length) {
      let tokenSum = 0;
      let end = idx;
      const chunkHeading = (annotated[idx].heading || runningHeading).slice(
        0,
        300
      );

      while (end < annotated.length) {
        const nextTokens = annotated[end].tokens;
        if (end > idx && tokenSum + nextTokens > CHUNKING_CONFIG.maxTokens) {
          break;
        }
        tokenSum += nextTokens;
        end++;
        if (
          tokenSum >= CHUNKING_CONFIG.minTokens &&
          end < annotated.length &&
          tokenSum + annotated[end].tokens > CHUNKING_CONFIG.maxTokens
        ) {
          break;
        }
      }

      const content = annotated
        .slice(idx, end)
        .map((item) => item.text)
        .join("\n");

      chunks.push({
        chunk_index: chunkIndex++,
        page_number: pageNumber,
        heading: chunkHeading,
        content,
      });

      if (end >= annotated.length) break;

      let overlapTokens = 0;
      let nextStart = end;
      while (nextStart > idx + 1 && overlapTokens < overlapBudget) {
        nextStart--;
        overlapTokens += annotated[nextStart].tokens;
      }
      idx = nextStart > idx ? nextStart : end;
    }
  }

  return chunks;
}
