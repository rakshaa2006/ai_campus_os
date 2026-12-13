import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, "..");
const QUESTIONS_CSV_PATH = path.join(BACKEND_DIR, "eval", "questions.csv");
const PROD_RESULTS_MD_PATH = path.join(
  BACKEND_DIR,
  "eval",
  "production-results.md"
);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const anonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
)?.trim();
const studentEmail = process.env.TEST_STUDENT_EMAIL?.trim();
const studentPassword = process.env.TEST_STUDENT_PASSWORD;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

const missing = [
  !url && "NEXT_PUBLIC_SUPABASE_URL",
  !anonKey && "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  !studentEmail && "TEST_STUDENT_EMAIL",
  !studentPassword && "TEST_STUDENT_PASSWORD",
].filter(Boolean);

if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

if (!fs.existsSync(QUESTIONS_CSV_PATH)) {
  console.error(`Missing questions file: ${QUESTIONS_CSV_PATH}`);
  process.exit(1);
}

const baseUrl = url.replace(/\/+$/, "");
const askEndpoint = `${baseUrl}/functions/v1/ask`;
const REFUSAL_TEXT = "I could not find this in the approved documents.";
const PACING_MS = 4500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCsv(rawText) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (inQuotes) {
      if (ch === '"' && rawText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? "";
    });
    return obj;
  });
}

function tokenizeName(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\.pdf$/i, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function sourceMatchesExpected(sourceTitle, expectedSource) {
  const cleanActual = String(sourceTitle ?? "").trim().toLowerCase();
  const cleanExpected = String(expectedSource ?? "").trim().toLowerCase();
  if (!cleanExpected) return true;
  if (cleanActual === cleanExpected || cleanActual.includes(cleanExpected.replace(/\.pdf$/, ""))) {
    return true;
  }
  const expectedTokens = tokenizeName(expectedSource);
  const actualTokens = new Set(tokenizeName(sourceTitle));
  return (
    expectedTokens.length > 0 &&
    expectedTokens.every((token) => actualTokens.has(token))
  );
}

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

const studentClient = createClient(baseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: authData, error: authErr } =
  await studentClient.auth.signInWithPassword({
    email: studentEmail,
    password: studentPassword,
  });

if (authErr || !authData.session?.access_token) {
  console.error(`Student sign-in failed: ${authErr?.message || "no session"}`);
  process.exit(1);
}

const token = authData.session.access_token;
const rows = parseCsv(fs.readFileSync(QUESTIONS_CSV_PATH, "utf8"));
if (rows.length === 0) {
  console.error("questions.csv contains no evaluation rows.");
  process.exit(1);
}

// Optional cleanup support if SUPABASE_SERVICE_ROLE_KEY is present in backend/.env.local
const serviceClient = serviceRoleKey
  ? createClient(baseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;
const createdSessionIds = new Set();

const records = [];

try {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    const res = await fetch(askEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: anonKey,
      },
      body: JSON.stringify({ question: row.question }),
    });

    const payload = await res.json().catch(() => null);
    if (payload?.session?.id) {
      createdSessionIds.add(payload.session.id);
    }

    if (res.status === 429 && payload?.answerStatus === "rate_limited") {
      console.error(
        `Stopped at Q${row.id}: student hit the 30/day ai_usage limit. Reset today's test student ai_usage row or run tomorrow.`
      );
      break;
    }

    const answer =
      res.ok && payload?.assistantMessage?.content
        ? String(payload.assistantMessage.content)
        : `ERROR (${res.status}): ${payload?.error || "Request failed"}`;
    const answerStatus = payload?.assistantMessage?.answer_status ?? "error";
    const sources = Array.isArray(payload?.sources) ? payload.sources : [];

    const expectedSource = (row.expected_source ?? "").trim();
    const keywords = (row.expected_keywords ?? "")
      .split(";")
      .map((kw) => kw.trim())
      .filter(Boolean);

    let score;
    if (row.type === "unanswerable") {
      const refusalOk =
        res.ok &&
        answerStatus === "not_found" &&
        answer.trim() === REFUSAL_TEXT &&
        sources.length === 0;
      score = {
        keywordsOk: null,
        sourceCitedOk: null,
        refusalOk,
        passed: refusalOk,
      };
    } else {
      const lowerAnswer = answer.toLowerCase();
      const keywordsOk =
        keywords.length === 0
          ? null
          : keywords.every((kw) => lowerAnswer.includes(kw.toLowerCase()));
      const sourceCitedOk =
        sources.length > 0 &&
        sources.some((s) => sourceMatchesExpected(s.documentTitle, expectedSource));
      const passed =
        res.ok &&
        answerStatus === "answered" &&
        (keywordsOk === null || keywordsOk) &&
        sourceCitedOk;
      score = {
        keywordsOk,
        sourceCitedOk,
        refusalOk: null,
        passed,
      };
    }

    records.push({
      id: row.id,
      type: row.type,
      question: row.question,
      expectedSource,
      expectedPage: row.expected_page,
      score,
      sources,
      answer,
    });

    console.log(
      `[${i + 1}/${rows.length}] Q${row.id} (${row.type}) -> ${
        score.passed ? "PASS" : "FAIL"
      } (sources=${sources.length})`
    );

    if (i + 1 < rows.length) {
      await sleep(PACING_MS);
    }
  }
} finally {
  if (serviceClient && createdSessionIds.size > 0) {
    for (const id of [...createdSessionIds]) {
      await serviceClient.from("chat_sessions").delete().eq("id", id);
    }
  }
}

