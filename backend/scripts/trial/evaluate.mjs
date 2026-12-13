import fs from "node:fs";
import {
  CHUNK_MAX_TOKENS,
  CHUNK_MIN_TOKENS,
  CHUNK_OVERLAP_RATIO,
  EMBEDDING_DIMENSIONS,
  MODELS,
  PATHS,
  RATE_LIMIT,
  REFUSAL_TEXT,
  SIMILARITY_THRESHOLD,
  STRICT_SYSTEM_PROMPT,
  TOP_K,
} from "./config.mjs";
import {
  answerQuestionWithExcerpts,
  createGeminiClient,
  embedTexts,
  parseCsv,
  retrieveTopChunks,
  sha256,
  sleep,
  writeJsonAtomic,
} from "./lib.mjs";

// Tunable evaluation constants (defaults come from config.mjs)
const K = TOP_K;
const THRESHOLD = SIMILARITY_THRESHOLD;
const CHUNK_RANGE_LABEL = `${CHUNK_MIN_TOKENS}-${CHUNK_MAX_TOKENS} (${Math.round(CHUNK_OVERLAP_RATIO * 100)}% overlap)`;

function escapeCell(text) {
  return String(text ?? "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function formatPct(num, denom) {
  if (!denom) return "0/0 (n/a)";
  return `${num}/${denom} (${((num / denom) * 100).toFixed(1)}%)`;
}

function loadResumeState(fingerprint, fresh) {
  if (fresh || !fs.existsSync(PATHS.evalProgress)) {
    return { fingerprint, results: {} };
  }
  try {
    const saved = JSON.parse(fs.readFileSync(PATHS.evalProgress, "utf8"));
    if (saved?.fingerprint === fingerprint && saved?.results) {
      return saved;
    }
  } catch {
    // Start fresh if checkpoint is unreadable
  }
  return { fingerprint, results: {} };
}

function scoreRow(row, hits, answer, citedExcerpts) {
  const expectedSource = (row.expected_source ?? "").trim();
  const expectedPage = Number(row.expected_page);
  const keywords = (row.expected_keywords ?? "")
    .split(";")
    .map((kw) => kw.trim())
    .filter(Boolean);

  if (row.type === "unanswerable") {
    const refusalOk = answer.trim() === REFUSAL_TEXT;
    return {
      retrievalHit: null,
      keywordsOk: null,
      sourceCitedOk: null,
      refusalOk,
      passed: refusalOk,
    };
  }

  const retrievalHit =
    Boolean(expectedSource) &&
    Number.isFinite(expectedPage) &&
    hits.some(
      ({ chunk }) =>
        chunk.document === expectedSource && Number(chunk.page) === expectedPage
    );

  const lowerAnswer = answer.toLowerCase();
  const keywordsOk =
    keywords.length === 0
      ? null
      : keywords.every((kw) => lowerAnswer.includes(kw.toLowerCase()));

  const sourceCitedOk = Boolean(expectedSource)
    ? citedExcerpts.some((item) => item.chunk.document === expectedSource)
    : null;

  const passed =
    retrievalHit &&
    (keywordsOk === null || keywordsOk) &&
    (sourceCitedOk === null || sourceCitedOk);

  return {
    retrievalHit,
    keywordsOk,
    sourceCitedOk,
    refusalOk: null,
    passed,
  };
}

function renderReport(index, rows, records) {
  const answerable = records.filter((r) => r.type === "answerable");
  const tricky = records.filter((r) => r.type === "tricky");
  const unanswerable = records.filter((r) => r.type === "unanswerable");
  const grounded = [...answerable, ...tricky];
  const answerableWithKw = answerable.filter((r) => r.score.keywordsOk !== null);
  const trickyWithKw = tricky.filter((r) => r.score.keywordsOk !== null);

  const lines = [
    "# Campus Intelligence — Local Trial Evaluation Results",
    "",
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Embedding Model:** \`${MODELS.embedding}\` (${EMBEDDING_DIMENSIONS}d)`,
    `- **Text Model:** \`${MODELS.text}\``,
    `- **Chunking:** ${CHUNK_RANGE_LABEL}`,
    `- **Top K / Similarity Threshold:** \`K=${K}\`, \`threshold=${THRESHOLD}\``,
    `- **Indexed Chunks:** ${index.chunks.length}`,
    "",
    "## Summary",
    "",
    "| Metric | Score |",
    "|---|---|",
    `| Overall Retrieval Hit@${K} (answerable + tricky) | ${formatPct(grounded.filter((r) => r.score.retrievalHit).length, grounded.length)} |`,
    `| Answerable — Retrieval Hit@${K} | ${formatPct(answerable.filter((r) => r.score.retrievalHit).length, answerable.length)} |`,
    `| Answerable — Expected Keywords | ${formatPct(answerableWithKw.filter((r) => r.score.keywordsOk).length, answerableWithKw.length)} |`,
    `| Answerable — Cited Expected Source | ${formatPct(answerable.filter((r) => r.score.sourceCitedOk).length, answerable.length)} |`,
    `| Answerable — Full Pass | ${formatPct(answerable.filter((r) => r.score.passed).length, answerable.length)} |`,
    `| Tricky — Retrieval Hit@${K} | ${formatPct(tricky.filter((r) => r.score.retrievalHit).length, tricky.length)} |`,
    `| Tricky — Expected Keywords | ${formatPct(trickyWithKw.filter((r) => r.score.keywordsOk).length, trickyWithKw.length)} |`,
    `| Tricky — Cited Expected Source | ${formatPct(tricky.filter((r) => r.score.sourceCitedOk).length, tricky.length)} |`,
    `| Tricky — Full Pass | ${formatPct(tricky.filter((r) => r.score.passed).length, tricky.length)} |`,
    `| Unanswerable — Exact Refusal | ${formatPct(unanswerable.filter((r) => r.score.refusalOk).length, unanswerable.length)} |`,
    `| Total Questions Evaluated | ${records.length}/${rows.length} |`,
    "",
    "## Per-Question Results",
    "",
    "| ID | Type | Question | Expected | Hit@K | Keywords | Source Cited | Refusal | Pass | Top Retrieved | Answer |",
    "|---:|---|---|---|---|---|---|---|---|---|---|",
  ];

  const fmtFlag = (val) => (val === null ? "—" : val ? "PASS" : "FAIL");

  for (const r of records) {
    const expected =
      r.type === "unanswerable"
        ? "(refuse)"
        : `${r.expected_source} p.${r.expected_page}`;
    const retrievedLabel =
      r.retrieved.length === 0
        ? "None above threshold"
        : r.retrieved
            .map((hit) => `${hit.document} p.${hit.page} (${hit.score.toFixed(2)})`)
            .join("; ");

    lines.push(
      `| ${r.id} | ${r.type} | ${escapeCell(r.question)} | ${escapeCell(expected)} | ${fmtFlag(r.score.retrievalHit)} | ${fmtFlag(r.score.keywordsOk)} | ${fmtFlag(r.score.sourceCitedOk)} | ${fmtFlag(r.score.refusalOk)} | ${r.score.passed ? "PASS" : "FAIL"} | ${escapeCell(retrievedLabel)} | ${escapeCell(r.answer)} |`
    );
  }

  return `${lines.join("\n")}\n`;
}

async function main() {
  const fresh = process.argv.includes("--fresh");

  if (!fs.existsSync(PATHS.indexFile)) {
    console.error(`Missing ${PATHS.indexFile}. Run ingest.mjs first.`);
    process.exit(1);
  }
  if (!fs.existsSync(PATHS.questionsCsv)) {
    console.error(`Missing ${PATHS.questionsCsv}.`);
    process.exit(1);
  }

  const index = JSON.parse(fs.readFileSync(PATHS.indexFile, "utf8"));
  if (
    index.model !== MODELS.embedding ||
    index.dimensions !== EMBEDDING_DIMENSIONS
  ) {
    console.error(
      `Index model/dimensions mismatch (${index.model}/${index.dimensions} vs ${MODELS.embedding}/${EMBEDDING_DIMENSIONS}). Re-run ingest.mjs.`
    );
    process.exit(1);
  }

  const rows = parseCsv(fs.readFileSync(PATHS.questionsCsv, "utf8"));
  if (rows.length === 0) {
    console.error("questions.csv contains no rows.");
    process.exit(1);
  }

  const fingerprint = sha256(
    JSON.stringify({
      embeddingModel: MODELS.embedding,
      textModel: MODELS.text,
      dimensions: EMBEDDING_DIMENSIONS,
      topK: K,
      threshold: THRESHOLD,
      prompt: STRICT_SYSTEM_PROMPT,
      indexUpdatedAt: index.updatedAt ?? "",
      chunkCount: index.chunks.length,
    })
  );

  const state = loadResumeState(fingerprint, fresh);
  const ai = createGeminiClient();
  const records = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const cached = state.results[row.id];
    if (cached) {
      records.push(cached);
      console.log(
        `[${i + 1}/${rows.length}] Q${row.id} (${row.type}) -> cached (${cached.score.passed ? "PASS" : "FAIL"})`
      );
      continue;
    }

    const [queryEmbedding] = await embedTexts(
      ai,
      [row.question],
      `embed Q${row.id}`
    );
    await sleep(RATE_LIMIT.embedDelayMs);

    const hits = retrieveTopChunks(index.chunks, queryEmbedding, K, THRESHOLD);
    const { answer, citedExcerpts, skippedGeneration } =
      await answerQuestionWithExcerpts(ai, row.question, hits);

    const score = scoreRow(row, hits, answer, citedExcerpts);
    const record = {
      id: row.id,
      type: row.type,
      question: row.question,
      expected_source: row.expected_source,
      expected_page: row.expected_page,
      score,
      retrieved: hits.map(({ chunk, score: sim }) => ({
        document: chunk.document,
        page: chunk.page,
        score: sim,
      })),
      answer,
    };

    state.results[row.id] = record;
    writeJsonAtomic(PATHS.evalProgress, state);
    records.push(record);

    console.log(
      `[${i + 1}/${rows.length}] Q${row.id} (${row.type}) -> ${score.passed ? "PASS" : "FAIL"} (hits=${hits.length})`
    );

    if (!skippedGeneration && i + 1 < rows.length) {
      await sleep(RATE_LIMIT.generateDelayMs);
    }
  }

  const markdown = renderReport(index, rows, records);
  fs.writeFileSync(PATHS.resultsMd, markdown, "utf8");
  console.log(`\nEvaluation complete. Wrote ${PATHS.resultsMd}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
