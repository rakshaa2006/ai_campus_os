import fs from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy } from "unpdf";
import {
  CHUNK_MAX_TOKENS,
  CHUNK_MIN_TOKENS,
  CHUNK_OVERLAP_RATIO,
  EMBEDDING_DIMENSIONS,
  MODELS,
  PATHS,
  RATE_LIMIT,
} from "./config.mjs";
import {
  createGeminiClient,
  embedTexts,
  estimateTokens,
  isHeadingLine,
  sha256,
  sleep,
  writeJsonAtomic,
} from "./lib.mjs";

const CHUNK_TARGET_MIN = CHUNK_MIN_TOKENS;
const CHUNK_TARGET_MAX = CHUNK_MAX_TOKENS;
const OVERLAP_RATIO = CHUNK_OVERLAP_RATIO;

function splitOversizedSegment(segment, maxTokens) {
  if (estimateTokens(segment) <= maxTokens) return [segment];
  const sentences = segment.split(/(?<=[.!?])\s+/);
  const parts = [];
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
      // Fallback word split when a single unbroken line exceeds maxTokens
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

function chunkPageLines(rawPageText, documentName, pageNumber, initialHeading) {
  const rawLines = rawPageText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return { chunks: [], lastHeading: initialHeading };
  }

  let runningHeading = initialHeading;
  const annotatedLines = [];
  let firstHeadingOnPage = "";

  for (const line of rawLines) {
    if (isHeadingLine(line)) {
      runningHeading = line;
      if (!firstHeadingOnPage) firstHeadingOnPage = line;
    }
    for (const part of splitOversizedSegment(line, CHUNK_TARGET_MAX)) {
      annotatedLines.push({
        text: part,
        heading: runningHeading,
        tokens: estimateTokens(part),
      });
    }
  }

  const fullPageText = annotatedLines.map((item) => item.text).join("\n");
  if (fullPageText.length < 20) {
    return { chunks: [], lastHeading: runningHeading };
  }

  // Keep page intact when within the max token window (never crosses page boundaries)
  if (estimateTokens(fullPageText) <= CHUNK_TARGET_MAX) {
    return {
      chunks: [
        {
          id: `${documentName}::p${pageNumber}::c1`,
          document: documentName,
          page: pageNumber,
          heading: firstHeadingOnPage || initialHeading || documentName,
          tokens: estimateTokens(fullPageText),
          text: fullPageText,
        },
      ],
      lastHeading: runningHeading,
    };
  }

  const overlapBudget = Math.max(40, Math.round(CHUNK_TARGET_MAX * OVERLAP_RATIO));
  const pageChunks = [];
  let idx = 0;
  let chunkOrdinal = 1;

  while (idx < annotatedLines.length) {
    let tokenSum = 0;
    let end = idx;
    const chunkHeading = annotatedLines[idx].heading || initialHeading || documentName;

    while (end < annotatedLines.length) {
      const nextTokens = annotatedLines[end].tokens;
      if (end > idx && tokenSum + nextTokens > CHUNK_TARGET_MAX) break;
      tokenSum += nextTokens;
      end++;
      if (tokenSum >= CHUNK_TARGET_MIN && end < annotatedLines.length) {
        const peekTokens = annotatedLines[end].tokens;
        if (tokenSum + peekTokens > CHUNK_TARGET_MAX) break;
      }
    }

    const slice = annotatedLines.slice(idx, end);
    const text = slice.map((item) => item.text).join("\n");
    pageChunks.push({
      id: `${documentName}::p${pageNumber}::c${chunkOrdinal++}`,
      document: documentName,
      page: pageNumber,
      heading: chunkHeading,
      tokens: estimateTokens(text),
      text,
    });

    if (end >= annotatedLines.length) break;

    // Step backward from `end` within this page only for ~15% overlap
    let overlapTokens = 0;
    let nextStart = end;
    while (nextStart > idx + 1 && overlapTokens < overlapBudget) {
      nextStart--;
      overlapTokens += annotatedLines[nextStart].tokens;
    }
    idx = nextStart > idx ? nextStart : end;
  }

  return { chunks: pageChunks, lastHeading: runningHeading };
}

async function extractDocumentChunks(pdfPath) {
  const documentName = path.basename(pdfPath);
  const bytes = new Uint8Array(await readFile(pdfPath));
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  let totalPages = 0;
  let pageTexts = [];
  try {
    const extracted = await extractText(pdf, { mergePages: false });
    totalPages = extracted.totalPages;
    pageTexts = extracted.text;
  } finally {
    await pdf.loadingTask?.destroy?.();
    await pdf.destroy?.();
  }

  const docChunks = [];
  let lastHeading = "";

  for (let i = 0; i < pageTexts.length; i++) {
    const pageNumber = i + 1;
    const { chunks, lastHeading: nextHeading } = chunkPageLines(
      pageTexts[i] ?? "",
      documentName,
      pageNumber,
      lastHeading
    );
    lastHeading = nextHeading;
    docChunks.push(...chunks);
  }

  return { documentName, totalPages, chunks: docChunks };
}

