import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const anonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
)?.trim();

const studentEmail = process.env.TEST_STUDENT_EMAIL?.trim();
const studentPassword = process.env.TEST_STUDENT_PASSWORD;
const facultyEmail = process.env.TEST_FACULTY_EMAIL?.trim();
const facultyPassword = process.env.TEST_FACULTY_PASSWORD;
const adminEmail = process.env.TEST_ADMIN_EMAIL?.trim();
const adminPassword = process.env.TEST_ADMIN_PASSWORD;

const missing = [
  !url && "NEXT_PUBLIC_SUPABASE_URL",
  !anonKey && "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  !studentEmail && "TEST_STUDENT_EMAIL",
  !studentPassword && "TEST_STUDENT_PASSWORD",
  !facultyEmail && "TEST_FACULTY_EMAIL",
  !facultyPassword && "TEST_FACULTY_PASSWORD",
  !adminEmail && "TEST_ADMIN_EMAIL",
  !adminPassword && "TEST_ADMIN_PASSWORD",
].filter(Boolean);

if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const baseUrl = url.replace(/\/+$/, "");
const processEndpoint = `${baseUrl}/functions/v1/process-document`;

try {
  await fetch(new URL("/auth/v1/health", baseUrl), {
    headers: { apikey: anonKey },
    signal: AbortSignal.timeout(10000),
  });
} catch (err) {
  const detail = err instanceof Error ? err.message : String(err);
  console.error(`Cannot reach Supabase Auth (${detail}).`);
  process.exit(1);
}

const makeClient = () =>
  createClient(baseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const studentClient = makeClient();
const facultyClient = makeClient();
const adminClient = makeClient();

let failures = 0;
const createdDocIds = new Set();
const createdVersionIds = new Set();
const createdStoragePaths = new Set();

const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? ` (${detail})` : ""}`);
  if (!ok) failures++;
};

function escapePdfText(text) {
  return String(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function buildTestPdfBytes(lines) {
  const stream = [
    "BT",
    "/F1 12 Tf",
    "50 740 Td",
    "16 TL",
    ...lines.map((line, i) => `${i > 0 ? "T* " : ""}(${escapePdfText(line)}) Tj`),
    "ET",
  ].join("\n");

  const objs = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let body = "%PDF-1.4\n";
  const offs = [0];
  for (const obj of objs) {
    offs.push(Buffer.byteLength(body, "utf8"));
    body += obj;
  }
  const xref = Buffer.byteLength(body, "utf8");
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offs.length; i++) {
    body += `${String(offs[i]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, "utf8"));
}

async function signIn(client, email, password, expectedRole) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session?.access_token) {
    check(`${expectedRole} signs in`, false, error?.message || "no session");
    return null;
  }
  const { data: profile } = await client
    .from("profiles")
    .select("id, role, status")
    .eq("id", data.user.id)
    .single();
  const ok = profile?.role === expectedRole && profile?.status === "active";
  check(`${expectedRole} account is active ${expectedRole}`, ok);
  return ok ? data.session.access_token : null;
}

async function callProcessDocument(accessToken, versionId) {
  const headers = {
    "Content-Type": "application/json",
    apikey: anonKey,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(processEndpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ version_id: versionId }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON response
  }
  return { status: res.status, text, json };
}

async function cleanup() {
  for (const versionId of [...createdVersionIds]) {
    await adminClient.rpc("archive_document_version", { p_version_id: versionId });
    await adminClient.from("document_versions").delete().eq("id", versionId);
  }
  for (const docId of [...createdDocIds]) {
    await adminClient.from("documents").delete().eq("id", docId);
  }
  if (createdStoragePaths.size > 0) {
    await adminClient.storage
      .from("documents")
      .remove([...createdStoragePaths]);
  }
}

