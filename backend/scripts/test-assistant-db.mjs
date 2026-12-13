import { createClient } from "@supabase/supabase-js";

const url = (
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL
)?.trim();
const anonKey = (
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
)?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

const studentEmail = process.env.TEST_STUDENT_EMAIL?.trim();
const studentPassword = process.env.TEST_STUDENT_PASSWORD;
const facultyEmail = process.env.TEST_FACULTY_EMAIL?.trim();
const facultyPassword = process.env.TEST_FACULTY_PASSWORD;
const adminEmail = process.env.TEST_ADMIN_EMAIL?.trim();
const adminPassword = process.env.TEST_ADMIN_PASSWORD;

const missing = [
  !url && "NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)",
  !anonKey && "NEXT_PUBLIC_SUPABASE_ANON_KEY (or SUPABASE_ANON_KEY)",
  !serviceRoleKey && "SUPABASE_SERVICE_ROLE_KEY (in backend/.env.local)",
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

let healthUrl;
try {
  healthUrl = new URL("/auth/v1/health", url);
} catch {
  console.error(
    "Invalid Supabase URL format (expected https://<project-ref>.supabase.co)."
  );
  process.exit(1);
}

try {
  await fetch(healthUrl, {
    headers: { apikey: anonKey },
    signal: AbortSignal.timeout(10000),
  });
} catch (err) {
  const cause = err && typeof err === "object" && "cause" in err ? err.cause : null;
  const code =
    (cause && typeof cause === "object" && "code" in cause && cause.code) ||
    (err && typeof err === "object" && "name" in err && err.name) ||
    "UNKNOWN";
  const detail =
    (cause && typeof cause === "object" && "message" in cause && cause.message) ||
    (err instanceof Error ? err.message : String(err));

  console.error(
    `Cannot reach Supabase Auth (${String(code)}: ${String(detail)}). Check internet/VPN/DNS, verify the project is active in Supabase Dashboard, or try $env:NODE_OPTIONS="--dns-result-order=ipv4first".`
  );
  process.exit(1);
}

const makeAnonClient = () =>
  createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const anonClient = makeAnonClient();
const studentClient = makeAnonClient();
const facultyClient = makeAnonClient();
const adminClient = makeAnonClient();
const serviceClient = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let failures = 0;
const createdDocIds = new Set();
const createdStoragePaths = new Set();
const createdSessionIds = new Set();
const createdUsageKeys = [];

const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? ` (${detail})` : ""}`);
  if (!ok) failures++;
};

async function signInAndLoadProfile(client, email, password, expectedRole) {
  const { data: authData, error: signInError } =
    await client.auth.signInWithPassword({ email, password });

  if (signInError || !authData.user) {
    check(
      `${expectedRole} signs in`,
      false,
      signInError?.message || "no user returned"
    );
    return null;
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("id, role, status")
    .eq("id", authData.user.id)
    .single();

  const valid =
    !profileError &&
    profile?.role === expectedRole &&
    profile?.status === "active";

  check(
    `${expectedRole} account is active ${expectedRole}`,
    valid,
    profileError?.message || `got role=${profile?.role}, status=${profile?.status}`
  );
  return profile ?? null;
}

function makeBasisVector1536(axisIndex) {
  const vec = new Array(1536).fill(0);
  vec[axisIndex] = 1;
  return JSON.stringify(vec);
}

async function cleanup() {
  for (const sessionId of [...createdSessionIds]) {
    await serviceClient.from("chat_sessions").delete().eq("id", sessionId);
  }
  for (const usage of createdUsageKeys) {
    await serviceClient
      .from("ai_usage")
      .delete()
      .eq("user_id", usage.userId)
      .eq("day", usage.day);
  }
  for (const docId of [...createdDocIds]) {
    await serviceClient.from("documents").delete().eq("id", docId);
  }
  if (createdStoragePaths.size > 0) {
    await serviceClient.storage
      .from("documents")
      .remove([...createdStoragePaths]);
  }
}

try {
  const [studentProfile, facultyProfile, adminProfile] = await Promise.all([
    signInAndLoadProfile(studentClient, studentEmail, studentPassword, "student"),
    signInAndLoadProfile(facultyClient, facultyEmail, facultyPassword, "faculty"),
    signInAndLoadProfile(adminClient, adminEmail, adminPassword, "admin"),
  ]);

  if (!studentProfile || !facultyProfile || !adminProfile) {
    console.error(
      "Cannot continue without active student, faculty, and admin test accounts."
    );
    process.exit(1);
  }

  const runTag = `m4-db-${Date.now()}`;
  const vecV1 = makeBasisVector1536(0);
  const vecV2 = makeBasisVector1536(1);
  const fakePdfBytes = new TextEncoder().encode("%PDF-1.4\n% DB RLS test\n");

  // 1. Visitor (anon) is blocked on every Module 4 table, RPC, and storage bucket
  const [
    anonDocs,
    anonVersions,
    anonChunks,
    anonSessions,
    anonMessages,
    anonSources,
    anonFeedback,
    anonUsage,
    anonRpc,
    anonStorage,
  ] = await Promise.all([
    anonClient.from("documents").select("id"),
    anonClient.from("document_versions").select("id"),
    anonClient.from("document_chunks").select("id"),
    anonClient.from("chat_sessions").select("id"),
    anonClient.from("chat_messages").select("id"),
    anonClient.from("message_sources").select("id"),
    anonClient.from("answer_feedback").select("id"),
    anonClient.from("ai_usage").select("user_id"),
    anonClient.rpc("match_chunks", {
      query_embedding: vecV1,
      k: 5,
      threshold: 0.45,
    }),
    anonClient.storage.from("documents").list(),
  ]);

  const anonBlocked =
    Boolean(anonDocs.error) &&
    Boolean(anonVersions.error) &&
    Boolean(anonChunks.error) &&
    Boolean(anonSessions.error) &&
    Boolean(anonMessages.error) &&
    Boolean(anonSources.error) &&
    Boolean(anonFeedback.error) &&
    Boolean(anonUsage.error) &&
    Boolean(anonRpc.error) &&
    (Boolean(anonStorage.error) || (anonStorage.data ?? []).length === 0);

  check("visitor (anon) is blocked across all Module 4 tables, match_chunks, and storage", anonBlocked);

  // 2. Student and faculty cannot insert documents, versions, chunks, or upload to storage
  const deniedPath = `denied-${runTag}/test.pdf`;
  const { error: studentDocInsertErr } = await studentClient
    .from("documents")
    .insert({ title: `Student Doc ${runTag}`, category: "regulations" });
  const { error: facultyDocInsertErr } = await facultyClient
    .from("documents")
    .insert({ title: `Faculty Doc ${runTag}`, category: "policies" });
  const { error: studentStorageUploadErr } = await studentClient.storage
    .from("documents")
    .upload(deniedPath, fakePdfBytes, { contentType: "application/pdf" });
  const { error: facultyStorageUploadErr } = await facultyClient.storage
    .from("documents")
    .upload(deniedPath, fakePdfBytes, { contentType: "application/pdf" });

  check(
    "student and faculty cannot insert documents or upload to private documents bucket",
    Boolean(studentDocInsertErr) &&
      Boolean(facultyDocInsertErr) &&
      Boolean(studentStorageUploadErr) &&
      Boolean(facultyStorageUploadErr)
  );

  // 3. Admin creates document and uploads PDF to private bucket "documents"
  const { data: docRow, error: adminDocInsertErr } = await adminClient
    .from("documents")
    .insert({
      title: `Academic Regulations ${runTag}`,
      category: "regulations",
      description: "Module 4 DB security verification document",
    })
    .select("id")
    .single();

  if (docRow?.id) createdDocIds.add(docRow.id);

  check(
    "admin can insert documents metadata row",
    !adminDocInsertErr && Boolean(docRow?.id),
    adminDocInsertErr?.message
  );

  if (!docRow?.id) {
    throw new Error("Aborting remaining DB checks: failed to create test document.");
  }

  const v1Path = `${docRow.id}/v1-${runTag}.pdf`;
  const { error: adminUploadErr } = await adminClient.storage
    .from("documents")
    .upload(v1Path, fakePdfBytes, { contentType: "application/pdf" });
  if (!adminUploadErr) createdStoragePaths.add(v1Path);

  check(
    "admin can upload PDF to private bucket documents",
    !adminUploadErr,
    adminUploadErr?.message
  );

  // Student cannot insert version; client (even admin) cannot insert version directly with status='approved'
  const { error: studentVerInsertErr } = await studentClient
    .from("document_versions")
    .insert({
      document_id: docRow.id,
      version_label: "v-student",
      file_path: deniedPath,
      size_bytes: fakePdfBytes.length,
    });
  const { error: adminApprovedInsertErr } = await adminClient
    .from("document_versions")
    .insert({
      document_id: docRow.id,
      version_label: "v-bypass",
      status: "approved",
      file_path: `${docRow.id}/bypass-${runTag}.pdf`,
      size_bytes: fakePdfBytes.length,
    });

  check(
    "student cannot insert document_versions and client cannot insert status=approved",
    Boolean(studentVerInsertErr) && Boolean(adminApprovedInsertErr)
  );

  // Admin inserts draft v1, draft/pending/rejected sibling versions
  const { data: v1Row, error: v1InsertErr } = await adminClient
    .from("document_versions")
    .insert({
      document_id: docRow.id,
      version_label: "v1.0",
      file_path: v1Path,
      size_bytes: fakePdfBytes.length,
    })
    .select("*")
    .single();

  const { data: vRejectedRow, error: vRejInsertErr } = await adminClient
    .from("document_versions")
    .insert({
      document_id: docRow.id,
      version_label: "v0.9-rej",
      file_path: `${docRow.id}/v0.9-${runTag}.pdf`,
      size_bytes: fakePdfBytes.length,
    })
    .select("*")
    .single();

  check(
    "admin insert creates document_versions in draft status",
    !v1InsertErr &&
      !vRejInsertErr &&
      v1Row?.status === "draft" &&
      vRejectedRow?.status === "draft",
    v1InsertErr?.message || vRejInsertErr?.message
  );

  if (!v1Row?.id || !vRejectedRow?.id) {
    throw new Error("Aborting remaining DB checks: failed to create test versions.");
  }

  // Direct status update by client (even admin) must fail
  const { error: directApproveErr } = await adminClient
    .from("document_versions")
    .update({ status: "approved" })
    .eq("id", v1Row.id);
  check(
    "client cannot directly update document_versions.status to approved",
    Boolean(directApproveErr)
  );

  // Nobody (student, faculty, or admin) can insert document_chunks from client
  const { error: studentChunkInsertErr } = await studentClient
    .from("document_chunks")
    .insert({
      version_id: v1Row.id,
      chunk_index: 0,
      page_number: 1,
      heading: "Unauthorized",
      content: "Student chunk",
      embedding: vecV1,
    });
  const { error: adminChunkInsertErr } = await adminClient
    .from("document_chunks")
    .insert({
      version_id: v1Row.id,
      chunk_index: 0,
      page_number: 1,
      heading: "Unauthorized",
      content: "Admin client chunk",
      embedding: vecV1,
    });

  check(
    "no client role (including admin) can write to document_chunks directly",
    Boolean(studentChunkInsertErr) && Boolean(adminChunkInsertErr)
  );

  // Service role simulates process-document writing chunks and moving v1 -> pending_approval
  const { data: v1Chunk, error: serviceChunkErr } = await serviceClient
    .from("document_chunks")
    .insert({
      version_id: v1Row.id,
      chunk_index: 0,
      page_number: 1,
      heading: "Attendance Rule",
      content: "Students must maintain 85 percent attendance.",
      embedding: vecV1,
    })
    .select("id")
    .single();

  const { data: rejChunk } = await serviceClient
    .from("document_chunks")
    .insert({
      version_id: vRejectedRow.id,
      chunk_index: 0,
      page_number: 1,
      heading: "Old Rule",
      content: "Superseded draft rule.",
      embedding: vecV1,
    })
    .select("id")
    .single();

  await serviceClient
    .from("document_versions")
    .update({ page_count: 1, status: "pending_approval" })
    .eq("id", v1Row.id);
  await serviceClient
    .from("document_versions")
    .update({ page_count: 1, status: "pending_approval" })
    .eq("id", vRejectedRow.id);

  check(
    "service credential populates document_chunks and pending_approval",
    !serviceChunkErr && Boolean(v1Chunk?.id) && Boolean(rejChunk?.id),
    serviceChunkErr?.message
  );

  if (!v1Chunk?.id || !rejChunk?.id) {
    throw new Error("Aborting remaining DB checks: failed to seed service chunks.");
  }

  // Reject vRejectedRow cleanly via admin RPC
  const { data: rejectedResult, error: rejectRpcErr } = await adminClient.rpc(
    "reject_document_version",
    { p_version_id: vRejectedRow.id, p_reason: "Superseded by v1.0" }
  );
  check(
    "admin can reject pending_approval version via reject_document_version",
    !rejectRpcErr && rejectedResult?.status === "rejected",
    rejectRpcErr?.message
  );

  // Also test draft visibility using a separate draft version
  const { data: vDraftRow } = await adminClient
    .from("document_versions")
    .insert({
      document_id: docRow.id,
      version_label: "v0.1-draft",
      file_path: `${docRow.id}/draft-${runTag}.pdf`,
      size_bytes: fakePdfBytes.length,
    })
    .select("id")
    .single();
  const { data: draftChunk } = await serviceClient
    .from("document_chunks")
    .insert({
      version_id: vDraftRow.id,
      chunk_index: 0,
      page_number: 1,
      heading: "Draft Rule",
      content: "Unpublished draft content.",
      embedding: vecV1,
    })
    .select("id")
    .single();

  if (!vDraftRow?.id || !draftChunk?.id) {
    throw new Error("Aborting remaining DB checks: failed to seed draft test chunk.");
  }

  // 4. Student cannot read draft, pending_approval, or rejected versions or their chunks, or call approve
  const [
    studentDocsBefore,
    studentVersBefore,
    studentChunksBefore,
    studentMatchBefore,
    adminMatchBefore,
    studentApproveErrRes,
    facultyApproveErrRes,
  ] = await Promise.all([
    studentClient.from("documents").select("id").eq("id", docRow.id),
    studentClient
      .from("document_versions")
      .select("id")
      .in("id", [v1Row.id, vRejectedRow.id, vDraftRow.id]),
    studentClient
      .from("document_chunks")
      .select("id")
      .in("id", [v1Chunk.id, rejChunk.id, draftChunk.id]),
    studentClient.rpc("match_chunks", {
      query_embedding: vecV1,
      k: 5,
      threshold: 0.45,
    }),
    adminClient.rpc("match_chunks", {
      query_embedding: vecV1,
      k: 5,
      threshold: 0.45,
    }),
    studentClient.rpc("approve_document_version", { p_version_id: v1Row.id }),
    facultyClient.rpc("approve_document_version", { p_version_id: v1Row.id }),
  ]);

  const unapprovedMatchLeaked = [...(studentMatchBefore.data ?? []), ...(adminMatchBefore.data ?? [])].some(
    (r) => [v1Row.id, vRejectedRow.id, vDraftRow.id].includes(r.version_id)
  );

  check(
    "student cannot read unapproved docs, draft/pending/rejected versions or chunks, and cannot approve",
    studentDocsBefore.data?.length === 0 &&
      studentVersBefore.data?.length === 0 &&
      studentChunksBefore.data?.length === 0 &&
      !unapprovedMatchLeaked &&
      Boolean(studentApproveErrRes.error) &&
      Boolean(facultyApproveErrRes.error)
  );

  // 5. Approve v1 -> readable by students/faculty via DB + match_chunks, but NOT storage bucket
  const { data: approvedV1, error: approveV1Err } = await adminClient.rpc(
    "approve_document_version",
    { p_version_id: v1Row.id }
  );
  check(
    "admin approves v1 via approve_document_version",
    !approveV1Err && approvedV1?.status === "approved",
    approveV1Err?.message
  );

  const [
    studentDocAfterV1,
    facultyVerAfterV1,
    studentChunkAfterV1,
    studentMatchV1,
    studentDownloadErrRes,
  ] = await Promise.all([
    studentClient.from("documents").select("id").eq("id", docRow.id),
    facultyClient.from("document_versions").select("id, status").eq("id", v1Row.id),
    studentClient.from("document_chunks").select("id").eq("version_id", v1Row.id),
    studentClient.rpc("match_chunks", {
      query_embedding: vecV1,
      k: 5,
      threshold: 0.45,
    }),
    studentClient.storage.from("documents").download(v1Path),
  ]);

  check(
    "approved version metadata, chunks, and match_chunks are readable while storage remains admin-only",
    studentDocAfterV1.data?.length === 1 &&
      facultyVerAfterV1.data?.length === 1 &&
      studentChunkAfterV1.data?.length === 1 &&
      (studentMatchV1.data ?? []).some((r) => r.version_id === v1Row.id) &&
      Boolean(studentDownloadErrRes.error)
  );

  // 6. Approving v2 archives v1 automatically, and archived v1 never appears in match_chunks
  const v2Path = `${docRow.id}/v2-${runTag}.pdf`;
  await adminClient.storage
    .from("documents")
    .upload(v2Path, fakePdfBytes, { contentType: "application/pdf" });
  createdStoragePaths.add(v2Path);

  const { data: v2Row } = await adminClient
    .from("document_versions")
    .insert({
      document_id: docRow.id,
      version_label: "v2.0",
      file_path: v2Path,
      size_bytes: fakePdfBytes.length,
    })
    .select("*")
    .single();

  const { data: v2Chunk } = await serviceClient
    .from("document_chunks")
    .insert({
      version_id: v2Row.id,
      chunk_index: 0,
      page_number: 1,
      heading: "Updated Rule",
      content: "Updated attendance rule v2.",
      embedding: vecV2,
    })
    .select("id")
    .single();

  await serviceClient
    .from("document_versions")
    .update({ page_count: 1, status: "pending_approval" })
    .eq("id", v2Row.id);

  if (!v2Row?.id || !v2Chunk?.id) {
    throw new Error("Aborting remaining DB checks: failed to create v2 test version/chunk.");
  }

  const { data: approvedV2, error: approveV2Err } = await adminClient.rpc(
    "approve_document_version",
    { p_version_id: v2Row.id }
  );

  const { data: v1Reloaded } = await adminClient
    .from("document_versions")
    .select("status")
    .eq("id", v1Row.id)
    .single();

  const [studentArchivedV1Chunks, matchV1VectorAfterV2, matchV2VectorAfterV2] =
    await Promise.all([
      studentClient.from("document_chunks").select("id").eq("version_id", v1Row.id),
      studentClient.rpc("match_chunks", {
        query_embedding: vecV1,
        k: 5,
        threshold: 0.45,
      }),
      studentClient.rpc("match_chunks", {
        query_embedding: vecV2,
        k: 5,
        threshold: 0.45,
      }),
    ]);

  check(
    "approving v2 archives v1 automatically and match_chunks excludes archived v1",
    !approveV2Err &&
      approvedV2?.status === "approved" &&
      v1Reloaded?.status === "archived" &&
      studentArchivedV1Chunks.data?.length === 0 &&
      !(matchV1VectorAfterV2.data ?? []).some((r) => r.version_id === v1Row.id) &&
      (matchV2VectorAfterV2.data ?? []).some((r) => r.version_id === v2Row.id),
    approveV2Err?.message
  );

  // Archiving v2 removes document visibility for students & faculty immediately
  const { data: archivedV2, error: archiveV2Err } = await adminClient.rpc(
    "archive_document_version",
    { p_version_id: v2Row.id }
  );
  const { data: studentDocsAfterArchive } = await studentClient
    .from("documents")
    .select("id")
    .eq("id", docRow.id);
  const { data: studentMatchAfterArchive } = await studentClient.rpc(
    "match_chunks",
    { query_embedding: vecV2, k: 5, threshold: 0.45 }
  );

  check(
    "archive_document_version hides document and chunks from active users and match_chunks",
    !archiveV2Err &&
      archivedV2?.status === "archived" &&
      studentDocsAfterArchive?.length === 0 &&
      !(studentMatchAfterArchive ?? []).some((r) => r.version_id === v2Row.id)
  );

  // 7. Chat sessions, chat messages, message_sources, answer_feedback, and ai_usage RLS
  const testDay = "2099-12-31";

  const { data: studentSession } = await serviceClient
    .from("chat_sessions")
    .insert({ user_id: studentProfile.id, title: `Student Session ${runTag}` })
    .select("id")
    .single();
  if (studentSession?.id) createdSessionIds.add(studentSession.id);

  const { data: facultySession } = await serviceClient
    .from("chat_sessions")
    .insert({ user_id: facultyProfile.id, title: `Faculty Session ${runTag}` })
    .select("id")
    .single();
  if (facultySession?.id) createdSessionIds.add(facultySession.id);

  if (!studentSession?.id || !facultySession?.id) {
    throw new Error("Aborting chat checks: failed to create test chat sessions.");
  }

  const { data: studentUserMsg } = await serviceClient
    .from("chat_messages")
    .insert({
      session_id: studentSession.id,
      user_id: studentProfile.id,
      role: "user",
      content: "What is the updated attendance rule?",
      answer_status: null,
    })
    .select("id")
    .single();

  const { data: studentAssistantMsg } = await serviceClient
    .from("chat_messages")
    .insert({
      session_id: studentSession.id,
      user_id: studentProfile.id,
      role: "assistant",
      content: "Attendance rule v2 applies [1].",
      answer_status: "answered",
    })
    .select("id")
    .single();

  const { data: facultyAssistantMsg } = await serviceClient
    .from("chat_messages")
    .insert({
      session_id: facultySession.id,
      user_id: facultyProfile.id,
      role: "assistant",
      content: "Faculty-only response [1].",
      answer_status: "answered",
    })
    .select("id")
    .single();

  if (!studentUserMsg?.id || !studentAssistantMsg?.id || !facultyAssistantMsg?.id) {
    throw new Error("Aborting chat checks: failed to seed test chat messages.");
  }

  const { data: studentSourceRow } = await serviceClient
    .from("message_sources")
    .insert({
      message_id: studentAssistantMsg.id,
      chunk_id: v2Chunk.id,
      version_id: v2Row.id,
      rank: 1,
      similarity: 0.91,
    })
    .select("id")
    .single();

  if (!studentSourceRow?.id) {
    throw new Error("Aborting chat checks: failed to seed message_sources.");
  }

  await serviceClient
    .from("ai_usage")
    .upsert({ user_id: studentProfile.id, day: testDay, question_count: 1 });
  createdUsageKeys.push({ userId: studentProfile.id, day: testDay });

  await serviceClient
    .from("ai_usage")
    .upsert({ user_id: facultyProfile.id, day: testDay, question_count: 2 });
  createdUsageKeys.push({ userId: facultyProfile.id, day: testDay });

  // Student reads own chat rows; other users (faculty, admin) cannot read student chats; student cannot read faculty chats
  const [
    studentOwnSession,
    studentOwnMessages,
    studentOwnSources,
    studentOwnUsage,
    studentReadsFacultySession,
    adminReadsStudentSession,
    adminReadsStudentMsgs,
    studentReadsFacultyUsage,
  ] = await Promise.all([
    studentClient.from("chat_sessions").select("id").eq("id", studentSession.id),
    studentClient.from("chat_messages").select("id").eq("session_id", studentSession.id),
    studentClient.from("message_sources").select("id").eq("id", studentSourceRow.id),
    studentClient
      .from("ai_usage")
      .select("question_count")
      .eq("user_id", studentProfile.id)
      .eq("day", testDay),
    studentClient.from("chat_sessions").select("id").eq("id", facultySession.id),
    adminClient.from("chat_sessions").select("id").eq("id", studentSession.id),
    adminClient.from("chat_messages").select("id").eq("session_id", studentSession.id),
    studentClient.from("ai_usage").select("user_id").eq("user_id", facultyProfile.id),
  ]);

  check(
    "chat sessions, messages, sources, and ai_usage are readable only by owner (never other users or admins)",
    studentOwnSession.data?.length === 1 &&
      studentOwnMessages.data?.length === 2 &&
      studentOwnSources.data?.length === 1 &&
      studentOwnUsage.data?.length === 1 &&
      studentReadsFacultySession.data?.length === 0 &&
      adminReadsStudentSession.data?.length === 0 &&
      adminReadsStudentMsgs.data?.length === 0 &&
      studentReadsFacultyUsage.data?.length === 0
  );

  // Student cannot insert into chat_sessions, chat_messages, message_sources, or write ai_usage
  const [
    studentInsertSessionErr,
    studentInsertMsgErr,
    studentInsertSourceErr,
    studentInsertUsageErr,
    studentUpdateUsageErr,
  ] = await Promise.all([
    studentClient
      .from("chat_sessions")
      .insert({ user_id: studentProfile.id, title: "Bypass" }),
    studentClient.from("chat_messages").insert({
      session_id: studentSession.id,
      user_id: studentProfile.id,
      role: "user",
      content: "Bypass",
    }),
    studentClient.from("message_sources").insert({
      message_id: studentAssistantMsg.id,
      chunk_id: v2Chunk.id,
      version_id: v2Row.id,
      rank: 2,
      similarity: 0.8,
    }),
    studentClient.from("ai_usage").insert({
      user_id: studentProfile.id,
      day: "2099-01-01",
      question_count: 0,
    }),
    studentClient
      .from("ai_usage")
      .update({ question_count: 0 })
      .eq("user_id", studentProfile.id)
      .eq("day", testDay),
  ]);

  check(
    "student cannot insert chat sessions, messages, or sources, and cannot write ai_usage",
    Boolean(studentInsertSessionErr.error) &&
      Boolean(studentInsertMsgErr.error) &&
      Boolean(studentInsertSourceErr.error) &&
      Boolean(studentInsertUsageErr.error) &&
      Boolean(studentUpdateUsageErr.error)
  );

  // Feedback: student inserts & updates own feedback on own assistant message, blocked on user message & other users' messages
  const { error: ownFeedbackInsertErr } = await studentClient
    .from("answer_feedback")
    .insert({
      message_id: studentAssistantMsg.id,
      helpful: true,
      comment: "Clear citation",
    });
  const { error: ownFeedbackUpdateErr } = await studentClient
    .from("answer_feedback")
    .update({ helpful: false, comment: "Updated comment" })
    .eq("message_id", studentAssistantMsg.id)
    .eq("user_id", studentProfile.id);
  const { error: feedbackOnUserMsgErr } = await studentClient
    .from("answer_feedback")
    .insert({
      message_id: studentUserMsg.id,
      helpful: true,
    });
  const { error: feedbackOnOtherUserErr } = await studentClient
    .from("answer_feedback")
    .insert({
      message_id: facultyAssistantMsg.id,
      helpful: false,
    });

  check(
    "user can insert and update own answer_feedback on own assistant message only",
    !ownFeedbackInsertErr &&
      !ownFeedbackUpdateErr &&
      Boolean(feedbackOnUserMsgErr) &&
      Boolean(feedbackOnOtherUserErr),
    ownFeedbackInsertErr?.message || ownFeedbackUpdateErr?.message
  );
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
