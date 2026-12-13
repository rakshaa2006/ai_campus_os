import fs from "node:fs";
import {
  EMBEDDING_DIMENSIONS,
  MODELS,
  PATHS,
  SIMILARITY_THRESHOLD,
  TOP_K,
} from "./config.mjs";
import {
  answerQuestionWithExcerpts,
  createGeminiClient,
  embedTexts,
  retrieveTopChunks,
} from "./lib.mjs";

// Tunable retrieval constants (override from config.mjs if experimenting locally)
const K = TOP_K;
const THRESHOLD = SIMILARITY_THRESHOLD;

async function main() {
  const question = process.argv.slice(2).join(" ").trim();
  if (!question) {
    console.error(
      'Usage: node --env-file=.env.local scripts/trial/ask.mjs "<question>"'
    );
    process.exit(1);
  }

  if (!fs.existsSync(PATHS.indexFile)) {
    console.error(
      `Index file missing: ${PATHS.indexFile}. Run ingest.mjs first.`
    );
    process.exit(1);
  }

  const index = JSON.parse(fs.readFileSync(PATHS.indexFile, "utf8"));
  if (
    index.model !== MODELS.embedding ||
    index.dimensions !== EMBEDDING_DIMENSIONS
  ) {
    console.error(
      `Index embedding model/dimensions mismatch (${index.model}/${index.dimensions} vs ${MODELS.embedding}/${EMBEDDING_DIMENSIONS}). Re-run ingest.mjs.`
    );
    process.exit(1);
  }

  const ai = createGeminiClient();
  const [queryEmbedding] = await embedTexts(ai, [question], "embed query");
  const hits = retrieveTopChunks(index.chunks, queryEmbedding, K, THRESHOLD);
  const { answer, citedExcerpts } = await answerQuestionWithExcerpts(
    ai,
    question,
    hits
  );

  console.log("Answer:");
  console.log(answer);
  console.log("\nSources:");
  if (citedExcerpts.length === 0) {
    console.log("- None");
    return;
  }

  for (const item of citedExcerpts) {
    console.log(
      `- [${item.index}] ${item.chunk.document}, page ${item.chunk.page} (similarity: ${item.score.toFixed(3)})`
    );
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
