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
    .select("id, role, status, department, study_year, full_name")
    .eq("id", authData.user.id)
    .single();

  if (profileError || !profile) {
    check(`${expectedRole} profile loaded`, false, profileError?.message || "not found");
    return null;
  }

  check(
    `${expectedRole} account is active ${expectedRole}`,
    profile.role === expectedRole && profile.status === "active",
    `got role=${profile.role}, status=${profile.status}`
  );
  return profile;
}

const studentProfile = await signInAndLoadProfile(
  studentClient,
  studentEmail,
  studentPassword,
  "student"
);
const facultyProfile = await signInAndLoadProfile(
  facultyClient,
  facultyEmail,
  facultyPassword,
  "faculty"
);
const adminProfile = await signInAndLoadProfile(
  adminClient,
  adminEmail,
  adminPassword,
  "admin"
);

if (!studentProfile || !facultyProfile || !adminProfile) {
  console.error("Cannot continue without active student, faculty, and admin test accounts.");
  process.exit(1);
}

async function cleanup() {
  if (createdAnnouncementIds.size > 0) {
    await adminClient
      .from("announcements")
      .delete()
      .in("id", [...createdAnnouncementIds]);
  }
  if (createdLostItemIds.size > 0) {
    await adminClient
      .from("lost_items")
      .update({ status: "removed" })
      .in("id", [...createdLostItemIds]);
  }
}

const tag = Date.now();
const zeroUuid = "00000000-0000-0000-0000-000000000000";

