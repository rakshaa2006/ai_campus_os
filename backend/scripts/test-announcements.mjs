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
    .select("id, email, full_name, role, status, department, study_year")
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
  if (createdAnnouncementIds.size === 0) return;

  for (const id of [...createdAnnouncementIds]) {
    const { error } = await adminClient
      .from("announcements")
      .delete()
      .eq("id", id);

    if (error) {
      console.warn(`Cleanup warning: could not delete announcement ${id} (${error.message})`);
    }
  }
}

try {
  const [studentProfile, facultyProfile, adminProfile] = await Promise.all([
    signInAndLoadProfile(studentClient, studentEmail, studentPassword, "student"),
    signInAndLoadProfile(facultyClient, facultyEmail, facultyPassword, "faculty"),
    signInAndLoadProfile(adminClient, adminEmail, adminPassword, "admin"),
  ]);

  if (!studentProfile || !facultyProfile || !adminProfile) {
    console.error("Cannot continue without active student, faculty, and admin test accounts.");
    process.exit(1);
  }

  const testRunTag = `rls-test-${Date.now()}`;

  // 1. Visitor (anon) access is completely blocked
  const { data: anonRows, error: anonReadError } = await anonClient
    .from("announcements")
    .select("id");
  check(
    "visitor cannot read announcements",
    Boolean(anonReadError) || !anonRows || anonRows.length === 0,
    anonRows?.length ? `saw ${anonRows.length} row(s)` : undefined
  );

  const { data: anonReadMarks, error: anonReadsError } = await anonClient
    .from("announcement_reads")
    .select("announcement_id");
  check(
    "visitor cannot read announcement_reads",
    Boolean(anonReadsError) || !anonReadMarks || anonReadMarks.length === 0,
    anonReadMarks?.length ? `saw ${anonReadMarks.length} row(s)` : undefined
  );

  const { data: anonInsertRow, error: anonInsertError } = await anonClient
    .from("announcements")
    .insert({
      title: `Anon attempt ${testRunTag}`,
      body: "Visitors must never post.",
      category: "campus",
      audience_type: "all",
    })
    .select("id")
    .maybeSingle();
  if (anonInsertRow?.id) createdAnnouncementIds.add(anonInsertRow.id);
  check(
    "visitor cannot insert an announcement",
    Boolean(anonInsertError) && !anonInsertRow
  );

  // 2. Database check constraints reject invalid input
  const { data: shortTitleRow, error: shortTitleError } = await facultyClient
    .from("announcements")
    .insert({
      title: "Hi",
      body: "Title too short.",
      category: "academic",
      audience_type: "all",
    })
    .select("id")
    .maybeSingle();
  if (shortTitleRow?.id) createdAnnouncementIds.add(shortTitleRow.id);
  check(
    "short announcement title (< 3 chars) is rejected",
    Boolean(shortTitleError) && !shortTitleRow
  );

  const { data: badAudienceRow, error: badAudienceError } = await facultyClient
    .from("announcements")
    .insert({
      title: `Invalid audience ${testRunTag}`,
      body: "Department audience missing department name.",
      category: "academic",
      audience_type: "department",
      target_department: null,
    })
    .select("id")
    .maybeSingle();
  if (badAudienceRow?.id) createdAnnouncementIds.add(badAudienceRow.id);
  check(
    "department audience without target_department is rejected",
    Boolean(badAudienceError) && !badAudienceRow
  );

  // 3. Faculty creates an announcement and DB overrides spoofed author fields
  const { data: facultyAnnouncement, error: facultyCreateError } = await facultyClient
    .from("announcements")
    .insert({
      title: `Faculty general notice ${testRunTag}`,
      body: "Faculty general notice for verification.",
      category: "academic",
      is_pinned: false,
      is_urgent: true,
      audience_type: "all",
      author_id: studentProfile.id,
      author_name: "Spoofed Author",
      author_role: "admin",
    })
    .select("id, title, author_id, author_name, author_role")
    .single();

  if (facultyAnnouncement?.id) createdAnnouncementIds.add(facultyAnnouncement.id);
  check(
    "faculty can create an announcement",
    !facultyCreateError && Boolean(facultyAnnouncement?.id),
    facultyCreateError?.message
  );
  check(
    "trigger overwrites spoofed author_id, author_name, and author_role",
    Boolean(facultyAnnouncement) &&
      facultyAnnouncement.author_id === facultyProfile.id &&
      facultyAnnouncement.author_role === "faculty" &&
      facultyAnnouncement.author_name !== "Spoofed Author"
  );

  // 4. Author & audit columns cannot be updated after creation
  const { error: spoofUpdateError } = facultyAnnouncement
    ? await facultyClient
        .from("announcements")
        .update({ author_role: "admin" })
        .eq("id", facultyAnnouncement.id)
    : { error: { message: "no faculty announcement" } };
  check(
    "updating immutable author_role is rejected",
    Boolean(spoofUpdateError)
  );

  const updatedTitle = `Faculty updated notice ${testRunTag}`;
  const { data: facultyUpdatedRow, error: facultyUpdateError } = facultyAnnouncement
    ? await facultyClient
        .from("announcements")
        .update({ title: updatedTitle })
        .eq("id", facultyAnnouncement.id)
        .select("id, title")
        .maybeSingle()
    : { data: null, error: { message: "no faculty announcement" } };
  check(
    "faculty can update their own announcement",
    !facultyUpdateError && facultyUpdatedRow?.title === updatedTitle,
    facultyUpdateError?.message
  );

  // 5. Admin creates targeted announcements that exclude the student
  const unmatchedDepartment = `Unmatched Dept ${testRunTag}`;
  const { data: hiddenDeptAnn, error: hiddenDeptCreateError } = await adminClient
    .from("announcements")
    .insert({
      title: `Department scoped notice ${testRunTag}`,
      body: "Targeted to a fictional non-matching department.",
      category: "administrative",
      audience_type: "department",
      target_department: unmatchedDepartment,
    })
    .select("id, author_id, author_role")
    .single();

  if (hiddenDeptAnn?.id) createdAnnouncementIds.add(hiddenDeptAnn.id);
  check(
    "admin can create a department-targeted announcement",
    !hiddenDeptCreateError &&
      Boolean(hiddenDeptAnn?.id) &&
      hiddenDeptAnn?.author_id === adminProfile.id &&
      hiddenDeptAnn?.author_role === "admin",
    hiddenDeptCreateError?.message
  );

  const nonMatchingYear = studentProfile.study_year === 6 ? 1 : 6;
  const { data: hiddenYearAnn, error: hiddenYearCreateError } = await adminClient
    .from("announcements")
    .insert({
      title: `Year scoped notice ${testRunTag}`,
      body: "Targeted to another study year.",
      category: "campus",
      audience_type: "year",
      target_study_year: nonMatchingYear,
    })
    .select("id")
    .single();

  if (hiddenYearAnn?.id) createdAnnouncementIds.add(hiddenYearAnn.id);
  check(
    "admin can create a year-targeted announcement",
    !hiddenYearCreateError && Boolean(hiddenYearAnn?.id),
    hiddenYearCreateError?.message
  );

  // 6. Role-based read visibility
  const { data: studentVisibleAll } = facultyAnnouncement
    ? await studentClient
        .from("announcements")
        .select("id")
        .eq("id", facultyAnnouncement.id)
        .maybeSingle()
    : { data: null };
  check(
    "student can read 'all' announcements",
    studentVisibleAll?.id === facultyAnnouncement?.id
  );

  const { data: studentHiddenDept } = hiddenDeptAnn
    ? await studentClient
        .from("announcements")
        .select("id")
        .eq("id", hiddenDeptAnn.id)
        .maybeSingle()
    : { data: null };
  check(
    "student cannot read other department's announcement",
    !studentHiddenDept
  );

  const { data: studentHiddenYear } = hiddenYearAnn
    ? await studentClient
        .from("announcements")
        .select("id")
        .eq("id", hiddenYearAnn.id)
        .maybeSingle()
    : { data: null };
  check(
    "student cannot read other study year's announcement",
    !studentHiddenYear
  );

  const { data: facultySeesAdminTargeted } = hiddenDeptAnn
    ? await facultyClient
        .from("announcements")
        .select("id")
        .eq("id", hiddenDeptAnn.id)
        .maybeSingle()
    : { data: null };
  check(
    "faculty sees targeted announcements across departments",
    facultySeesAdminTargeted?.id === hiddenDeptAnn?.id
  );

  // If the test student has department/year populated, verify positive scoping
  if (studentProfile.department) {
    const { data: matchedDeptAnn } = await adminClient
      .from("announcements")
      .insert({
        title: `Matched dept ${testRunTag}`,
        body: "Case-insensitive trimmed department match.",
        category: "academic",
        audience_type: "department",
        target_department: `  ${studentProfile.department.toUpperCase()}  `,
      })
      .select("id")
      .single();

    if (matchedDeptAnn?.id) createdAnnouncementIds.add(matchedDeptAnn.id);

    const { data: studentSeesOwnDept } = matchedDeptAnn
      ? await studentClient
          .from("announcements")
          .select("id")
          .eq("id", matchedDeptAnn.id)
          .maybeSingle()
      : { data: null };
    check(
      "student reads announcement matching their department",
      studentSeesOwnDept?.id === matchedDeptAnn?.id
    );
  }

  // 7. Student cannot create, edit, or delete announcements
  const { data: studentCreateRow, error: studentCreateError } = await studentClient
    .from("announcements")
    .insert({
      title: `Student attempt ${testRunTag}`,
      body: "Students cannot publish.",
      category: "campus",
      audience_type: "all",
    })
    .select("id")
    .maybeSingle();
  if (studentCreateRow?.id) createdAnnouncementIds.add(studentCreateRow.id);
  check(
    "student cannot create an announcement",
    Boolean(studentCreateError) && !studentCreateRow
  );

  const { data: studentUpdateRow, error: studentUpdateError } = facultyAnnouncement
    ? await studentClient
        .from("announcements")
        .update({ title: "Student hijacked title" })
        .eq("id", facultyAnnouncement.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: null };
  check(
    "student cannot update another user's announcement",
    (Boolean(studentUpdateError) || !studentUpdateRow)
  );

  const { data: studentDeleteRow, error: studentDeleteError } = facultyAnnouncement
    ? await studentClient
        .from("announcements")
        .delete()
        .eq("id", facultyAnnouncement.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: null };
  check(
    "student cannot delete an announcement",
    (Boolean(studentDeleteError) || !studentDeleteRow)
  );

  // 8. Private read receipts (announcement_reads)
  const { error: markReadError } = facultyAnnouncement
    ? await studentClient
        .from("announcement_reads")
        .upsert(
          { announcement_id: facultyAnnouncement.id },
          { onConflict: "announcement_id,user_id", ignoreDuplicates: true }
        )
    : { error: { message: "no announcement" } };
  check("student can mark an announcement as read", !markReadError, markReadError?.message);

  const { error: duplicateReadError } = facultyAnnouncement
    ? await studentClient
        .from("announcement_reads")
        .upsert(
          { announcement_id: facultyAnnouncement.id },
          { onConflict: "announcement_id,user_id", ignoreDuplicates: true }
        )
    : { error: { message: "no announcement" } };
  check(
    "duplicate mark-as-read upsert is idempotent",
    !duplicateReadError,
    duplicateReadError?.message
  );

  const { data: studentOwnRead } = facultyAnnouncement
    ? await studentClient
        .from("announcement_reads")
        .select("announcement_id, user_id")
        .eq("announcement_id", facultyAnnouncement.id)
        .maybeSingle()
    : { data: null };
  check(
    "student reads their own announcement_reads row",
    studentOwnRead?.announcement_id === facultyAnnouncement?.id &&
      studentOwnRead?.user_id === studentProfile.id
  );

  const { error: spoofReadInsertError } = facultyAnnouncement
    ? await studentClient.from("announcement_reads").insert({
        announcement_id: facultyAnnouncement.id,
        user_id: facultyProfile.id,
      })
    : { error: { message: "no announcement" } };
  check(
    "student cannot forge announcement_reads for another user",
    Boolean(spoofReadInsertError)
  );

  const { data: facultySeesStudentRead } = facultyAnnouncement
    ? await facultyClient
        .from("announcement_reads")
        .select("user_id")
        .eq("announcement_id", facultyAnnouncement.id)
    : { data: null };
  check(
    "faculty does not see student's private read receipt",
    Array.isArray(facultySeesStudentRead) && facultySeesStudentRead.length === 0
  );

  // 9. Cross-author boundaries & admin moderation
  const { data: facultyEditAdminRow, error: facultyEditAdminError } = hiddenDeptAnn
    ? await facultyClient
        .from("announcements")
        .update({ title: "Faculty hijacked admin announcement" })
        .eq("id", hiddenDeptAnn.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: null };
  check(
    "faculty cannot update an admin announcement",
    Boolean(facultyEditAdminError) || !facultyEditAdminRow
  );

  const { data: facultyDeleteAdminRow, error: facultyDeleteAdminError } = hiddenDeptAnn
    ? await facultyClient
        .from("announcements")
        .delete()
        .eq("id", hiddenDeptAnn.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: null };
  check(
    "faculty cannot delete an admin announcement",
    Boolean(facultyDeleteAdminError) || !facultyDeleteAdminRow
  );

  const adminEditedTitle = `Admin moderated notice ${testRunTag}`;
  const { data: adminEditFacultyRow, error: adminEditFacultyError } = facultyAnnouncement
    ? await adminClient
        .from("announcements")
        .update({ title: adminEditedTitle })
        .eq("id", facultyAnnouncement.id)
        .select("id, title")
        .maybeSingle()
    : { data: null, error: { message: "no announcement" } };
  check(
    "admin can update another author's announcement",
    !adminEditFacultyError && adminEditFacultyRow?.title === adminEditedTitle,
    adminEditFacultyError?.message
  );

  const { data: facultyDeleteOwnRow, error: facultyDeleteOwnError } = facultyAnnouncement
    ? await facultyClient
        .from("announcements")
        .delete()
        .eq("id", facultyAnnouncement.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: { message: "no announcement" } };
  if (facultyDeleteOwnRow?.id) createdAnnouncementIds.delete(facultyDeleteOwnRow.id);
  check(
    "faculty can delete their own announcement",
    !facultyDeleteOwnError && facultyDeleteOwnRow?.id === facultyAnnouncement?.id,
    facultyDeleteOwnError?.message
  );

  const { data: adminDeleteRow, error: adminDeleteError } = hiddenDeptAnn
    ? await adminClient
        .from("announcements")
        .delete()
        .eq("id", hiddenDeptAnn.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: { message: "no announcement" } };
  if (adminDeleteRow?.id) createdAnnouncementIds.delete(adminDeleteRow.id);
  check(
    "admin can delete any announcement",
    !adminDeleteError && adminDeleteRow?.id === hiddenDeptAnn?.id,
    adminDeleteError?.message
  );
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