try {
  const [studentToken, facultyToken, adminToken] = await Promise.all([
    signIn(studentClient, studentEmail, studentPassword, "student"),
    signIn(facultyClient, facultyEmail, facultyPassword, "faculty"),
    signIn(adminClient, adminEmail, adminPassword, "admin"),
  ]);

  if (!studentToken || !facultyToken || !adminToken) {
    console.error("Cannot continue without active student, faculty, and admin accounts.");
    process.exit(1);
  }

  const runTag = `doc-flow-${Date.now()}`;
  const pdfV1Bytes = buildTestPdfBytes([
    "1. Attendance Policy",
    `Under policy ${runTag}, minimum attendance required is 85 percent per semester.`,
    "Up to 10 percent shortage may be condoned on medical grounds.",
  ]);

  const docId = crypto.randomUUID();
  const v1Id = crypto.randomUUID();
  const v1Path = `${docId}/${v1Id}-v1.pdf`;

  const { error: uploadErr } = await adminClient.storage
    .from("documents")
    .upload(v1Path, pdfV1Bytes, { contentType: "application/pdf" });
  if (!uploadErr) createdStoragePaths.add(v1Path);
  check("admin uploads PDF to private bucket documents", !uploadErr, uploadErr?.message);

  const { data: docRow, error: docErr } = await adminClient
    .from("documents")
    .insert({
      id: docId,
      title: `Flow Test Policy ${runTag}`,
      category: "policies",
      description: "Automated document flow verification",
    })
    .select("id")
    .single();
  if (docRow?.id) createdDocIds.add(docRow.id);

  const { data: v1Row, error: v1Err } = await adminClient
    .from("document_versions")
    .insert({
      id: v1Id,
      document_id: docId,
      version_label: "v1.0",
      file_path: v1Path,
      size_bytes: pdfV1Bytes.length,
    })
    .select("*")
    .single();
  if (v1Row?.id) createdVersionIds.add(v1Row.id);

  check(
    "admin creates draft document and version",
    !docErr && !v1Err && v1Row?.status === "draft",
    docErr?.message || v1Err?.message
  );

  // Non-admins and unauthenticated callers cannot invoke process-document
  const [anonProc, studentProc, facultyProc] = await Promise.all([
    callProcessDocument(null, v1Id),
    callProcessDocument(studentToken, v1Id),
    callProcessDocument(facultyToken, v1Id),
  ]);
  check(
    "unauthenticated, student, and faculty callers cannot call process-document",
    anonProc.status === 401 &&
      studentProc.status === 403 &&
      facultyProc.status === 403,
    `statuses: anon=${anonProc.status}, student=${studentProc.status}, faculty=${facultyProc.status}`
  );

  // Admin calls process-document -> extracts, embeds, and marks pending_approval
  const adminProcV1 = await callProcessDocument(adminToken, v1Id);
  check(
    "admin process-document sets pending_approval with pages and chunks",
    adminProcV1.status === 200 &&
      adminProcV1.json?.version?.status === "pending_approval" &&
      Number(adminProcV1.json?.pageCount) === 1 &&
      Number(adminProcV1.json?.chunkCount) >= 1,
    `status=${adminProcV1.status} error=${adminProcV1.json?.error || ""}`
  );

  // Pending document remains hidden from student
  const { data: studentDocsBefore } = await studentClient
    .from("documents")
    .select("id")
    .eq("id", docId);
  check(
    "pending_approval document remains hidden from student before approval",
    Array.isArray(studentDocsBefore) && studentDocsBefore.length === 0
  );

  // Admin approves v1 -> student can now read document & chunks, still not storage
  const { data: approvedV1, error: approveErr } = await adminClient.rpc(
    "approve_document_version",
    { p_version_id: v1Id }
  );
  const { data: studentDocsAfter } = await studentClient
    .from("documents")
    .select("id")
    .eq("id", docId);
  const { data: studentChunksAfter } = await studentClient
    .from("document_chunks")
    .select("id")
    .eq("version_id", v1Id);
  const { error: studentStorageDownloadErr } = await studentClient.storage
    .from("documents")
    .download(v1Path);

  check(
    "approve_document_version exposes document and chunks to student while keeping storage private",
    !approveErr &&
      approvedV1?.status === "approved" &&
      studentDocsAfter?.length === 1 &&
      (studentChunksAfter?.length ?? 0) >= 1 &&
      Boolean(studentStorageDownloadErr),
    approveErr?.message
  );

  // Admin uploads & processes v2 -> approving v2 archives v1
  const v2Id = crypto.randomUUID();
  const v2Path = `${docId}/${v2Id}-v2.pdf`;
  const pdfV2Bytes = buildTestPdfBytes([
    "1. Updated Attendance Policy",
    `Under policy ${runTag} v2, minimum attendance required is 80 percent.`,
  ]);
  await adminClient.storage
    .from("documents")
    .upload(v2Path, pdfV2Bytes, { contentType: "application/pdf" });
  createdStoragePaths.add(v2Path);

  await adminClient.from("document_versions").insert({
    id: v2Id,
    document_id: docId,
    version_label: "v2.0",
    file_path: v2Path,
    size_bytes: pdfV2Bytes.length,
  });
  createdVersionIds.add(v2Id);

  const adminProcV2 = await callProcessDocument(adminToken, v2Id);
  const { data: approvedV2, error: approveV2Err } = await adminClient.rpc(
    "approve_document_version",
    { p_version_id: v2Id }
  );
  const { data: reloadedV1 } = await adminClient
    .from("document_versions")
    .select("status")
    .eq("id", v1Id)
    .single();

  check(
    "approving v2 after process-document archives v1 automatically",
    adminProcV2.status === 200 &&
      !approveV2Err &&
      approvedV2?.status === "approved" &&
      reloadedV1?.status === "archived",
    approveV2Err?.message || adminProcV2.json?.error
  );
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