try {
  // 1. Anonymous visitor checks
  const { data: anonReports, error: anonReportsErr } = await anonClient
    .from("reports")
    .select("id");
  check(
    "anonymous visitor cannot read reports",
    Boolean(anonReportsErr) || !anonReports || anonReports.length === 0
  );

  const { data: anonAudit, error: anonAuditErr } = await anonClient
    .from("audit_log")
    .select("id");
  check(
    "anonymous visitor cannot read audit_log",
    Boolean(anonAuditErr) || !anonAudit || anonAudit.length === 0
  );

  const { error: anonModerateErr } = await anonClient.rpc("moderate_report", {
    p_report_id: zeroUuid,
    p_decision: "dismissed",
  });
  check("anonymous visitor cannot execute moderate_report", Boolean(anonModerateErr));

  // 2. Fixture setup
  const { data: annDismiss, error: annDismissErr } = await facultyClient
    .from("announcements")
    .insert({
      title: `Moderation Dismiss Test ${tag}`,
      body: "Announcement kept visible after dismiss decision.",
      category: "campus",
      audience_type: "all",
    })
    .select("id, title")
    .single();
  check("faculty publishes dismiss-test announcement", !annDismissErr && Boolean(annDismiss?.id));
  if (annDismiss?.id) createdAnnouncementIds.add(annDismiss.id);

  const { data: annRemove, error: annRemoveErr } = await facultyClient
    .from("announcements")
    .insert({
      title: `Moderation Remove Test ${tag}`,
      body: "Announcement removed by moderation test.",
      category: "campus",
      audience_type: "all",
    })
    .select("id, title")
    .single();
  check("faculty publishes remove-test announcement", !annRemoveErr && Boolean(annRemove?.id));
  if (annRemove?.id) createdAnnouncementIds.add(annRemove.id);

  const hiddenDept =
    studentProfile.department === "__ModHiddenDeptA__"
      ? "__ModHiddenDeptB__"
      : "__ModHiddenDeptA__";
  const { data: annUntargeted } = await facultyClient
    .from("announcements")
    .insert({
      title: `Moderation Untargeted ${tag}`,
      body: "Hidden from student audience.",
      category: "academic",
      audience_type: "department",
      target_department: hiddenDept,
    })
    .select("id")
    .single();
  if (annUntargeted?.id) createdAnnouncementIds.add(annUntargeted.id);

  const { data: lostRemove, error: lostRemoveErr } = await facultyClient
    .from("lost_items")
    .insert({
      kind: "found",
      title: `Mod Test Blue Notebook ${tag}`,
      description: "Synthetic test item for moderation removal verification.",
      category: "books",
      location_text: "Library Annex",
      occurred_on: "2025-01-15",
    })
    .select("id, title")
    .single();
  check(
    "faculty creates CampusFind test item",
    !lostRemoveErr && Boolean(lostRemove?.id),
    lostRemoveErr?.message
  );
  if (lostRemove?.id) createdLostItemIds.add(lostRemove.id);

  if (!annDismiss?.id || !annRemove?.id || !lostRemove?.id) {
    throw new Error("Failed to seed test fixtures");
  }

  // 3. Reporting rules
  const { data: studentDismissReport, error: studentDismissErr } = await studentClient
    .from("reports")
    .insert({
      target_type: "announcement",
      target_id: annDismiss.id,
      reason: "Test flag requiring dismissal",
      reporter_id: facultyProfile.id, // spoof attempt must be overwritten
      status: "removed", // spoof attempt must be forced to 'open'
    })
    .select("id, reporter_id, status, target_preview")
    .single();

  check(
    "student report overwrites spoofed reporter_id/status and captures preview",
    !studentDismissErr &&
      studentDismissReport?.reporter_id === studentProfile.id &&
      studentDismissReport?.status === "open" &&
      String(studentDismissReport?.target_preview || "").includes(annDismiss.title),
    studentDismissErr?.message
  );

  const { error: dupReportErr } = await studentClient.from("reports").insert({
    target_type: "announcement",
    target_id: annDismiss.id,
    reason: "Duplicate report check",
  });
  check("duplicate report by same user on same target is rejected", Boolean(dupReportErr));

  if (annUntargeted?.id) {
    const { error: untargetedReportErr } = await studentClient.from("reports").insert({
      target_type: "announcement",
      target_id: annUntargeted.id,
      reason: "Attempting to report untargeted announcement",
    });
    check(
      "student cannot report an announcement not targeted at them",
      Boolean(untargetedReportErr)
    );
  }

  const { data: studentRemoveAnnReport, error: srAnnErr } = await studentClient
    .from("reports")
    .insert({
      target_type: "announcement",
      target_id: annRemove.id,
      reason: "Policy violation announcement check",
    })
    .select("id")
    .single();
  check("student submits announcement removal report", !srAnnErr && Boolean(studentRemoveAnnReport?.id));

  const { data: studentRemoveLostReport, error: srLostErr } = await studentClient
    .from("reports")
    .insert({
      target_type: "campusfind",
      target_id: lostRemove.id,
      reason: "Policy violation CampusFind check",
    })
    .select("id")
    .single();
  check("student submits CampusFind removal report", !srLostErr && Boolean(studentRemoveLostReport?.id));

  const { data: facultyReport, error: facultyReportErr } = await facultyClient
    .from("reports")
    .insert({
      target_type: "announcement",
      target_id: annDismiss.id,
      reason: "Faculty secondary report on same item",
    })
    .select("id, reporter_id")
    .single();
  check("faculty can report same item once independently", !facultyReportErr && Boolean(facultyReport?.id));

  if (facultyReport?.id) {
    const { data: crossRead } = await studentClient
      .from("reports")
      .select("id")
      .eq("id", facultyReport.id);
    check(
      "student cannot read another user's report",
      Array.isArray(crossRead) && crossRead.length === 0
    );
  }

  const { data: studentOwnReports } = await studentClient
    .from("reports")
    .select("id, reporter_id")
    .in("id", [
      studentDismissReport?.id,
      studentRemoveAnnReport?.id,
      studentRemoveLostReport?.id,
    ].filter(Boolean));
  check(
    "student reads only their own reports",
    Array.isArray(studentOwnReports) &&
      studentOwnReports.length === 3 &&
      studentOwnReports.every((r) => r.reporter_id === studentProfile.id)
  );

  const { data: adminQueueRead } = await adminClient
    .from("reports")
    .select("id")
    .in("id", [
      studentDismissReport?.id,
      studentRemoveAnnReport?.id,
      studentRemoveLostReport?.id,
      facultyReport?.id,
    ].filter(Boolean));
  check("admin reads all reports across reporters", adminQueueRead?.length === 4);

  // 4. Direct mutations & non-admin blocks
  if (studentDismissReport?.id) {
    const { data: stuUpd, error: stuUpdErr } = await studentClient
      .from("reports")
      .update({ status: "removed" })
      .eq("id", studentDismissReport.id)
      .select("id");
    check(
      "student cannot directly update reports",
      Boolean(stuUpdErr) || !stuUpd || stuUpd.length === 0
    );

    const { error: facDelErr } = await facultyClient
      .from("reports")
      .delete()
      .eq("id", studentDismissReport.id);
    check("faculty cannot delete reports", Boolean(facDelErr));

    const { error: stuModErr } = await studentClient.rpc("moderate_report", {
      p_report_id: studentDismissReport.id,
      p_decision: "dismissed",
    });
    check("student cannot call moderate_report", Boolean(stuModErr));

    const { error: facModErr } = await facultyClient.rpc("moderate_report", {
      p_report_id: studentDismissReport.id,
      p_decision: "dismissed",
    });
    check("faculty cannot call moderate_report", Boolean(facModErr));
  }

  const { error: facDirectRemoveErr } = await facultyClient
    .from("announcements")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", annDismiss.id);
  check(
    "non-admin cannot change announcements.removed_at directly",
    Boolean(facDirectRemoveErr)
  );

  // 5. Audit log restrictions
  const { data: stuAuditRead, error: stuAuditErr } = await studentClient
    .from("audit_log")
    .select("id");
  check(
    "student cannot read audit_log",
    Boolean(stuAuditErr) || !stuAuditRead || stuAuditRead.length === 0
  );

  const { data: facAuditRead, error: facAuditErr } = await facultyClient
    .from("audit_log")
    .select("id");
  check(
    "faculty cannot read audit_log",
    Boolean(facAuditErr) || !facAuditRead || facAuditRead.length === 0
  );

  const { error: adminAuditInsertErr } = await adminClient
    .from("audit_log")
    .insert({
      actor_id: adminProfile.id,
      actor_name: "Tamper",
      action: "tamper",
      target_type: "report",
      target_id: zeroUuid,
    });
  check("even admin cannot directly insert into audit_log", Boolean(adminAuditInsertErr));

  // 6. Admin moderate_report: dismiss leaves content visible & writes audit_log
  if (studentDismissReport?.id) {
    const { data: dismissedRes, error: dismissErr } = await adminClient.rpc(
      "moderate_report",
      {
        p_report_id: studentDismissReport.id,
        p_decision: "dismissed",
      }
    );
    check(
      "admin dismisses report via moderate_report",
      !dismissErr && dismissedRes?.status === "dismissed",
      dismissErr?.message
    );

    const { error: rehandleErr } = await adminClient.rpc("moderate_report", {
      p_report_id: studentDismissReport.id,
      p_decision: "removed",
    });
    check("moderate_report rejects already-handled report", Boolean(rehandleErr));

    const { data: stillVisible } = await studentClient
      .from("announcements")
      .select("id")
      .eq("id", annDismiss.id);
    check(
      "dismissed announcement stays visible to students",
      Array.isArray(stillVisible) && stillVisible.length === 1
    );

    const { data: dismissAudit } = await adminClient
      .from("audit_log")
      .select("id, action, target_id, details")
      .eq("target_id", annDismiss.id)
      .eq("action", "report_dismissed")
      .eq("details->>report_id", studentDismissReport.id);
    check(
      "report_dismissed writes audit_log entry",
      Array.isArray(dismissAudit) && dismissAudit.length === 1
    );
  }

  // 7. Admin moderate_report: remove announcement hides it from everyone except admins & writes audit_log
  if (studentRemoveAnnReport?.id) {
    const { data: removedAnnRes, error: removeAnnErr } = await adminClient.rpc(
      "moderate_report",
      {
        p_report_id: studentRemoveAnnReport.id,
        p_decision: "removed",
      }
    );
    check(
      "admin removes announcement via moderate_report",
      !removeAnnErr && removedAnnRes?.status === "removed",
      removeAnnErr?.message
    );

    const { data: studentSeesRemoved } = await studentClient
      .from("announcements")
      .select("id")
      .eq("id", annRemove.id);
    check(
      "removed announcement is hidden from students",
      Array.isArray(studentSeesRemoved) && studentSeesRemoved.length === 0
    );

    const { data: facultySeesRemoved } = await facultyClient
      .from("announcements")
      .select("id")
      .eq("id", annRemove.id);
    check(
      "removed announcement is hidden from faculty (including author)",
      Array.isArray(facultySeesRemoved) && facultySeesRemoved.length === 0
    );

    const { data: adminSeesRemoved } = await adminClient
      .from("announcements")
      .select("id, removed_at")
      .eq("id", annRemove.id)
      .single();
    check(
      "admin can still read removed announcement with removed_at set",
      Boolean(adminSeesRemoved?.removed_at)
    );

    const { data: facEditRemoved, error: facEditRemovedErr } = await facultyClient
      .from("announcements")
      .update({ title: `Tamper Removed ${tag}` })
      .eq("id", annRemove.id)
      .select("id");
    check(
      "faculty cannot edit removed announcement",
      Boolean(facEditRemovedErr) || !facEditRemoved || facEditRemoved.length === 0
    );

    const { data: removeAnnAudit } = await adminClient
      .from("audit_log")
      .select("id, action, target_type, target_id, details")
      .eq("target_id", annRemove.id)
      .eq("action", "report_removed")
      .eq("details->>report_id", studentRemoveAnnReport.id);
    check(
      "report_removed announcement writes audit_log entry",
      Array.isArray(removeAnnAudit) && removeAnnAudit.length === 1
    );

    if (removeAnnAudit?.[0]?.id) {
      const { error: auditUpdErr } = await adminClient
        .from("audit_log")
        .update({ action: "tampered" })
        .eq("id", removeAnnAudit[0].id);
      const { error: auditDelErr } = await adminClient
        .from("audit_log")
        .delete()
        .eq("id", removeAnnAudit[0].id);
      check(
        "audit_log is append-only (update and delete blocked even for admin)",
        Boolean(auditUpdErr) && Boolean(auditDelErr)
      );
    }
  }

  // 8. Admin moderate_report: remove CampusFind item hides it from non-admins & writes audit_log
  if (studentRemoveLostReport?.id) {
    const { data: removedLostRes, error: removeLostErr } = await adminClient.rpc(
      "moderate_report",
      {
        p_report_id: studentRemoveLostReport.id,
        p_decision: "removed",
      }
    );
    check(
      "admin removes CampusFind item via moderate_report",
      !removeLostErr && removedLostRes?.status === "removed",
      removeLostErr?.message
    );

    const { data: studentSeesLost } = await studentClient
      .from("lost_items")
      .select("id")
      .eq("id", lostRemove.id);
    check(
      "removed CampusFind item is hidden from students",
      Array.isArray(studentSeesLost) && studentSeesLost.length === 0
    );

    const { data: adminSeesLost } = await adminClient
      .from("lost_items")
      .select("id, status")
      .eq("id", lostRemove.id)
      .single();
    check(
      "removed CampusFind item shows status='removed' to admin",
      adminSeesLost?.status === "removed"
    );

    const { data: removeLostAudit } = await adminClient
      .from("audit_log")
      .select("id, action, target_type, target_id, details")
      .eq("target_id", lostRemove.id)
      .eq("action", "report_removed")
      .eq("details->>report_id", studentRemoveLostReport.id);
    check(
      "report_removed CampusFind item writes audit_log entry",
      Array.isArray(removeLostAudit) && removeLostAudit.length === 1
    );
  }
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
