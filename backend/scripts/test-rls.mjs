import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const email = process.env.TEST_STUDENT_EMAIL;
const password = process.env.TEST_STUDENT_PASSWORD;

if (!url || !key || !email || !password) {
  console.error(
    "Missing environment variables (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, TEST_STUDENT_EMAIL, TEST_STUDENT_PASSWORD)"
  );
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
let failures = 0;

const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? ` (${detail})` : ""}`);
  if (!ok) failures++;
};

const { error: signInError } = await supabase.auth.signInWithPassword({
  email,
  password,
});
check("student can sign in", !signInError, signInError?.message);

const { data: rows, error: selectError } = await supabase
  .from("profiles")
  .select("id, role");
check(
  "student sees only their own profile",
  rows?.length === 1,
  selectError?.message
);
check("student role is 'student'", rows?.[0]?.role === "student");

const myId = rows?.[0]?.id;
const { error: escalateError } = myId
  ? await supabase.from("profiles").update({ role: "admin" }).eq("id", myId)
  : { error: { message: "not signed in" } };
const { data: after, error: afterError } = myId
  ? await supabase.from("profiles").select("role").eq("id", myId).single()
  : { data: null, error: { message: "not signed in" } };
check(
  "self-promotion is rejected",
  Boolean(myId && escalateError),
  escalateError?.message
);
check(
  "student is still a student afterwards",
  after?.role === "student",
  afterError?.message
);

const { error: nameError } = myId
  ? await supabase
      .from("profiles")
      .update({ full_name: "RLS Test" })
      .eq("id", myId)
  : { error: { message: "not signed in" } };
check("student can update their own name", !nameError, nameError?.message);

await supabase.auth.signOut();
const { data: anonRows } = await supabase.from("profiles").select("id");
check("a visitor sees no profiles", !anonRows || anonRows.length === 0);

console.log(failures ? `${failures} check(s) FAILED` : "All checks passed");
process.exit(failures ? 1 : 0);
