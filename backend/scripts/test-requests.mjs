import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const key = (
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
  !key && "NEXT_PUBLIC_SUPABASE_ANON_KEY",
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
    "Invalid NEXT_PUBLIC_SUPABASE_URL format in frontend/.env.local (expected https://<project-ref>.supabase.co)."
  );
  process.exit(1);
}

try {
  await fetch(healthUrl, {
    headers: { apikey: key },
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
    `Cannot reach Supabase Auth (${String(code)}: ${String(detail)}). Check internet/VPN/DNS, verify the project is active (not paused) in Supabase Dashboard, or try $env:NODE_OPTIONS="--dns-result-order=ipv4first".`
  );
  process.exit(1);
}

const makeClient = () =>
  createClient(url, key, { auth: { persistSession: false } });

const anonClient = makeClient();
const studentClient = makeClient();
const facultyClient = makeClient();
const adminClient = makeClient();

let failures = 0;
const createdRequestIds = new Set();

const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? ` (${detail})` : ""}`);
  if (!ok) failures++;
};

async function signInAndLoadProfile(client, email, password, expectedRole) {
  const { data: authData, error: signInError } =
    await client.auth.signInWithPassword({ email, password });

  if (signInError || !authData.user) {
    check(`${expectedRole} signs in`, false, signInError?.message || "no user returned");
    return null;
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("id, email, full_name, role, status")
    .eq("id", authData.user.id)
    .single();

  const validRole =
    !profileError &&
    profile?.role === expectedRole &&
    profile?.status === "active";

  check(
    `${expectedRole} signs in with active ${expectedRole} profile`,
    validRole,
    profileError?.message || `got role=${profile?.role}, status=${profile?.status}`
  );

  return profile ?? null;
}

async function cleanup() {
  if (createdRequestIds.size === 0) return;

  // Resolve any lingering test tickets cleanly (requests/history cannot be deleted by authenticated)
  await adminClient
    .from("service_requests")
    .update({ status: "resolved" })
    .in("id", [...createdRequestIds]);
}

let studentProfile = null;
let facultyProfile = null;
let adminProfile = null;

try {
  [studentProfile, facultyProfile, adminProfile] = await Promise.all([
    signInAndLoadProfile(studentClient, studentEmail, studentPassword, "student"),
    signInAndLoadProfile(facultyClient, facultyEmail, facultyPassword, "faculty"),
    signInAndLoadProfile(adminClient, adminEmail, adminPassword, "admin"),
  ]);

  if (!studentProfile || !facultyProfile || !adminProfile) {
    console.error("Cannot continue without active student, faculty, and admin test accounts.");
    process.exit(1);
  }

  const tag = `sr-test-${Date.now()}`;

  // 1. Visitor (anon) access is blocked across all 3 tables
  const { data: anonReqs, error: anonReqsErr } = await anonClient
    .from("service_requests")
    .select("id");
  check(
    "visitor cannot read service_requests",
    Boolean(anonReqsErr) || !anonReqs || anonReqs.length === 0
  );

  const { data: anonComments, error: anonCommentsErr } = await anonClient
    .from("request_comments")
    .select("id");
  check(
    "visitor cannot read request_comments",
    Boolean(anonCommentsErr) || !anonComments || anonComments.length === 0
  );

  const { data: anonHistory, error: anonHistoryErr } = await anonClient
    .from("request_status_history")
    .select("id");
  check(
    "visitor cannot read request_status_history",
    Boolean(anonHistoryErr) || !anonHistory || anonHistory.length === 0
  );

  // 2. Student creates request attempting to spoof reference_number, status, assignee, requester
  const { data: studentReq, error: studentCreateErr } = await studentClient
    .from("service_requests")
    .insert({
      title: `Projector issue ${tag}`,
      description: "Projector HDMI input shows no signal.",
      category: "it",
      priority: "high",
      reference_number: "SR-999999",
      status: "resolved",
      requester_id: adminProfile.id,
      requester_name: "Spoofed Requester",
      assignee_id: facultyProfile.id,
      assignee_name: "Spoofed Assignee",
    })
    .select(
      "id, reference_number, title, status, priority, requester_id, requester_name, assignee_id, assignee_name, resolved_at"
    )
    .single();

  if (studentReq?.id) createdRequestIds.add(studentReq.id);
  check(
    "student can submit a service request",
    !studentCreateErr && Boolean(studentReq?.id),
    studentCreateErr?.message
  );
  check(
    "reference number is generated by database and cannot be set by client",
    Boolean(studentReq) &&
      /^SR-\d{6,}$/.test(studentReq.reference_number) &&
      studentReq.reference_number !== "SR-999999",
    studentReq?.reference_number
  );
  check(
    "insert forces status='submitted', assignee_id=null, and real requester_id",
    Boolean(studentReq) &&
      studentReq.status === "submitted" &&
      studentReq.assignee_id === null &&
      studentReq.assignee_name === null &&
      studentReq.resolved_at === null &&
      studentReq.requester_id === studentProfile.id
  );

  // Verify initial status history row was created automatically
  const { data: initialHistory, error: initHistErr } = studentReq
    ? await studentClient
        .from("request_status_history")
        .select("id, from_status, to_status")
        .eq("request_id", studentReq.id)
    : { data: null, error: null };
  check(
    "initial status history entry is written automatically on insert",
    !initHistErr &&
      Array.isArray(initialHistory) &&
      initialHistory.length === 1 &&
      initialHistory[0].from_status === null &&
      initialHistory[0].to_status === "submitted"
  );

  // 3. Admin creates an unassigned private/internal request; student and unassigned faculty cannot see it
  const { data: adminReq, error: adminCreateErr } = await adminClient
    .from("service_requests")
    .insert({
      title: `Server room audit ${tag}`,
      description: "Verify backup UPS battery temperature.",
      category: "facilities",
      priority: "normal",
    })
    .select("id, requester_id, assignee_id")
    .single();
  if (adminReq?.id) createdRequestIds.add(adminReq.id);
  check(
    "admin can submit a service request",
    !adminCreateErr && Boolean(adminReq?.id),
    adminCreateErr?.message
  );

  if (adminReq) {
    const { data: studentSeesAdminReq } = await studentClient
      .from("service_requests")
      .select("id")
      .eq("id", adminReq.id)
      .maybeSingle();
    check(
      "student cannot read another user's request",
      !studentSeesAdminReq
    );

    const { data: facultySeesUnassigned } = await facultyClient
      .from("service_requests")
      .select("id")
      .eq("id", adminReq.id)
      .maybeSingle();
    check(
      "unassigned faculty cannot read someone else's request",
      !facultySeesUnassigned
    );

    const { data: studentBadComment, error: studentBadCommentErr } =
      await studentClient
        .from("request_comments")
        .insert({
          request_id: adminReq.id,
          body: "Trying to comment on invisible request.",
        })
        .select("id")
        .maybeSingle();
    check(
      "student cannot comment on a request they cannot see",
      Boolean(studentBadCommentErr) && !studentBadComment
    );
  }

  // 4. Student cannot edit request, change status, or change assignee
  if (studentReq) {
    const { data: studentEditTitleRow, error: studentEditTitleErr } =
      await studentClient
        .from("service_requests")
        .update({ title: "Modified after submit" })
        .eq("id", studentReq.id)
        .select("id")
        .maybeSingle();
    check(
      "requester cannot edit a request after submitting",
      Boolean(studentEditTitleErr) || !studentEditTitleRow
    );

    const { data: studentStatusRow, error: studentStatusErr } =
      await studentClient
        .from("service_requests")
        .update({ status: "resolved", assignee_id: facultyProfile.id })
        .eq("id", studentReq.id)
        .select("id")
        .maybeSingle();
    check(
      "student cannot change status or assignee",
      Boolean(studentStatusErr) || !studentStatusRow
    );

    // 5. Direct writes to request_status_history are blocked for all users
    const { error: studentHistWriteErr } = await studentClient
      .from("request_status_history")
      .insert({
        request_id: studentReq.id,
        from_status: "submitted",
        to_status: "resolved",
      });
    check(
      "student cannot write status history directly",
      Boolean(studentHistWriteErr)
    );

    const { error: adminHistWriteErr } = await adminClient
      .from("request_status_history")
      .insert({
        request_id: studentReq.id,
        from_status: "submitted",
        to_status: "resolved",
      });
    check(
      "admin cannot write status history directly either (trigger-only)",
      Boolean(adminHistWriteErr)
    );

    // 6. Admin assignee validation & triage workflow
    const { error: assignStudentErr } = await adminClient
      .from("service_requests")
      .update({ assignee_id: studentProfile.id })
      .eq("id", studentReq.id);
    check(
      "assigning a student as assignee is rejected",
      Boolean(assignStudentErr) &&
        assignStudentErr.message.toLowerCase().includes("active faculty or admin"),
      assignStudentErr?.message
    );

    const { data: assignedRow, error: assignFacultyErr } = await adminClient
      .from("service_requests")
      .update({ assignee_id: facultyProfile.id, status: "in_progress" })
      .eq("id", studentReq.id)
      .select("id, assignee_id, assignee_name, status, resolved_at")
      .maybeSingle();
    check(
      "admin can assign faculty and update status",
      !assignFacultyErr &&
        assignedRow?.assignee_id === facultyProfile.id &&
        assignedRow?.status === "in_progress" &&
        assignedRow?.resolved_at === null,
      assignFacultyErr?.message
    );

    // Faculty sees assigned request now, but cannot change its status/assignee/priority
    const { data: facultySeesAssigned } = await facultyClient
      .from("service_requests")
      .select("id")
      .eq("id", studentReq.id)
      .maybeSingle();
    check(
      "assignee sees assigned request",
      facultySeesAssigned?.id === studentReq.id
    );

    const { data: facultyUpdateStatusRow, error: facultyUpdateStatusErr } =
      await facultyClient
        .from("service_requests")
        .update({ status: "resolved" })
        .eq("id", studentReq.id)
        .select("id")
        .maybeSingle();
    check(
      "assignee (faculty) cannot change request status",
      Boolean(facultyUpdateStatusErr) || !facultyUpdateStatusRow
    );

    // Admin transitions to resolved and resolves resolved_at + history
    const { data: resolvedRow, error: resolveErr } = await adminClient
      .from("service_requests")
      .update({ status: "resolved" })
      .eq("id", studentReq.id)
      .select("id, status, resolved_at")
      .maybeSingle();
    check(
      "admin can resolve request and DB sets resolved_at",
      !resolveErr &&
        resolvedRow?.status === "resolved" &&
        Boolean(resolvedRow?.resolved_at),
      resolveErr?.message
    );

    const { error: backToSubmittedErr } = await adminClient
      .from("service_requests")
      .update({ status: "submitted" })
      .eq("id", studentReq.id);
    check(
      "triaged request cannot move back to submitted",
      Boolean(backToSubmittedErr)
    );

    const { data: updatedHistory } = await facultyClient
      .from("request_status_history")
      .select("id, from_status, to_status")
      .eq("request_id", studentReq.id)
      .order("created_at", { ascending: true });
    check(
      "assignee reads status history recorded by triggers",
      Array.isArray(updatedHistory) && updatedHistory.length === 3
    );

    if (updatedHistory && updatedHistory[0]) {
      const { error: histDeleteErr } = await adminClient
        .from("request_status_history")
        .delete()
        .eq("id", updatedHistory[0].id);
      check(
        "status history is append-only (cannot be deleted)",
        Boolean(histDeleteErr)
      );
    }

    // 7. Comments: requester, assignee, and admin post; immutable afterward
    const { data: studentComment, error: studentCommentErr } = await studentClient
      .from("request_comments")
      .insert({
        request_id: studentReq.id,
        body: "Happens on HDMI port 2.",
        author_id: adminProfile.id,
        author_name: "Spoofed",
      })
      .select("id, author_id, author_role")
      .single();
    check(
      "requester can comment and trigger enforces real author",
      !studentCommentErr &&
        studentComment?.author_id === studentProfile.id &&
        studentComment?.author_role === "student",
      studentCommentErr?.message
    );

    const { data: facultyComment, error: facultyCommentErr } = await facultyClient
      .from("request_comments")
      .insert({
        request_id: studentReq.id,
        body: "Replaced adapter cable; testing now.",
      })
      .select("id, author_id, author_role")
      .single();
    check(
      "assignee (faculty) can comment on assigned request",
      !facultyCommentErr &&
        facultyComment?.author_id === facultyProfile.id &&
        facultyComment?.author_role === "faculty",
      facultyCommentErr?.message
    );

    const { data: adminComment, error: adminCommentErr } = await adminClient
      .from("request_comments")
      .insert({
        request_id: studentReq.id,
        body: "Confirmed resolved with department lab.",
      })
      .select("id")
      .single();
    check(
      "admin can comment on any request",
      !adminCommentErr && Boolean(adminComment?.id),
      adminCommentErr?.message
    );

    if (studentComment) {
      const { data: editCommentRow, error: editCommentErr } = await studentClient
        .from("request_comments")
        .update({ body: "Edited comment" })
        .eq("id", studentComment.id)
        .select("id")
        .maybeSingle();
      check(
        "comments cannot be edited",
        Boolean(editCommentErr) || !editCommentRow
      );

      const { error: deleteCommentErr } = await adminClient
        .from("request_comments")
        .delete()
        .eq("id", studentComment.id);
      check(
        "comments cannot be deleted (even by admin)",
        Boolean(deleteCommentErr)
      );
    }
  }
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
