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

// Valid minimal 1x1 transparent PNG bytes
const TINY_PNG_BYTES = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120,
  156, 99, 96, 0, 0, 0, 2, 0, 1, 226, 33, 188, 51, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

const BUCKET = "campusfind-photos";

const makeClient = () =>
  createClient(url, key, { auth: { persistSession: false } });

const anonClient = makeClient();
const studentClient = makeClient();
const facultyClient = makeClient();
const adminClient = makeClient();

let failures = 0;
const createdItemIds = new Set();
const uploadedPhotoPaths = new Set();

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
  if (uploadedPhotoPaths.size > 0) {
    await adminClient.storage
      .from(BUCKET)
      .remove([...uploadedPhotoPaths]);
  }

  if (createdItemIds.size > 0) {
    await adminClient
      .from("lost_items")
      .update({ status: "removed" })
      .in("id", [...createdItemIds]);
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
  const tag = `cf-test-${nowMs}`;
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const tomorrowUtc = new Date(nowMs + 48 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  // 1. Visitor (anon) checks
  const { data: anonItems, error: anonItemsErr } = await anonClient
    .from("lost_items")
    .select("id");
  check(
    "visitor cannot read lost_items",
    Boolean(anonItemsErr) || !anonItems || anonItems.length === 0
  );

  const { data: anonClaims, error: anonClaimsErr } = await anonClient
    .from("item_claims")
    .select("id");
  check(
    "visitor cannot read item_claims",
    Boolean(anonClaimsErr) || !anonClaims || anonClaims.length === 0
  );

  // 2. Storage bucket & folder RLS checks
  const pngBlob = new Blob([TINY_PNG_BYTES], { type: "image/png" });
  const textBlob = new Blob(["not an image"], { type: "text/plain" });

  const { error: crossFolderUploadErr } = await studentClient.storage
    .from(BUCKET)
    .upload(`${facultyProfile.id}/forbidden-${tag}.png`, pngBlob, {
      contentType: "image/png",
    });
  if (!crossFolderUploadErr) {
    uploadedPhotoPaths.add(`${facultyProfile.id}/forbidden-${tag}.png`);
  }
  check(
    "a user cannot upload into another user's folder",
    Boolean(crossFolderUploadErr)
  );

  const { error: rootUploadErr } = await studentClient.storage
    .from(BUCKET)
    .upload(`root-${tag}.png`, pngBlob, { contentType: "image/png" });
  if (!rootUploadErr) uploadedPhotoPaths.add(`root-${tag}.png`);
  check(
    "a user cannot upload outside their user_id folder",
    Boolean(rootUploadErr)
  );

  const { error: badMimeErr } = await studentClient.storage
    .from(BUCKET)
    .upload(`${studentProfile.id}/invalid-${tag}.txt`, textBlob, {
      contentType: "text/plain",
    });
  if (!badMimeErr) uploadedPhotoPaths.add(`${studentProfile.id}/invalid-${tag}.txt`);
  check(
    "non-image MIME type is rejected by bucket policy",
    Boolean(badMimeErr)
  );

  const studentPhotoPath = `${studentProfile.id}/${tag}.png`;
  const { error: ownUploadErr } = await studentClient.storage
    .from(BUCKET)
    .upload(studentPhotoPath, pngBlob, { contentType: "image/png" });
  if (!ownUploadErr) uploadedPhotoPaths.add(studentPhotoPath);
  check(
    "student can upload a PNG photo into their own user_id folder",
    !ownUploadErr,
    ownUploadErr?.message
  );

  const { data: signedUrlData, error: signedUrlErr } = await facultyClient.storage
    .from(BUCKET)
    .createSignedUrl(studentPhotoPath, 60);
  check(
    "active users can generate signed URLs for CampusFind photos",
    !signedUrlErr && Boolean(signedUrlData?.signedUrl),
    signedUrlErr?.message
  );

  const { data: anonSignedData, error: anonSignedErr } = await anonClient.storage
    .from(BUCKET)
    .createSignedUrl(studentPhotoPath, 60);
  check(
    "visitor cannot sign CampusFind photo URLs",
    Boolean(anonSignedErr) || !anonSignedData?.signedUrl
  );

  const { data: facultyDeleteStudentPhoto } = await facultyClient.storage
    .from(BUCKET)
    .remove([studentPhotoPath]);
  check(
    "non-admin cannot delete another user's storage photo",
    !facultyDeleteStudentPhoto || facultyDeleteStudentPhoto.length === 0
  );

  // Also upload a faculty photo for admin delete check
  const facultyPhotoPath = `${facultyProfile.id}/admin-del-${tag}.png`;
  const { error: facUploadErr } = await facultyClient.storage
    .from(BUCKET)
    .upload(facultyPhotoPath, pngBlob, { contentType: "image/png" });
  if (!facUploadErr) uploadedPhotoPaths.add(facultyPhotoPath);

  const { data: adminDeletedFacPhoto, error: adminDelPhotoErr } =
    await adminClient.storage.from(BUCKET).remove([facultyPhotoPath]);
  if (!adminDelPhotoErr && adminDeletedFacPhoto?.length) {
    uploadedPhotoPaths.delete(facultyPhotoPath);
  }
  check(
    "admin can delete any photo in campusfind-photos",
    !adminDelPhotoErr &&
      Array.isArray(adminDeletedFacPhoto) &&
      adminDeletedFacPhoto.length === 1,
    adminDelPhotoErr?.message
  );

  // 3. Item creation, validation, and reporter trigger enforcement
  const { error: futureDateErr } = await studentClient
    .from("lost_items")
    .insert({
      kind: "lost",
      title: `Future Item ${tag}`,
      category: "electronics",
      description: "Testing date constraint.",
      location_text: "Library",
      occurred_on: tomorrowUtc,
    });
  check(
    "future occurred_on date is rejected",
    Boolean(futureDateErr)
  );

  const { data: studentItem, error: studentCreateErr } = await studentClient
    .from("lost_items")
    .insert({
      kind: "lost",
      title: `USB-C Charger ${tag}`,
      category: "electronics",
      description: "Black 65W charger with braided cable.",
      location_text: "CSE Lab 2",
      occurred_on: todayUtc,
      status: "returned",
      photo_path: studentPhotoPath,
      reporter_id: adminProfile.id,
      reporter_name: "Spoofed Reporter",
    })
    .select("id, status, reporter_id, reporter_name, photo_path")
    .single();
  if (studentItem?.id) createdItemIds.add(studentItem.id);
  check(
    "student can report a lost item",
    !studentCreateErr && Boolean(studentItem?.id),
    studentCreateErr?.message
  );
  check(
    "insert trigger forces status='open' and real reporter fields",
    Boolean(studentItem) &&
      studentItem.status === "open" &&
      studentItem.reporter_id === studentProfile.id &&
      studentItem.reporter_name !== "Spoofed Reporter"
  );

  // Student can edit own open item
  const editedTitle = `Black USB-C Charger ${tag}`;
  const { data: editedStudentItem, error: editOwnErr } = studentItem
    ? await studentClient
        .from("lost_items")
        .update({ title: editedTitle })
        .eq("id", studentItem.id)
        .select("id, title")
        .maybeSingle()
    : { data: null, error: { message: "no student item" } };
  check(
    "reporter can edit own item's text while open",
    !editOwnErr && editedStudentItem?.title === editedTitle,
    editOwnErr?.message
  );

  // Non-reporter cannot edit another user's post
  const { data: crossEditRow, error: crossEditErr } = studentItem
    ? await facultyClient
        .from("lost_items")
        .update({ title: "Faculty hijacked title" })
        .eq("id", studentItem.id)
        .select("id")
        .maybeSingle()
    : { data: null, error: null };
  check(
    "a user cannot edit another user's post",
    Boolean(crossEditErr) || !crossEditRow
  );

  const { error: deleteItemErr } = studentItem
    ? await adminClient.from("lost_items").delete().eq("id", studentItem.id)
    : { error: { message: "no item" } };
  check(
    "lost_items cannot be deleted (even by admin)",
    Boolean(deleteItemErr)
  );

  // 4. Claims: self-claim blocked, privacy, pending/reject/approve transitions
  const { data: selfClaimRow, error: selfClaimErr } = studentItem
    ? await studentClient
        .from("item_claims")
        .insert({
          item_id: studentItem.id,
          message: "Claiming my own report.",
        })
        .select("id")
        .maybeSingle()
    : { data: null, error: { message: "no item" } };
  check(
    "a user cannot claim their own item",
    Boolean(selfClaimErr) && !selfClaimRow
  );

  // Admin reports a found item so we can test cross-user claim privacy cleanly
  const { data: adminFoundItem, error: adminItemErr } = await adminClient
    .from("lost_items")
    .insert({
      kind: "found",
      title: `Blue Water Bottle ${tag}`,
      category: "other",
      description: "Insulated bottle near seminar hall.",
      location_text: "Main Seminar Hall",
      occurred_on: todayUtc,
    })
    .select("id")
    .single();
  if (adminFoundItem?.id) createdItemIds.add(adminFoundItem.id);
  check(
    "admin can post a found item",
    !adminItemErr && Boolean(adminFoundItem?.id),
    adminItemErr?.message
  );

  if (adminFoundItem) {
    const { data: facultyClaim, error: facultyClaimErr } = await facultyClient
      .from("item_claims")
      .insert({
        item_id: adminFoundItem.id,
        message: "Has a yellow engineering sticker near the base.",
        contact_note: "Faculty Room 204",
        claimant_id: studentProfile.id,
      })
      .select("id, claimant_id, status")
      .single();
    check(
      "non-reporter user can claim another user's open item",
      !facultyClaimErr &&
        facultyClaim?.claimant_id === facultyProfile.id &&
        facultyClaim?.status === "pending",
      facultyClaimErr?.message
    );

    // Item automatically transitions to claim_pending
    const { data: itemAfterClaim } = await adminClient
      .from("lost_items")
      .select("status")
      .eq("id", adminFoundItem.id)
      .single();
    check(
      "submitting a claim moves lost_item status to claim_pending",
      itemAfterClaim?.status === "claim_pending"
    );

    // Third user (student) cannot read faculty's claim
    const { data: studentSeesFacultyClaim } = facultyClaim
      ? await studentClient
          .from("item_claims")
          .select("id")
          .eq("id", facultyClaim.id)
          .maybeSingle()
      : { data: null };
    check(
      "a user cannot read someone else's claim",
      !studentSeesFacultyClaim
    );

    // Second claim while claim_pending fails
    const { error: secondClaimErr } = await studentClient
      .from("item_claims")
      .insert({
        item_id: adminFoundItem.id,
        message: "Attempting second simultaneous claim.",
      });
    check(
      "second claim fails while item is claim_pending",
      Boolean(secondClaimErr)
    );

    // Claimant cannot approve their own claim
    const { data: selfApproveRow, error: selfApproveErr } = facultyClaim
      ? await facultyClient
          .from("item_claims")
          .update({ status: "approved" })
          .eq("id", facultyClaim.id)
          .select("id")
          .maybeSingle()
      : { data: null, error: null };
    check(
      "claimant cannot approve their own claim",
      Boolean(selfApproveErr) || !selfApproveRow
    );

    // Reporter (admin) rejects claim -> item returns to open
    const { error: rejectErr } = facultyClaim
      ? await adminClient
          .from("item_claims")
          .update({ status: "rejected" })
          .eq("id", facultyClaim.id)
      : { error: { message: "no claim" } };
    const { data: reopenedItem } = await studentClient
      .from("lost_items")
      .select("status")
      .eq("id", adminFoundItem.id)
      .single();
    check(
      "rejecting a claim reopens the item to open",
      !rejectErr && reopenedItem?.status === "open"
    );
  }

  // 5. Reporter approves claim on studentItem & marks item returned
  if (studentItem) {
    const { data: facClaimOnStudentItem, error: facClaimErr } = await facultyClient
      .from("item_claims")
      .insert({
        item_id: studentItem.id,
        message: "Found your USB-C charger in CSE Lab 2 desk.",
        contact_note: "Department office",
      })
      .select("id")
      .single();
    check(
      "faculty can submit a claim on student's lost item",
      !facClaimErr && Boolean(facClaimOnStudentItem?.id),
      facClaimErr?.message
    );

    // Student cannot edit item text once status is claim_pending
    const { error: editWhilePendingErr } = await studentClient
      .from("lost_items")
      .update({ title: "Edited while claim_pending" })
      .eq("id", studentItem.id);
    check(
      "reporter cannot edit item text while claim_pending",
      Boolean(editWhilePendingErr)
    );

    // Student reporter approves faculty's claim -> item moves to returned
    const { error: studentApproveErr } = facClaimOnStudentItem
      ? await studentClient
          .from("item_claims")
          .update({ status: "approved" })
          .eq("id", facClaimOnStudentItem.id)
      : { error: { message: "no claim" } };
    const { data: returnedItem } = await studentClient
      .from("lost_items")
      .select("status")
      .eq("id", studentItem.id)
      .single();
    check(
      "reporter approving claim marks item as returned",
      !studentApproveErr && returnedItem?.status === "returned",
      studentApproveErr?.message
    );

    // Student cannot mark item removed
    const { data: studentRemoveRow, error: studentRemoveErr } = await studentClient
      .from("lost_items")
      .update({ status: "removed" })
      .eq("id", studentItem.id)
      .select("id")
      .maybeSingle();
    check(
      "non-admin cannot mark an item as removed",
      Boolean(studentRemoveErr) || !studentRemoveRow
    );

    // Admin removes item -> hidden from non-admins, visible to admins
    const { error: adminRemoveErr } = await adminClient
      .from("lost_items")
      .update({ status: "removed" })
      .eq("id", studentItem.id);
    const { data: studentAfterRemove } = await studentClient
      .from("lost_items")
      .select("id")
      .eq("id", studentItem.id)
      .maybeSingle();
    const { data: adminAfterRemove } = await adminClient
      .from("lost_items")
      .select("status")
      .eq("id", studentItem.id)
      .single();
    check(
      "admin removal hides item from active users while keeping admin visibility",
      !adminRemoveErr &&
        !studentAfterRemove &&
        adminAfterRemove?.status === "removed"
    );
  }
} finally {
  await cleanup();
}

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
