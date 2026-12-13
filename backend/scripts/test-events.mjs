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
const createdEventIds = new Set();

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

async function cleanup(studentId, facultyId, adminId) {
  const eventIds = [...createdEventIds];
  if (eventIds.length === 0) return;

  for (const [client, userId] of [
    [studentClient, studentId],
    [facultyClient, facultyId],
    [adminClient, adminId],
  ]) {
    if (!userId) continue;
    await client
      .from("event_rsvps")
      .delete()
      .in("event_id", eventIds)
      .eq("user_id", userId);
    await client
      .from("event_saves")
      .delete()
      .in("event_id", eventIds)
      .eq("user_id", userId);
  }

  // Events cannot be deleted (DELETE is revoked), so mark test rows cancelled
  await adminClient
    .from("events")
    .update({ status: "cancelled" })
    .in("id", eventIds);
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
  const tag = `evt-test-${nowMs}`;
  const futureStart = new Date(nowMs + 48 * 60 * 60 * 1000).toISOString();
  const futureEnd = new Date(nowMs + 50 * 60 * 60 * 1000).toISOString();
  const pastStart = new Date(nowMs - 4 * 60 * 60 * 1000).toISOString();
  const pastEnd = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString();

  // 1. Visitor (anon) access is blocked
  const { data: anonEvents, error: anonEventsErr } = await anonClient
    .from("events")
    .select("id");
  check(
    "visitor cannot read events",
    Boolean(anonEventsErr) || !anonEvents || anonEvents.length === 0
  );

  const { data: anonRsvps, error: anonRsvpsErr } = await anonClient
    .from("event_rsvps")
    .select("event_id");
  check(
    "visitor cannot read event_rsvps",
    Boolean(anonRsvpsErr) || !anonRsvps || anonRsvps.length === 0
  );

  const { data: anonSaves, error: anonSavesErr } = await anonClient
    .from("event_saves")
    .select("event_id");
  check(
    "visitor cannot read event_saves",
    Boolean(anonSavesErr) || !anonSaves || anonSaves.length === 0
  );

  const { data: anonCount, error: anonCountErr } = await anonClient.rpc(
    "get_event_attendee_count",
    { p_event_id: "00000000-0000-0000-0000-000000000000" }
  );
  check(
    "visitor cannot call attendee count RPC",
    Boolean(anonCountErr) && anonCount === null
  );

  // 2. Student cannot create an event
  const { data: studentEventRow, error: studentEventErr } = await studentClient
    .from("events")
    .insert({
      title: `Student event attempt ${tag}`,
      description: "Students must not create events.",
      category: "seminar",
      venue: "Main Hall",
      starts_at: futureStart,
      ends_at: futureEnd,
      capacity: 10,
    })
    .select("id")
    .maybeSingle();
  if (studentEventRow?.id) createdEventIds.add(studentEventRow.id);
  check(
    "student cannot create an event",
    Boolean(studentEventErr) && !studentEventRow
  );

  // 3. Faculty creates an event & trigger populates/protects organiser fields
  const { data: facultyEvent, error: facultyCreateErr } = await facultyClient
    .from("events")
    .insert({
      title: `Faculty Workshop ${tag}`,
      description: "Capacity-tested workshop.",
      category: "workshop",
      venue: "Robotics Lab",
      starts_at: futureStart,
      ends_at: futureEnd,
      capacity: 1,
      status: "cancelled",
      organiser_id: studentProfile.id,
      organiser_name: "Spoofed Organiser",
    })
    .select("id, title, status, organiser_id, organiser_name")
    .single();
  if (facultyEvent?.id) createdEventIds.add(facultyEvent.id);
  check(
    "faculty can create an event",
    !facultyCreateErr && Boolean(facultyEvent?.id),
    facultyCreateErr?.message
  );
  check(
    "trigger fills organiser_id, organiser_name, and forces published status",
    Boolean(facultyEvent) &&
      facultyEvent.organiser_id === facultyProfile.id &&
      facultyEvent.organiser_name !== "Spoofed Organiser" &&
      facultyEvent.status === "published"
  );

  const { error: spoofOrganiserErr } = facultyEvent
    ? await facultyClient
        .from("events")
        .update({ organiser_id: adminProfile.id })
        .eq("id", facultyEvent.id)
    : { error: { message: "no faculty event" } };
  check(
    "updating immutable organiser_id is rejected",
    Boolean(spoofOrganiserErr)
  );

  const { error: deleteEventErr } = facultyEvent
    ? await adminClient.from("events").delete().eq("id", facultyEvent.id)
    : { error: { message: "no faculty event" } };
  check(
    "events cannot be deleted (even by admin)",
    Boolean(deleteEventErr)
  );

  // 4. Concurrent last-seat race test & full capacity enforcement
  if (facultyEvent) {
    const [raceFaculty, raceAdmin] = await Promise.all([
      facultyClient
        .from("event_rsvps")
        .insert({ event_id: facultyEvent.id })
        .select("event_id, user_id")
        .maybeSingle(),
      adminClient
        .from("event_rsvps")
        .insert({ event_id: facultyEvent.id })
        .select("event_id, user_id")
        .maybeSingle(),
    ]);

    const successes = [raceFaculty, raceAdmin].filter((res) => !res.error && res.data);
    const rejected = [raceFaculty, raceAdmin].filter((res) => Boolean(res.error));

    const { data: raceCount, error: raceCountErr } = await studentClient.rpc(
      "get_event_attendee_count",
      { p_event_id: facultyEvent.id }
    );

    check(
      "two users racing for the last seat produce exactly one RSVP and one rejection",
      successes.length === 1 && rejected.length === 1 && !raceCountErr && raceCount === 1,
      `successes=${successes.length}, rejected=${rejected.length}, count=${raceCount}`
    );

    const { error: fullRsvpErr } = await studentClient
      .from("event_rsvps")
      .insert({ event_id: facultyEvent.id });
    check(
      "a full event rejects a new RSVP",
      Boolean(fullRsvpErr) &&
        fullRsvpErr.message.toLowerCase().includes("full capacity"),
      fullRsvpErr?.message
    );

    // 5. Privacy of event_rsvps vs attendee count RPC
    const { data: studentVisibleRsvps, error: studentReadRsvpsErr } =
      await studentClient
        .from("event_rsvps")
        .select("event_id, user_id")
        .eq("event_id", facultyEvent.id);
    check(
      "student cannot read other people's RSVPs",
      !studentReadRsvpsErr &&
        Array.isArray(studentVisibleRsvps) &&
        studentVisibleRsvps.length === 0
    );

    const { data: organiserVisibleRsvps, error: orgReadErr } =
      await facultyClient
        .from("event_rsvps")
        .select("event_id, user_id")
        .eq("event_id", facultyEvent.id);
    check(
      "organiser can read RSVPs for their event",
      !orgReadErr &&
        Array.isArray(organiserVisibleRsvps) &&
        organiserVisibleRsvps.length === 1
    );

    const { data: adminVisibleRsvps, error: adminReadErr } =
      await adminClient
        .from("event_rsvps")
        .select("event_id, user_id")
        .eq("event_id", facultyEvent.id);
    check(
      "admin can read RSVPs for any event",
      !adminReadErr &&
        Array.isArray(adminVisibleRsvps) &&
        adminVisibleRsvps.length === 1
    );

    const { data: studentCountRpc, error: studentCountRpcErr } =
      await studentClient.rpc("get_event_attendee_count", {
        p_event_id: facultyEvent.id,
      });
    check(
      "attendee count RPC still works for students",
      !studentCountRpcErr && studentCountRpc === 1,
      studentCountRpcErr?.message
    );

    // Clear the winner's RSVP so we can test student RSVP flows
    const winnerClient =
      !raceFaculty.error && raceFaculty.data ? facultyClient : adminClient;
    const winnerUserId =
      !raceFaculty.error && raceFaculty.data ? facultyProfile.id : adminProfile.id;
    await winnerClient
      .from("event_rsvps")
      .delete()
      .eq("event_id", facultyEvent.id)
      .eq("user_id", winnerUserId);
  }

  // 6. Unlimited-capacity future event for duplicate / spoof / save checks
  const { data: openEvent, error: openEventErr } = await adminClient
    .from("events")
    .insert({
      title: `Campus Seminar ${tag}`,
      description: "Open-seat seminar.",
      category: "seminar",
      venue: "Auditorium A",
      starts_at: futureStart,
      ends_at: futureEnd,
      capacity: null,
    })
    .select("id")
    .single();
  if (openEvent?.id) createdEventIds.add(openEvent.id);
  check(
    "admin can create an unlimited-capacity event",
    !openEventErr && Boolean(openEvent?.id),
    openEventErr?.message
  );

  if (openEvent) {
    const { error: spoofRsvpErr } = await studentClient
      .from("event_rsvps")
      .insert({ event_id: openEvent.id, user_id: facultyProfile.id });
    check(
      "nobody can RSVP for someone else",
      Boolean(spoofRsvpErr)
    );

    const { error: studentRsvpErr } = await studentClient
      .from("event_rsvps")
      .insert({ event_id: openEvent.id });
    check(
      "student can RSVP for themselves on a published future event",
      !studentRsvpErr,
      studentRsvpErr?.message
    );

    const { error: dupRsvpErr } = await studentClient
      .from("event_rsvps")
      .insert({ event_id: openEvent.id });
    check(
      "duplicate RSVP fails",
      Boolean(dupRsvpErr)
    );

    // Non-organiser faculty cannot see student's RSVP on admin's event
    const { data: nonOrgFacultyRsvps } = await facultyClient
      .from("event_rsvps")
      .select("user_id")
      .eq("event_id", openEvent.id);
    check(
      "faculty cannot read RSVPs on events they do not organise",
      Array.isArray(nonOrgFacultyRsvps) && nonOrgFacultyRsvps.length === 0
    );

    // Private saves
    const { error: saveErr } = await studentClient
      .from("event_saves")
      .upsert(
        { event_id: openEvent.id },
        { onConflict: "event_id,user_id", ignoreDuplicates: true }
      );
    check("student can save an event", !saveErr, saveErr?.message);

    const { data: facultySeesStudentSave } = await facultyClient
      .from("event_saves")
      .select("user_id")
      .eq("event_id", openEvent.id);
    check(
      "saves are private to each user",
      Array.isArray(facultySeesStudentSave) && facultySeesStudentSave.length === 0
    );

    const { error: spoofSaveErr } = await studentClient
      .from("event_saves")
      .insert({ event_id: openEvent.id, user_id: adminProfile.id });
    check(
      "nobody can save an event for someone else",
      Boolean(spoofSaveErr)
    );

    const { error: unsaveErr } = await studentClient
      .from("event_saves")
      .delete()
      .eq("event_id", openEvent.id)
      .eq("user_id", studentProfile.id);
    check("student can remove their own save", !unsaveErr, unsaveErr?.message);

    // Faculty cannot edit admin event; admin can edit faculty event
    const { data: facultyEditAdminRow, error: facultyEditAdminErr } =
      await facultyClient
        .from("events")
        .update({ title: "Hijacked Admin Event" })
        .eq("id", openEvent.id)
        .select("id")
        .maybeSingle();
    check(
      "faculty cannot edit another organiser's event",
      Boolean(facultyEditAdminErr) || !facultyEditAdminRow
    );

    if (facultyEvent) {
      const updatedTitle = `Admin Edited ${tag}`;
      const { data: adminEditRow, error: adminEditErr } = await adminClient
        .from("events")
        .update({ title: updatedTitle })
        .eq("id", facultyEvent.id)
        .select("id, title")
        .maybeSingle();
      check(
        "admin can edit any event",
        !adminEditErr && adminEditRow?.title === updatedTitle,
        adminEditErr?.message
      );
    }

    // Cancel event and verify RSVP is rejected on cancelled events
    const { data: cancelledRow, error: cancelErr } = await adminClient
      .from("events")
      .update({ status: "cancelled" })
      .eq("id", openEvent.id)
      .select("id, status")
      .maybeSingle();
    check(
      "organiser or admin can cancel an event",
      !cancelErr && cancelledRow?.status === "cancelled",
      cancelErr?.message
    );

    const { error: cancelledRsvpErr } = await facultyClient
      .from("event_rsvps")
      .insert({ event_id: openEvent.id });
    check(
      "cancelled event rejects RSVPs",
      Boolean(cancelledRsvpErr) &&
        cancelledRsvpErr.message.toLowerCase().includes("cancelled"),
      cancelledRsvpErr?.message
    );
  }

  // 7. Past event rejects RSVPs
  const { data: pastEvent, error: pastEventErr } = await facultyClient
    .from("events")
    .insert({
      title: `Past Event ${tag}`,
      description: "Already started.",
      category: "academic",
      venue: "Room 101",
      starts_at: pastStart,
      ends_at: pastEnd,
      capacity: null,
    })
    .select("id")
    .single();
  if (pastEvent?.id) createdEventIds.add(pastEvent.id);
  check(
    "faculty can insert a past event record for verification",
    !pastEventErr && Boolean(pastEvent?.id),
    pastEventErr?.message
  );

  if (pastEvent) {
    const { error: pastRsvpErr } = await studentClient
      .from("event_rsvps")
      .insert({ event_id: pastEvent.id });
    check(
      "past event rejects RSVPs",
      Boolean(pastRsvpErr) &&
        pastRsvpErr.message.toLowerCase().includes("already started"),
      pastRsvpErr?.message
    );
  }
} finally {
  await cleanup(studentProfile?.id, facultyProfile?.id, adminProfile?.id);
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