function loadExistingCache() {
  if (!fs.existsSync(PATHS.indexFile)) return new Map();
  try {
    const existing = JSON.parse(fs.readFileSync(PATHS.indexFile, "utf8"));
    if (
      existing?.model !== MODELS.embedding ||
      existing?.dimensions !== EMBEDDING_DIMENSIONS ||
      !Array.isArray(existing?.chunks)
    ) {
      return new Map();
    }
    const map = new Map();
    for (const chunk of existing.chunks) {
      if (chunk?.hash && Array.isArray(chunk?.embedding) && chunk.embedding.length > 0) {
        map.set(chunk.hash, chunk.embedding);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const folderArg = args.find((arg) => !arg.startsWith("--"));

  if (!folderArg) {
    console.error(
      "Usage: node --env-file=.env.local scripts/trial/ingest.mjs <docs-folder> [--dry-run]"
    );
    process.exit(1);
  }

  const docsDir = path.resolve(folderArg);
  if (!fs.existsSync(docsDir) || !fs.statSync(docsDir).isDirectory()) {
    console.error(`Documents folder not found: ${docsDir}`);
    process.exit(1);
  }

  const pdfFiles = fs
    .readdirSync(docsDir)
    .filter((name) => name.toLowerCase().endsWith(".pdf"))
    .sort()
    .map((name) => path.join(docsDir, name));

  if (pdfFiles.length === 0) {
    console.error(`No PDF files found in ${docsDir}`);
    process.exit(1);
  }

  console.log(
    `Scanning ${pdfFiles.length} PDF(s) from ${docsDir} (chunk target ${CHUNK_TARGET_MIN}-${CHUNK_TARGET_MAX} tokens, ${Math.round(OVERLAP_RATIO * 100)}% overlap)...`
  );

  const allChunks = [];
  for (const pdfPath of pdfFiles) {
    const { documentName, totalPages, chunks } = await extractDocumentChunks(pdfPath);
    console.log(`  - ${documentName}: ${totalPages} pages -> ${chunks.length} chunks`);
    for (const chunk of chunks) {
      allChunks.push({
        ...chunk,
        hash: sha256(`${MODELS.embedding}:${EMBEDDING_DIMENSIONS}:${chunk.text}`),
      });
    }
  }

  const cache = loadExistingCache();
  const pending = [];
  let cachedCount = 0;

  for (const chunk of allChunks) {
    const cachedEmbedding = cache.get(chunk.hash);
    if (cachedEmbedding) {
      chunk.embedding = cachedEmbedding;
      cachedCount++;
    } else {
      pending.push(chunk);
    }
  }

  console.log(
    `Total chunks: ${allChunks.length} | cached: ${cachedCount} | to embed: ${pending.length}`
  );

  if (dryRun) {
    const tokenCounts = allChunks.map((c) => c.tokens);
    const minT = Math.min(...tokenCounts);
    const maxT = Math.max(...tokenCounts);
    const avgT = Math.round(tokenCounts.reduce((a, b) => a + b, 0) / tokenCounts.length);
    console.log(`Dry run complete (no API calls). Token stats: min=${minT}, avg=${avgT}, max=${maxT}`);
    return;
  }

  const ai = createGeminiClient();

  const buildPayload = () => ({
    model: MODELS.embedding,
    dimensions: EMBEDDING_DIMENSIONS,
    chunkRangeTokens: [CHUNK_TARGET_MIN, CHUNK_TARGET_MAX],
    overlapRatio: OVERLAP_RATIO,
    updatedAt: new Date().toISOString(),
    chunks: allChunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0),
  });

  if (pending.length === 0) {
    writeJsonAtomic(PATHS.indexFile, buildPayload());
    console.log(`Index up to date at ${PATHS.indexFile} (${allChunks.length} chunks).`);
    return;
  }

  const batchSize = RATE_LIMIT.embedBatchSize;
  const totalBatches = Math.ceil(pending.length / batchSize);

  for (let b = 0; b < totalBatches; b++) {
    const start = b * batchSize;
    const batch = pending.slice(start, start + batchSize);
    const vectors = await embedTexts(
      ai,
      batch.map((item) => item.text),
      `embed batch ${b + 1}/${totalBatches}`
    );

    batch.forEach((chunk, idx) => {
      chunk.embedding = vectors[idx];
      cache.set(chunk.hash, vectors[idx]);
    });

    // Save after every batch so interrupted runs resume without re-embedding completed chunks
    writeJsonAtomic(PATHS.indexFile, buildPayload());
    const doneCount = Math.min(pending.length, start + batch.length);
    console.log(`  Embedded ${doneCount}/${pending.length} new chunks (batch ${b + 1}/${totalBatches})`);

    if (b + 1 < totalBatches) {
      await sleep(RATE_LIMIT.embedDelayMs);
    }
  }

  console.log(`Done. Wrote ${allChunks.length} chunks to ${PATHS.indexFile}.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
