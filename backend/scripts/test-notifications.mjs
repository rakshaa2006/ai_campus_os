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
const createdAnnouncementIds = new Set();
const createdEventIds = new Set();
const createdRequestIds = new Set();
const createdLostItemIds = new Set();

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
  if (createdAnnouncementIds.size > 0) {
    await adminClient
      .from("announcements")
      .delete()
      .in("id", [...createdAnnouncementIds]);
  }
  if (createdEventIds.size > 0) {
    await adminClient
      .from("events")
      .update({ status: "cancelled" })
      .in("id", [...createdEventIds]);
  }
  if (createdRequestIds.size > 0) {
    await adminClient
      .from("service_requests")
      .update({ status: "resolved" })
      .in("id", [...createdRequestIds]);
  }
  if (createdLostItemIds.size > 0) {
    await adminClient
      .from("lost_items")
      .update({ status: "removed" })
      .in("id", [...createdLostItemIds]);
  }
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

  const nowMs = Date.now();
  const tag = `notif-test-${nowMs}`;

  // 1. Visitor (anon) and direct writes blocked
  const { data: anonRows, error: anonErr } = await anonClient
    .from("notifications")
    .select("id");
  check(
    "visitor cannot read notifications",
    Boolean(anonErr) || !anonRows || anonRows.length === 0
  );

  const { error: studentInsertErr } = await studentClient
    .from("notifications")
    .insert({
      user_id: studentProfile.id,
      type: "system",
      title: "Spoofed notification",
      body: "Students cannot insert notifications.",
      link: "/dashboard",
    });
  check(
    "student cannot create a notification directly",
    Boolean(studentInsertErr)
  );

  const { error: adminInsertErr } = await adminClient
    .from("notifications")
    .insert({
      user_id: studentProfile.id,
      type: "system",
      title: "Spoofed admin insert",
      body: "Only triggers create notifications.",
      link: "/dashboard",
    });
  check(
    "authenticated admin cannot insert a notification directly (trigger-only)",
    Boolean(adminInsertErr)
  );

  // 2. Trigger 1: New announcement -> audience only
  const { data: generalAnn, error: genAnnErr } = await facultyClient
    .from("announcements")
    .insert({
      title: `General Notice ${tag}`,
      body: "Campus shuttle runs on holiday schedule.",
      category: "campus",
      audience_type: "all",
    })
    .select("id")
    .single();
  if (genAnnErr || !generalAnn?.id) {
    check("faculty creates general announcement", false, genAnnErr?.message);
    process.exit(1);
  }
  createdAnnouncementIds.add(generalAnn.id);

  const expectedAnnLink = `/announcements/${generalAnn.id}`;

  const { data: studentGenNotifs } = await studentClient
    .from("notifications")
    .select("id, user_id, type, title, link, is_read")
    .eq("link", expectedAnnLink);
  check(
    "student receives notification for 'all' announcement",
    Array.isArray(studentGenNotifs) &&
      studentGenNotifs.length === 1 &&
      studentGenNotifs[0].user_id === studentProfile.id &&
      studentGenNotifs[0].type === "announcement" &&
      studentGenNotifs[0].is_read === false
  );

  const { data: facultySelfAnnNotifs } = await facultyClient
    .from("notifications")
    .select("id")
    .eq("link", expectedAnnLink);
  check(
    "announcement author does not receive self-notification",
    Array.isArray(facultySelfAnnNotifs) && facultySelfAnnNotifs.length === 0
  );

  // Verify department targeting excludes unmatched student
  const { data: deptAnn } = await adminClient
    .from("announcements")
    .insert({
      title: `Dept Notice ${tag}`,
      body: "Department-specific update.",
      category: "academic",
      audience_type: "department",
      target_department: `NoMatchDept-${tag}`,
    })
    .select("id")
    .single();
  if (deptAnn?.id) createdAnnouncementIds.add(deptAnn.id);

  if (deptAnn?.id) {
    const deptLink = `/announcements/${deptAnn.id}`;
    const { data: studentDeptNotifs } = await studentClient
      .from("notifications")
      .select("id")
      .eq("link", deptLink);
    const { data: facultyDeptNotifs } = await facultyClient
      .from("notifications")
      .select("id")
      .eq("link", deptLink);
    check(
      "department-targeted announcement notifies faculty without leaking to unmatched student",
      Array.isArray(studentDeptNotifs) &&
        studentDeptNotifs.length === 0 &&
        Array.isArray(facultyDeptNotifs) &&
        facultyDeptNotifs.length === 1
    );
  }

  // 3. Student isolation & update protection (only is_read can change; no delete)
  const studentNotifId = studentGenNotifs?.[0]?.id;
  const { data: studentAllRows } = await studentClient
    .from("notifications")
    .select("user_id")
    .limit(50);
  check(
    "a student never sees another user's notification",
    Array.isArray(studentAllRows) &&
      studentAllRows.every((row) => row.user_id === studentProfile.id)
  );

  if (studentNotifId) {
    const { error: tamperTitleErr } = await studentClient
      .from("notifications")
      .update({ title: "Tampered Title" })
      .eq("id", studentNotifId);
    check(
      "user cannot change notification title (only is_read)",
      Boolean(tamperTitleErr)
    );

    const { error: tamperLinkErr } = await studentClient
      .from("notifications")
      .update({ link: "/users" })
      .eq("id", studentNotifId);
    check(
      "user cannot change notification link (only is_read)",
      Boolean(tamperLinkErr)
    );

    const { error: deleteNotifErr } = await studentClient
      .from("notifications")
      .delete()
      .eq("id", studentNotifId);
    check("user cannot delete notifications", Boolean(deleteNotifErr));

    const { data: markedRead, error: markReadErr } = await studentClient
      .from("notifications")
      .update({ is_read: true })
      .eq("id", studentNotifId)
      .select("id, is_read")
      .single();
    check(
      "user can update is_read on their own notification",
      !markReadErr && markedRead?.is_read === true,
      markReadErr?.message
    );
  }

  // 4. Trigger 2 & 3: Service request status change + comment exchange
  const { data: srRow } = await studentClient
    .from("service_requests")
    .insert({
      title: `AC leak ${tag}`,
      description: "Water dripping near lab desk.",
      category: "facilities",
      priority: "normal",
    })
    .select("id")
    .single();
  if (srRow?.id) createdRequestIds.add(srRow.id);

  if (srRow?.id) {
    const srLink = `/requests/${srRow.id}`;
    await adminClient
      .from("service_requests")
      .update({ assignee_id: facultyProfile.id, status: "in_progress" })
      .eq("id", srRow.id);

    const { data: srStatusNotifs } = await studentClient
      .from("notifications")
      .select("id, type, link")
      .eq("link", srLink)
      .ilike("title", "%in progress%");
    check(
      "request status change creates notification for requester",
      Array.isArray(srStatusNotifs) && srStatusNotifs.length === 1
    );

    await facultyClient
      .from("request_comments")
      .insert({
        request_id: srRow.id,
        body: "Maintenance inspecting today.",
      });
    const { data: studentCommentNotifs } = await studentClient
      .from("notifications")
      .select("id")
      .eq("link", srLink)
      .ilike("title", "New comment%");
    const { data: facultyCommentNotifs } = await facultyClient
      .from("notifications")
      .select("id")
      .eq("link", srLink)
      .ilike("title", "New comment%");
    check(
      "comment from assignee notifies requester without notifying commenter",
      Array.isArray(studentCommentNotifs) &&
        studentCommentNotifs.length === 1 &&
        Array.isArray(facultyCommentNotifs) &&
        facultyCommentNotifs.length === 0
    );

    await studentClient
      .from("request_comments")
      .insert({
        request_id: srRow.id,
        body: "Thank you, door will stay open after 2 PM.",
      });
    const { data: facultyNotifsAfterReply } = await facultyClient
      .from("notifications")
      .select("id")
      .eq("link", srLink)
      .ilike("title", "New comment%");
    check(
      "comment from requester notifies assignee",
      Array.isArray(facultyNotifsAfterReply) &&
        facultyNotifsAfterReply.length === 1
    );
  }

  // 5. Trigger 4: Event update / cancellation -> RSVP'd attendees only
  const futureStart = new Date(nowMs + 72 * 60 * 60 * 1000).toISOString();
  const futureEnd = new Date(nowMs + 74 * 60 * 60 * 1000).toISOString();
  const { data: evtRow } = await facultyClient
    .from("events")
    .insert({
      title: `Tech Talk ${tag}`,
      description: "Systems engineering talk.",
      category: "seminar",
      venue: "Auditorium",
      starts_at: futureStart,
      ends_at: futureEnd,
    })
    .select("id")
    .single();
  if (evtRow?.id) createdEventIds.add(evtRow.id);

  if (evtRow?.id) {
    const evtLink = `/events/${evtRow.id}`;
    await studentClient
      .from("event_rsvps")
      .insert({ event_id: evtRow.id });

    await facultyClient
      .from("events")
      .update({ venue: "Room 301", status: "cancelled" })
      .eq("id", evtRow.id);

    const { data: studentEvtNotifs } = await studentClient
      .from("notifications")
      .select("id, type")
      .eq("link", evtLink);
    const { data: adminEvtNotifs } = await adminClient
      .from("notifications")
      .select("id")
      .eq("link", evtLink);
    check(
      "event cancellation notifies RSVP'd users and skips non-RSVP'd users",
      Array.isArray(studentEvtNotifs) &&
        studentEvtNotifs.length === 1 &&
        studentEvtNotifs[0].type === "event" &&
        Array.isArray(adminEvtNotifs) &&
        adminEvtNotifs.length === 0
    );
  }

  // 6. Trigger 5: CampusFind new claim -> item reporter
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const { data: itemRow } = await studentClient
    .from("lost_items")
    .insert({
      kind: "lost",
      title: `Calculator ${tag}`,
      category: "electronics",
      description: "Casio scientific calculator.",
      location_text: "Exam Hall",
      occurred_on: todayUtc,
    })
    .select("id")
    .single();
  if (itemRow?.id) createdLostItemIds.add(itemRow.id);

  if (itemRow?.id) {
    const itemLink = `/campusfind/${itemRow.id}`;
    await facultyClient
      .from("item_claims")
      .insert({
        item_id: itemRow.id,
        message: "Found near row 4 desk.",
      });

    const { data: reporterClaimNotifs } = await studentClient
      .from("notifications")
      .select("id, type")
      .eq("link", itemLink);
    const { data: claimantSelfNotifs } = await facultyClient
      .from("notifications")
      .select("id")
      .eq("link", itemLink);
    check(
      "new CampusFind claim notifies the reporter",
      Array.isArray(reporterClaimNotifs) &&
        reporterClaimNotifs.length === 1 &&
        reporterClaimNotifs[0].type === "campusfind" &&
        Array.isArray(claimantSelfNotifs) &&
        claimantSelfNotifs.length === 0
    );
  }

  // 7. Mark all as read RPC affects only caller
  const { error: markAllErr } = await studentClient.rpc(
    "mark_all_notifications_read"
  );
  const { count: studentUnreadAfter } = await studentClient
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("is_read", false);
  const { count: facultyUnreadAfter } = await facultyClient
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("is_read", false);
  check(
    "mark_all_notifications_read marks all caller unread rows read without clearing others",
    !markAllErr &&
      studentUnreadAfter === 0 &&
      (facultyUnreadAfter ?? 0) >= 1,
    `studentUnread=${studentUnreadAfter}, facultyUnread=${facultyUnreadAfter}`
  );
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
