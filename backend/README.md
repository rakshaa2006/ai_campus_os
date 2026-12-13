# AI Campus OS — Backend & Database

Everything server-side lives in `backend/`: PostgreSQL migrations, Row Level Security (RLS) policies, verification scripts, and future Supabase Edge Functions.

## 1. Database Migrations

Migrations are stored sequentially in `backend/supabase/migrations/`:

1. `20261208000000_profiles_and_roles.sql`: Creates `public.user_role` (`student`, `faculty`, `admin`), `public.account_status` (`active`, `suspended`, `invited`), `public.profiles`, automatic sign-up trigger (`handle_new_user`), column-protection trigger (`profiles_protect_columns`), `current_user_role()`, and RLS policies.
2. `20261211000000_grant_profiles_to_authenticated.sql`: Grants `USAGE` on `public` and `SELECT, UPDATE` on `public.profiles` to `authenticated` (while keeping `anon` revoked).

### Applying migrations manually (Supabase Dashboard)

1. Open your Supabase project → **SQL Editor**.
2. Paste the contents of each `.sql` file in `backend/supabase/migrations/` in filename order and click **Run**.
3. Open **Table Editor → `profiles`** and confirm **RLS Enabled** is active.

### Auth & initial role promotion

1. Under **Authentication → URL Configuration**, set **Site URL** to `http://localhost:3000` and add `http://localhost:3000/**` to **Redirect URLs**.
2. Create test accounts under **Authentication → Users → Add user** (tick **Auto Confirm User**). New users always start with `role = 'student'`.
3. Promote initial admin/faculty accounts from the SQL Editor (which has `auth.uid() = null`, so `profiles_protect_columns` permits role updates):

   ```sql
   update public.profiles set role = 'admin' where email = 'YOUR_ADMIN_EMAIL';
   update public.profiles set role = 'faculty' where email = 'YOUR_FACULTY_EMAIL';
   ```

## 2. RLS Security Test

Install script dependencies once from `backend/`:

```powershell
npm install
```

Run the RLS smoke test against your throwaway student account (keeping credentials in shell session variables only):

```powershell
$env:TEST_STUDENT_EMAIL="student-test@example.com"
$env:TEST_STUDENT_PASSWORD="your-test-password"
npm run test:rls
```

All 7 checks must print `PASS` (`student can sign in`, `student sees only their own profile`, `student role is 'student'`, `self-promotion is rejected`, `student is still a student afterwards`, `student can update their own name`, `a visitor sees no profiles`).

## 3. Edge Functions

`backend/supabase/functions/` is reserved for Module 4+ server functions.