const answerable = records.filter((r) => r.type === "answerable");
const tricky = records.filter((r) => r.type === "tricky");
const unanswerable = records.filter((r) => r.type === "unanswerable");

const lines = [
  "# Campus Intelligence — Production Edge Evaluation Results",
  "",
  `- **Generated:** ${new Date().toISOString()}`,
  `- **Endpoint:** \`${askEndpoint}\``,
  `- **Questions Evaluated:** ${records.length}/${rows.length}`,
  "",
  "## Summary",
  "",
  "| Metric | Score |",
  "|---|---|",
  `| Answerable — Expected Keywords | ${formatPct(answerable.filter((r) => r.score.keywordsOk).length, answerable.length)} |`,
  `| Answerable — Cited Expected Source | ${formatPct(answerable.filter((r) => r.score.sourceCitedOk).length, answerable.length)} |`,
  `| Answerable — Full Pass | ${formatPct(answerable.filter((r) => r.score.passed).length, answerable.length)} |`,
  `| Tricky — Expected Keywords | ${formatPct(tricky.filter((r) => r.score.keywordsOk).length, tricky.length)} |`,
  `| Tricky — Cited Expected Source | ${formatPct(tricky.filter((r) => r.score.sourceCitedOk).length, tricky.length)} |`,
  `| Tricky — Full Pass | ${formatPct(tricky.filter((r) => r.score.passed).length, tricky.length)} |`,
  `| Unanswerable — Exact Refusal | ${formatPct(unanswerable.filter((r) => r.score.refusalOk).length, unanswerable.length)} |`,
  "",
  "## Per-Question Results",
  "",
  "| ID | Type | Question | Expected | Keywords | Source Cited | Refusal | Pass | Cited Sources | Answer |",
  "|---:|---|---|---|---|---|---|---|---|---|",
];

const fmtFlag = (val) => (val === null ? "—" : val ? "PASS" : "FAIL");
for (const r of records) {
  const expected =
    r.type === "unanswerable" ? "(refuse)" : `${r.expectedSource} p.${r.expectedPage}`;
  const citedLabel =
    r.sources.length === 0
      ? "None"
      : r.sources
          .map(
            (s) =>
              `[${s.rank}] ${s.documentTitle} p.${s.pageNumber} (${Number(s.similarity).toFixed(2)})`
          )
          .join("; ");
  lines.push(
    `| ${r.id} | ${r.type} | ${escapeCell(r.question)} | ${escapeCell(expected)} | ${fmtFlag(r.score.keywordsOk)} | ${fmtFlag(r.score.sourceCitedOk)} | ${fmtFlag(r.score.refusalOk)} | ${r.score.passed ? "PASS" : "FAIL"} | ${escapeCell(citedLabel)} | ${escapeCell(r.answer)} |`
  );
}

fs.writeFileSync(PROD_RESULTS_MD_PATH, `${lines.join("\n")}\n`, "utf8");

console.log("\n=== Production Evaluation Summary ===");
console.log(
  `Answerable Full Pass: ${formatPct(answerable.filter((r) => r.score.passed).length, answerable.length)}`
);
console.log(
  `Tricky Full Pass:     ${formatPct(tricky.filter((r) => r.score.passed).length, tricky.length)}`
);
console.log(
  `Unanswerable Refusal: ${formatPct(unanswerable.filter((r) => r.score.refusalOk).length, unanswerable.length)}`
);
console.log(`Report saved to: ${PROD_RESULTS_MD_PATH}`);
