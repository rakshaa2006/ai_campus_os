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
  const nowIso = new Date(nowMs).toISOString();
  const next7DaysIso = new Date(
    nowMs + 7 * 24 * 60 * 60 * 1000
  ).toISOString();
  const tag = `dash-test-${nowMs}`;

  // 1. Visitors (anon) cannot execute dashboard count RPCs
  const { error: anonAnnErr } = await anonClient.rpc(
    "get_unread_announcement_count"
  );
  check("visitor cannot call get_unread_announcement_count", Boolean(anonAnnErr));

  const { error: anonCfErr } = await anonClient.rpc(
    "get_campusfind_update_count"
  );
  check("visitor cannot call get_campusfind_update_count", Boolean(anonCfErr));

  // 2. Capture baselines
  const { data: baseStudentUnread } = await studentClient.rpc(
    "get_unread_announcement_count"
  );
  const { data: baseStudentCf } = await studentClient.rpc(
    "get_campusfind_update_count"
  );
  const { count: baseFacultyAnn } = await facultyClient
    .from("announcements")
    .select("id", { count: "exact", head: true })
    .eq("author_id", facultyProfile.id);
  const { count: baseFacultyAssigned } = await facultyClient
    .from("service_requests")
    .select("id", { count: "exact", head: true })
    .eq("assignee_id", facultyProfile.id)
    .in("status", ["submitted", "in_review", "in_progress"]);
  const { count: baseStudentOpenReqs } = await studentClient
    .from("service_requests")
    .select("id", { count: "exact", head: true })
    .eq("requester_id", studentProfile.id)
    .in("status", ["submitted", "in_review", "in_progress"]);
  const { count: baseAdminOpenReqs } = await adminClient
    .from("service_requests")
    .select("id", { count: "exact", head: true })
    .in("status", ["submitted", "in_review", "in_progress"]);

  // 3. Announcements: student unread count includes visible 'all' and EXCLUDES hidden department notice
  const { data: visibleAnn } = await facultyClient
    .from("announcements")
    .insert({
      title: `Visible Dash Notice ${tag}`,
      body: "Visible campus announcement.",
      category: "campus",
      audience_type: "all",
    })
    .select("id")
    .single();
  if (visibleAnn?.id) createdAnnouncementIds.add(visibleAnn.id);

  const { data: hiddenAnn } = await adminClient
    .from("announcements")
    .insert({
      title: `Hidden Dept Notice ${tag}`,
      body: "Restricted to an unmatched test department.",
      category: "academic",
      audience_type: "department",
      target_department: `NoMatchDash-${tag}`,
    })
    .select("id")
    .single();
  if (hiddenAnn?.id) createdAnnouncementIds.add(hiddenAnn.id);

  const { data: studentUnreadAfterAdd } = await studentClient.rpc(
    "get_unread_announcement_count"
  );
  check(
    "student unread announcement count never includes hidden department notices",
    studentUnreadAfterAdd === (baseStudentUnread ?? 0) + 1,
    `expected ${(baseStudentUnread ?? 0) + 1}, got ${studentUnreadAfterAdd}`
  );

  const { count: facultyAnnAfterAdd } = await facultyClient
    .from("announcements")
    .select("id", { count: "exact", head: true })
    .eq("author_id", facultyProfile.id);
  check(
    "faculty published announcements count increments on own insert",
    facultyAnnAfterAdd === (baseFacultyAnn ?? 0) + 1
  );

  if (visibleAnn?.id) {
    await studentClient
      .from("announcement_reads")
      .upsert(
        { announcement_id: visibleAnn.id },
        { onConflict: "announcement_id,user_id", ignoreDuplicates: true }
      );
    const { data: studentUnreadAfterRead } = await studentClient.rpc(
      "get_unread_announcement_count"
    );
    check(
      "student unread announcement count drops after marking announcement read",
      studentUnreadAfterRead === (baseStudentUnread ?? 0)
    );
  }

  // 4. CampusFind: removed items never count in student CampusFind updates
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const { data: cfItem } = await studentClient
    .from("lost_items")
    .insert({
      kind: "lost",
      title: `Keys ${tag}`,
      category: "keys",
      description: "Brass keychain near lab.",
      location_text: "Block B",
      occurred_on: todayUtc,
    })
    .select("id")
    .single();
  if (cfItem?.id) createdLostItemIds.add(cfItem.id);

  const { data: studentCfAfterAdd } = await studentClient.rpc(
    "get_campusfind_update_count"
  );
  check(
    "student CampusFind update count increments for active recent report",
    studentCfAfterAdd === (baseStudentCf ?? 0) + 1
  );

  if (cfItem?.id) {
    await adminClient
      .from("lost_items")
      .update({ status: "removed" })
      .eq("id", cfItem.id);
    const { data: studentCfAfterRemove } = await studentClient.rpc(
      "get_campusfind_update_count"
    );
    check(
      "student CampusFind update count excludes removed items",
      studentCfAfterRemove === (baseStudentCf ?? 0)
    );
  }

  // 5. Service requests: student open count excludes others, faculty counts assigned, admin counts all
  const { data: adminReq } = await adminClient
    .from("service_requests")
    .insert({
      title: `Admin Dash Ticket ${tag}`,
      description: "Switch panel inspection.",
      category: "facilities",
      priority: "normal",
    })
    .select("id")
    .single();
  if (adminReq?.id) createdRequestIds.add(adminReq.id);

  const { count: studentOpenAfterAdminReq } = await studentClient
    .from("service_requests")
    .select("id", { count: "exact", head: true })
    .eq("requester_id", studentProfile.id)
    .in("status", ["submitted", "in_review", "in_progress"]);
  check(
    "student open requests count never includes another user's ticket",
    studentOpenAfterAdminReq === (baseStudentOpenReqs ?? 0)
  );

  const { data: studentReq } = await studentClient
    .from("service_requests")
    .insert({
      title: `Student Dash Ticket ${tag}`,
      description: "Wi-Fi router check.",
      category: "it",
      priority: "high",
    })
    .select("id")
    .single();
  if (studentReq?.id) createdRequestIds.add(studentReq.id);

  const { count: studentOpenAfterOwnReq } = await studentClient
    .from("service_requests")
    .select("id", { count: "exact", head: true })
    .eq("requester_id", studentProfile.id)
    .in("status", ["submitted", "in_review", "in_progress"]);
  check(
    "student open requests count increments for own request",
    studentOpenAfterOwnReq === (baseStudentOpenReqs ?? 0) + 1
  );

  const { count: adminOpenAfterBoth } = await adminClient
    .from("service_requests")
    .select("id", { count: "exact", head: true })
    .in("status", ["submitted", "in_review", "in_progress"]);
  check(
    "admin open service requests count includes all open tickets across users",
    adminOpenAfterBoth === (baseAdminOpenReqs ?? 0) + 2
  );

  if (studentReq?.id) {
    await adminClient
      .from("service_requests")
      .update({ assignee_id: facultyProfile.id, status: "in_progress" })
      .eq("id", studentReq.id);
    const { count: facultyAssignedAfter } = await facultyClient
      .from("service_requests")
      .select("id", { count: "exact", head: true })
      .eq("assignee_id", facultyProfile.id)
      .in("status", ["submitted", "in_review", "in_progress"]);
    check(
      "faculty assigned open requests count increments upon assignment",
      facultyAssignedAfter === (baseFacultyAssigned ?? 0) + 1
    );
  }

  // 6. Events next 7 days & Admin profiles count isolation
  const { count: baseNext7Events } = await studentClient
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("status", "published")
    .gte("starts_at", nowIso)
    .lte("starts_at", next7DaysIso);

  const evtStart = new Date(nowMs + 48 * 60 * 60 * 1000).toISOString();
  const evtEnd = new Date(nowMs + 50 * 60 * 60 * 1000).toISOString();
  const { data: evtRow } = await facultyClient
    .from("events")
    .insert({
      title: `Dash Seminar ${tag}`,
      description: "Calendar count verification.",
      category: "seminar",
      venue: "Hall 1",
      starts_at: evtStart,
      ends_at: evtEnd,
    })
    .select("id")
    .single();
  if (evtRow?.id) createdEventIds.add(evtRow.id);

  const { count: next7EventsAfter } = await studentClient
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("status", "published")
    .gte("starts_at", nowIso)
    .lte("starts_at", next7DaysIso);
  check(
    "student upcoming 7-day events count increments for published event",
    next7EventsAfter === (baseNext7Events ?? 0) + 1
  );

  const { count: adminProfilesCount } = await adminClient
    .from("profiles")
    .select("id", { count: "exact", head: true });
  const { count: studentProfilesCount } = await studentClient
    .from("profiles")
    .select("id", { count: "exact", head: true });
  check(
    "admin sees total directory user count while student sees only own profile",
    (adminProfilesCount ?? 0) >= 3 && studentProfilesCount === 1,
    `admin=${adminProfilesCount}, student=${studentProfilesCount}`
  );
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
