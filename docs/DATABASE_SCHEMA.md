# AI Campus OS — Database Schema

Migration sources:
- `backend/supabase/migrations/20261208000000_profiles_and_roles.sql`
- `backend/supabase/migrations/20261211000000_grant_profiles_to_authenticated.sql`
- `backend/supabase/migrations/20261212000000_announcements.sql`
- `backend/supabase/migrations/20261213000000_events.sql`
- `backend/supabase/migrations/20261214000000_service_requests.sql`
- `backend/supabase/migrations/20261215000000_campusfind.sql`
- `backend/supabase/migrations/20261216000000_notifications.sql`
- `backend/supabase/migrations/20261217000000_dashboard_counts.sql`
- `backend/supabase/migrations/20261218000000_moderation.sql`
- `backend/supabase/migrations/20261220000000_module4_campus_intelligence.sql` (supersedes unspec `20261219000000_campus_intelligence.sql`)
- `backend/supabase/migrations/20261221000000_grant_service_role_module4.sql`
- `backend/supabase/migrations/20261222000000_fix_documents_rls_id_qualification.sql`

## Enums

- `public.user_role`: `'student' | 'faculty' | 'admin'`
- `public.account_status`: `'active' | 'suspended' | 'invited'`

## Table: `public.profiles`

One profile row per `auth.users` account (`id` references `auth.users(id) on delete cascade`). Anonymous (`anon`) table privileges are revoked, while `authenticated` has `USAGE` on `public` and `SELECT, UPDATE` on `public.profiles` (scoped by RLS and column triggers).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `primary key references auth.users(id) on delete cascade` | Matches auth user ID |
| `email` | `text` | `not null` | User email |
| `full_name` | `text` | `not null default ''` | Populated on sign-up from `raw_user_meta_data ->> 'full_name'` |
| `role` | `public.user_role` | `not null default 'student'` | Authoritative role; never read from JWT metadata |
| `status` | `public.account_status` | `not null default 'active'` | Account access state |
| `department` | `text` | nullable | Academic/campus department |
| `study_year` | `smallint` | `check (study_year between 1 and 6)` | Optional year of study |
| `created_at` | `timestamptz` | `not null default now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `not null default now()` | Maintained by `profiles_set_updated_at` |

## Functions & Triggers

- `public.current_user_role()`: `SECURITY DEFINER` SQL helper reading `role` from `public.profiles` for `auth.uid()` (avoids recursive RLS evaluation; executable only by `authenticated`).
- `public.handle_new_user()` (`on_auth_user_created`): Inserts a `profiles` row on new `auth.users` creation with `role = 'student'` and `full_name` from metadata.
- `public.set_updated_at()` (`profiles_set_updated_at`): Refreshes `updated_at` on updates.
- `public.protect_profile_columns()` (`profiles_protect_columns`): Rejects updates to `role`, `status`, `email`, or `id` when `auth.uid()` is present and `current_user_role() <> 'admin'`. SQL Editor / service-role updates (`auth.uid() is null`) remain allowed.

## Row Level Security (`public.profiles`)

RLS is enabled with four policies for `authenticated`:

1. `"read own profile"` (`SELECT`): `id = (select auth.uid())`
2. `"admins read all profiles"` (`SELECT`): `(select public.current_user_role()) = 'admin'`
3. `"update own profile"` (`UPDATE`): `id = (select auth.uid())` (`USING` and `WITH CHECK`)
4. `"admins update all profiles"` (`UPDATE`): `(select public.current_user_role()) = 'admin'` (`USING` and `WITH CHECK`)

---

## Module 3 Helper Functions (`20261212000000_announcements.sql`)

All three helpers are `SECURITY DEFINER`, `STABLE`, have `search_path = ''`, revoke `EXECUTE` from `public` and `anon`, and grant `EXECUTE` only to `authenticated`:

- `public.is_active_user() -> boolean`: Returns `true` when the caller (`auth.uid()`) has `status = 'active'` in `public.profiles`.
- `public.current_user_department() -> text`: Returns the caller's `department` from `public.profiles`.
- `public.current_user_study_year() -> smallint`: Returns the caller's `study_year` from `public.profiles`.

## Table: `public.announcements`

Official campus notices targeted to the entire campus, a specific department, or a specific study year. Privileges are revoked from `public` and `anon`, while `authenticated` has `SELECT, INSERT, UPDATE, DELETE` scoped by RLS and ownership triggers.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | Announcement identifier |
| `title` | `text` | `not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150)` | Required trimmed headline |
| `body` | `text` | `not null check (char_length(btrim(body)) >= 1 and char_length(body) <= 10000)` | Notice content |
| `category` | `text` | `not null check (category in ('academic', 'campus', 'administrative', 'safety'))` | Bulletin category |
| `is_pinned` | `boolean` | `not null default false` | Pinned notices sort first |
| `is_urgent` | `boolean` | `not null default false` | Urgent priority indicator |
| `audience_type` | `text` | `not null default 'all' check (audience_type in ('all', 'department', 'year'))` | Targeting mode |
| `target_department` | `text` | nullable; constrained by `announcements_audience_check` | Non-blank when `audience_type = 'department'`, `null` otherwise |
| `target_study_year` | `smallint` | `null` or `between 1 and 6`; constrained by `announcements_audience_check` | Set when `audience_type = 'year'`, `null` otherwise |
| `author_id` | `uuid` | `not null references public.profiles(id) on delete cascade` | Populated by insert trigger |
| `author_name` | `text` | `not null` | Snapshot populated by insert trigger |
| `author_role` | `public.user_role` | `not null` | Author role snapshot populated by insert trigger |
| `created_at` | `timestamptz` | `not null default now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `not null default now()` | Maintained by `announcements_set_updated_at` |

### Indexes (`public.announcements`)

- `announcements_pinned_created_idx` on `(is_pinned desc, created_at desc)`
- `announcements_author_id_idx` on `(author_id)`
- `announcements_category_idx` on `(category)`
- `announcements_audience_idx` on `(audience_type, target_department, target_study_year)`

### Triggers & Functions (`public.announcements`)

- `public.announcements_fill_author()` (`announcements_before_insert`): `SECURITY DEFINER` before-insert trigger (execution revoked from `public`, `anon`, and `authenticated`). Resolves the caller via `auth.uid()` (falling back to `new.author_id` only in non-session SQL contexts), sets `author_id`, `author_name`, and `author_role` from `public.profiles`, and trims `target_department`. Prevents the client from spoofing author columns.
- `public.announcements_protect_columns()` (`announcements_protect_columns_trigger`): `SECURITY DEFINER` before-update trigger rejecting changes to `id`, `author_id`, `author_name`, `author_role`, or `created_at` whenever `auth.uid()` is present, and trims `target_department`.
- `announcements_set_updated_at`: Calls `public.set_updated_at()` before update.

### Row Level Security (`public.announcements`)

RLS is enabled with nine policies for `authenticated` (one per role per action; `is_active_user()` required throughout):

1. `"students read targeted announcements"` (`SELECT`): Student reads notices where `audience_type = 'all'`, or `'department'` matching `lower(btrim(current_user_department()))`, or `'year'` matching `current_user_study_year()`.
2. `"faculty read all announcements"` (`SELECT`): Active faculty reads all announcements.
3. `"admins read all announcements"` (`SELECT`): Active admin reads all announcements.
4. `"faculty insert announcements"` (`INSERT`): Active faculty may insert.
5. `"admins insert announcements"` (`INSERT`): Active admin may insert.
6. `"faculty update own announcements"` (`UPDATE`): Active faculty may update rows where `author_id = (select auth.uid())`.
7. `"admins update any announcement"` (`UPDATE`): Active admin may update any announcement.
8. `"faculty delete own announcements"` (`DELETE`): Active faculty may delete rows where `author_id = (select auth.uid())`.
9. `"admins delete any announcement"` (`DELETE`): Active admin may delete any announcement.

## Table: `public.announcement_reads`

Private per-user read receipts for announcements. Privileges are revoked from `public` and `anon`, while `authenticated` has `SELECT, INSERT` (no `UPDATE` or `DELETE` grants).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `announcement_id` | `uuid` | `not null references public.announcements(id) on delete cascade` | Composite PK part 1 |
| `user_id` | `uuid` | `not null default auth.uid() references public.profiles(id) on delete cascade` | Composite PK part 2 |
| `read_at` | `timestamptz` | `not null default now()` | Timestamp when first read |

### Indexes & Primary Key (`public.announcement_reads`)

- Primary key: `(announcement_id, user_id)`
- Index: `announcement_reads_user_id_idx` on `(user_id)`

### Row Level Security (`public.announcement_reads`)

RLS is enabled with six policies for `authenticated` (one per role per action; `is_active_user()` required throughout):

1. `"students read own announcement reads"` (`SELECT`): `user_id = (select auth.uid())`
2. `"faculty read own announcement reads"` (`SELECT`): `user_id = (select auth.uid())`
3. `"admins read own announcement reads"` (`SELECT`): `user_id = (select auth.uid())`
4. `"students insert own announcement reads"` (`INSERT`): `user_id = (select auth.uid())` and announcement must be readable under `public.announcements` RLS (`exists (select 1 from public.announcements a where a.id = announcement_id)`).
5. `"faculty insert own announcement reads"` (`INSERT`): `user_id = (select auth.uid())` and announcement exists in `public.announcements`.
6. `"admins insert own announcement reads"` (`INSERT`): `user_id = (select auth.uid())` and announcement exists in `public.announcements`.

---

## Table: `public.events` (`20261213000000_events.sql`)

Campus events schedule. Privileges are revoked from `public` and `anon`, while `authenticated` receives `SELECT, INSERT, UPDATE` only (`DELETE` is omitted — events are cancelled, never deleted).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | Event identifier |
| `title` | `text` | `not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150)` | Event headline |
| `description` | `text` | `not null default '' check (char_length(description) <= 5000)` | Event details |
| `category` | `text` | `not null default 'seminar' check (category in ('academic', 'seminar', 'workshop', 'competition', 'project_expo', 'campus'))` | Event category |
| `venue` | `text` | `not null check (char_length(btrim(venue)) >= 1 and char_length(venue) <= 150)` | Campus room or location |
| `starts_at` | `timestamptz` | `not null` | Start timestamp |
| `ends_at` | `timestamptz` | `not null`; constrained by `events_time_order_check (ends_at > starts_at)` | End timestamp |
| `capacity` | `integer` | `check (capacity is null or capacity > 0)` | Optional capacity limit (`null` = unlimited) |
| `status` | `text` | `not null default 'published' check (status in ('published', 'cancelled'))` | Lifecycle status |
| `organiser_id` | `uuid` | `not null references public.profiles(id) on delete cascade` | Populated by insert trigger |
| `organiser_name` | `text` | `not null` | Snapshot populated by insert trigger |
| `created_at` | `timestamptz` | `not null default now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `not null default now()` | Maintained by `events_set_updated_at` |

### Indexes (`public.events`)

- `events_starts_at_idx` on `(starts_at asc, id asc)`
- `events_organiser_id_idx` on `(organiser_id)`
- `events_status_idx` on `(status)`
- `events_category_idx` on `(category)`

### Triggers & RPC Functions (`public.events` / `public.event_rsvps`)

- `public.events_fill_organiser()` (`events_before_insert`): `SECURITY DEFINER` before-insert trigger populating `organiser_id` and `organiser_name` from `public.profiles`, forcing `status = 'published'`, and trimming `venue`.
- `public.events_protect_columns()` (`events_protect_columns_trigger`): `SECURITY DEFINER` before-update trigger rejecting changes to `id`, `organiser_id`, `organiser_name`, or `created_at`, blocking `capacity` reductions below the existing RSVP count, and trimming `venue`.
- `events_set_updated_at`: Calls `public.set_updated_at()` before update.
- `public.event_rsvps_check_capacity()` (`event_rsvps_before_insert`): `SECURITY DEFINER` before-insert trigger enforcing active user status, matching caller `user_id`, locking the parent `public.events` row via `SELECT ... FOR UPDATE`, rejecting cancelled or started events, rejecting duplicate RSVPs (`23505`), and enforcing `capacity`.
- `public.get_event_attendee_count(p_event_id uuid) -> integer`: `SECURITY DEFINER` function (executable only by `authenticated`) verifying `is_active_user()` and returning strictly the RSVP count integer.
- `public.get_event_attendee_counts(p_event_ids uuid[]) -> table(event_id uuid, attendee_count integer)`: Batch `SECURITY DEFINER` count helper returning only `(event_id, attendee_count)` for active users.

### Row Level Security (`public.events`)

RLS is enabled with seven policies for `authenticated` (`DELETE` disabled):

1. `"students read events"` (`SELECT`), `"faculty read events"` (`SELECT`), `"admins read events"` (`SELECT`): Active users read all events.
2. `"faculty insert events"` (`INSERT`), `"admins insert events"` (`INSERT`): Active faculty and admins may create events.
3. `"faculty update own events"` (`UPDATE`): Active faculty may update events where `organiser_id = (select auth.uid())`.
4. `"admins update any event"` (`UPDATE`): Active admin may update any event.

## Table: `public.event_rsvps`

Per-user event registrations. Privileges are revoked from `public` and `anon`; `authenticated` has `SELECT, INSERT, DELETE`.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `event_id` | `uuid` | `not null references public.events(id) on delete cascade` | Composite PK part 1 |
| `user_id` | `uuid` | `not null default auth.uid() references public.profiles(id) on delete cascade` | Composite PK part 2 |
| `created_at` | `timestamptz` | `not null default now()` | Registration timestamp |

- Primary key: `(event_id, user_id)`; Index: `event_rsvps_user_id_idx` on `(user_id)`.
- RLS (9 policies): `SELECT` allows students to read only own rows, faculty to read own rows or RSVPs on events they organise, and admins to read all RSVPs. `INSERT` and `DELETE` allow each active role to create or remove only its own RSVP (`user_id = (select auth.uid())`).

## Table: `public.event_saves`

Private bookmarked events (`Saved` tab). Privileges are revoked from `public` and `anon`; `authenticated` has `SELECT, INSERT, DELETE`.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `event_id` | `uuid` | `not null references public.events(id) on delete cascade` | Composite PK part 1 |
| `user_id` | `uuid` | `not null default auth.uid() references public.profiles(id) on delete cascade` | Composite PK part 2 |
| `created_at` | `timestamptz` | `not null default now()` | Bookmark timestamp |

- Primary key: `(event_id, user_id)`; Index: `event_saves_user_id_idx` on `(user_id)`.
- RLS (9 policies): `SELECT`, `INSERT` (requiring parent event existence), and `DELETE` scoped strictly to `user_id = (select auth.uid())` for active users in each role.

---

## Sequence & Table: `public.service_requests` (`20261214000000_service_requests.sql`)

Campus service desk tickets tracked with sequence-generated `SR-000001` references. Sequence `public.service_requests_ref_seq` is revoked from `public`, `anon`, and `authenticated` and read only inside the insert trigger. Privileges on `public.service_requests` are revoked from `public` and `anon`; `authenticated` has `SELECT, INSERT, UPDATE` (`DELETE` omitted).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | Ticket identifier |
| `reference_number` | `text` | `not null unique` | Generated as `'SR-' \|\| lpad(seq, 6, '0')` by insert trigger |
| `title` | `text` | `not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150)` | Request summary |
| `description` | `text` | `not null check (char_length(btrim(description)) >= 1 and char_length(description) <= 5000)` | Request details |
| `category` | `text` | `not null check (category in ('it', 'facilities', 'academic', 'hostel', 'other'))` | Support category |
| `priority` | `text` | `not null default 'normal' check (priority in ('low', 'normal', 'high'))` | Priority level |
| `status` | `text` | `not null default 'submitted' check (status in ('submitted', 'in_review', 'in_progress', 'resolved'))` | Forced to `'submitted'` on insert |
| `requester_id` | `uuid` | `not null references public.profiles(id) on delete cascade` | Populated from `auth.uid()` |
| `requester_name` | `text` | `not null` | Requester snapshot populated by insert trigger |
| `assignee_id` | `uuid` | nullable `references public.profiles(id) on delete set null` | Forced `null` on insert; active `faculty`/`admin` on update |
| `assignee_name` | `text` | nullable | Assignee snapshot maintained by update trigger |
| `resolved_at` | `timestamptz` | nullable | Set automatically when status becomes `'resolved'` |
| `created_at` | `timestamptz` | `not null default now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `not null default now()` | Maintained by `service_requests_set_updated_at` |

### Triggers (`public.service_requests`)

- `public.service_requests_before_insert()` (`service_requests_before_insert_trigger`): Generates `reference_number`, sets `requester_id`/`requester_name`, forces `status = 'submitted'`, `assignee_id = null`, `assignee_name = null`, `resolved_at = null`.
- `public.service_requests_before_update()` (`service_requests_before_update_trigger`): Restricts updates to active admins, locks immutable request columns (`title`, `description`, `category`, `reference_number`, `requester_*`, `created_at`), validates assignee is active `faculty`/`admin`, blocks transitions back to `'submitted'`, and maintains `assignee_name` and `resolved_at`.
- `public.service_requests_record_history()` (`service_requests_after_insert_history` / `service_requests_after_update_history`): `SECURITY DEFINER` trigger appending rows to `public.request_status_history` on ticket submission and status transitions.

### Row Level Security (`public.service_requests`)

1. `"students read own service requests"` (`SELECT`): `requester_id = (select auth.uid())`
2. `"faculty read own or assigned service requests"` (`SELECT`): `requester_id = (select auth.uid()) or assignee_id = (select auth.uid())`
3. `"admins read all service requests"` (`SELECT`): active admin reads all tickets
4. `"students insert service requests"`, `"faculty insert service requests"`, `"admins insert service requests"` (`INSERT`): active users submit tickets
5. `"admins update service requests"` (`UPDATE`): active admin triages status, priority, and assignee

## Table: `public.request_comments`

Immutable ticket discussion thread (`SELECT, INSERT` for `authenticated`; `UPDATE`/`DELETE` omitted and blocked by `request_comments_immutable_trigger`). Before-insert trigger `public.request_comments_fill_author()` sets `author_id`, `author_name`, and `author_role` from `public.profiles`.

- RLS (6 policies): `SELECT` and `INSERT` per active role matching parent ticket visibility (`requester_id = auth.uid()` for student; `requester_id` or `assignee_id` for faculty; any existing request for admin).

## Table: `public.request_status_history`

Append-only workflow audit timeline. `INSERT`, `UPDATE`, and `DELETE` privileges are revoked from `public`, `anon`, and `authenticated` (`SELECT` only for `authenticated`), written solely by `service_requests_record_history()` and protected by `request_status_history_immutable_trigger`.

- RLS (3 `SELECT` policies): active student reads own ticket history; active faculty reads own or assigned ticket history; active admin reads all.

---

## Table: `public.lost_items` (`20261215000000_campusfind.sql`)

CampusFind lost and found board items. Privileges are revoked from `public` and `anon`; `authenticated` receives `SELECT, INSERT, UPDATE` (`DELETE` omitted).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | Item identifier |
| `kind` | `text` | `not null check (kind in ('lost', 'found'))` | Lost or found report |
| `title` | `text` | `not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150)` | Item title |
| `category` | `text` | `not null check (category in ('electronics', 'id_cards', 'books', 'clothing', 'keys', 'other'))` | Item category |
| `description` | `text` | `not null check (char_length(btrim(description)) >= 1 and char_length(description) <= 2000)` | Identifying details |
| `location_text` | `text` | `not null check (char_length(btrim(location_text)) >= 1 and char_length(location_text) <= 150)` | Campus location |
| `occurred_on` | `date` | `not null check (occurred_on <= current_date)` | Cannot be in the future |
| `status` | `text` | `not null default 'open' check (status in ('open', 'claim_pending', 'returned', 'removed'))` | Forced `'open'` on insert |
| `photo_path` | `text` | nullable; constrained against `..` and leading `/` | Storage object path inside `{reporter_id}/...` |
| `reporter_id` | `uuid` | `not null references public.profiles(id) on delete cascade` | Populated from `auth.uid()` |
| `reporter_name` | `text` | `not null` | Reporter snapshot populated by insert trigger |
| `created_at` | `timestamptz` | `not null default now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `not null default now()` | Maintained by `lost_items_set_updated_at` |

### Triggers & RLS (`public.lost_items`)

- `public.lost_items_before_insert()` (`lost_items_before_insert_trigger`): Populates `reporter_id`/`reporter_name`, forces `status = 'open'`, trims text fields, and checks `photo_path` starts with `{reporter_id}/`.
- `public.lost_items_before_update()` (`lost_items_before_update_trigger`): Protects immutable reporter/audit fields, restricts non-admin text/photo edits to `status = 'open'`, allows reporters to mark own items `'returned'` (never `'removed'`), and reserves `'claim_pending'` transitions for trigger depth `> 1` or admin updates.
- RLS (9 policies): Active students/faculty read items where `status <> 'removed'`; admins read all. All active roles insert items; reporters update own non-removed items; admins update any item (including setting `status = 'removed'`).

## Table: `public.item_claims`

Private ownership/finder claims submitted against open `lost_items` (`SELECT, INSERT, UPDATE` for `authenticated`; `DELETE` omitted).

- Triggers:
  - `item_claims_before_insert_trigger`: Sets `claimant_id`/`claimant_name`, forces `status = 'pending'`, locks the parent `lost_items` row `FOR UPDATE`, rejects claiming your own item, and requires parent `status = 'open'`.
  - `item_claims_after_insert_trigger`: Sets parent `lost_items.status = 'claim_pending'`.
  - `item_claims_before_update_trigger`: Restricts decisions (`'pending' -> 'approved' | 'rejected'`) to the parent item's reporter or an admin, sets `reviewed_by`/`reviewed_at`, and locks claim text fields.
  - `item_claims_after_update_trigger`: Marks parent item `'returned'` on `'approved'`, or restores parent item to `'open'` on `'rejected'`.
- RLS (9 policies): Claims are readable only by `claimant_id = auth.uid()`, the parent item's reporter, or admins. Any active user except the reporter may insert a claim on an `'open'` item. Only the item's reporter or an admin may decide a claim.

## Storage Bucket: `campusfind-photos`

Private Supabase Storage bucket (`public = false`, `file_size_limit = 5242880` bytes [5 MB], `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`). Photos are displayed via signed URLs.

- `storage.objects` RLS (12 policies, 1 per role per action on `bucket_id = 'campusfind-photos'`):
  - `SELECT`: Active `student`, `faculty`, and `admin` users.
  - `INSERT` & `UPDATE`: Active users only inside `(storage.foldername(name))[1] = (select auth.uid())::text`.
  - `DELETE`: Active `student` and `faculty` only inside their own `{user_id}` folder; active `admin` may delete any object in `campusfind-photos`.

---

## Table: `public.notifications` (`20261216000000_notifications.sql`)

User activity feed created solely by `SECURITY DEFINER` triggers on campus modules. Privileges are revoked from `public`, `anon`, and `authenticated`, with only `SELECT, UPDATE` granted to `authenticated` (no `INSERT` or `DELETE` grants).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | Notification identifier |
| `user_id` | `uuid` | `not null references public.profiles(id) on delete cascade` | Recipient user |
| `type` | `text` | `not null check (type in ('announcement', 'event', 'request', 'campusfind', 'system'))` | Source category |
| `title` | `text` | `not null check (char_length(btrim(title)) >= 1 and char_length(title) <= 150)` | Short summary headline |
| `body` | `text` | `not null default '' check (char_length(body) <= 500)` | Truncated detail summary |
| `link` | `text` | `not null check (link ~ '^/[A-Za-z0-9/_-]*$')` | Relative app route |
| `is_read` | `boolean` | `not null default false` | Read flag; sole user-updatable field |
| `created_at` | `timestamptz` | `not null default now()` | Creation timestamp |

- Index: `notifications_user_read_created_idx` on `(user_id, is_read, created_at desc, id asc)`.
- Trigger: `notifications_before_update_trigger` (`public.notifications_before_update()`) rejects updates modifying any column other than `is_read`.
- RPC: `public.mark_all_notifications_read() -> integer` (`SECURITY DEFINER`, `search_path = ''`, active user check) marks all unread rows for `(select auth.uid())` as read.
- RLS (6 policies): Active `student`, `faculty`, and `admin` may `SELECT` and `UPDATE` only rows where `user_id = (select auth.uid())`.

### Trigger Fan-Out Functions (`20261216000000_notifications.sql`)

1. `announcements_notify_after_insert` (`public.notify_on_announcement_insert()`): Notifies active `faculty`/`admin` (excluding author) and active `student` accounts matching `audience_type` (`'all'`, case-insensitive trimmed `department`, or `study_year`).
2. `service_requests_notify_status_update` (`public.notify_on_request_status_change()`): Notifies active `requester_id` when `service_requests.status` changes.
3. `request_comments_notify_after_insert` (`public.notify_on_request_comment_insert()`): Notifies active `requester_id` and/or `assignee_id` (excluding comment author), plus active admins when an unassigned request receives a requester comment.
4. `events_notify_after_update` (`public.notify_on_event_change()`): Notifies active RSVP holders (`event_rsvps`) when an event is cancelled or key details (`title`, `venue`, `starts_at`, `ends_at`, `description`) change.
5. `item_claims_notify_after_insert` (`public.notify_on_item_claim_insert()`): Notifies the active `reporter_id` of `public.lost_items` when a new claim is submitted.

---

## Dashboard Count Functions (`20261217000000_dashboard_counts.sql`)

Both functions are `SECURITY INVOKER`, `STABLE`, have `search_path = ''`, revoke `EXECUTE` from `public` and `anon`, grant `EXECUTE` only to `authenticated`, and enforce `public.is_active_user()` before counting. Because they run as `SECURITY INVOKER`, PostgreSQL automatically applies the caller's own RLS policies on all underlying tables:

- `public.get_unread_announcement_count() -> integer`: Counts rows in `public.announcements` visible to the caller that have no matching read receipt for `(select auth.uid())` in `public.announcement_reads`.
- `public.get_campusfind_update_count() -> integer`: Counts rows in `public.lost_items` visible to the caller (`status <> 'removed'` for non-admins) that either belong to the caller with `status in ('claim_pending', 'returned')` or were created in the last 7 days.

## Moderation & Audit Log (`20261218000000_moderation.sql`)

### Announcements Soft-Removal Column
- Added nullable `removed_at timestamptz` (indexed with `announcements_removed_at_idx`) to `public.announcements`.
- Replaced `public.announcements_protect_columns()` so non-admins cannot set/change `removed_at` or modify announcements once `removed_at is not null`.
- Replaced non-admin read/update/delete policies on `public.announcements` so rows with `removed_at is not null` are hidden from students and faculty (including authors) and readable only by admins.

### `public.reports`
- Columns: `id` (`uuid`), `target_type` (`'announcement' | 'campusfind'`), `target_id` (`uuid`), `reason` (1–500 chars), `target_preview` (`text`), `reporter_id` / `reporter_name`, `status` (`'open' | 'dismissed' | 'removed'`), `handled_by` / `handled_by_name` / `handled_at`, `created_at`.
- Unique index on `(reporter_id, target_type, target_id)` enforces one report per reporter per target item.
- `BEFORE INSERT` trigger (`public.reports_before_insert`) requires an active user, validates the target exists and is not already removed (plus announcement audience visibility for students), snapshots `target_preview`, populates `reporter_id` / `reporter_name`, and forces `status = 'open'`.
- Grants & RLS: only `SELECT` and `INSERT` are granted to `authenticated` (`UPDATE` and `DELETE` are revoked). Students and faculty read only their own reports; admins read all reports.

### `public.audit_log`
- Columns: `id` (`uuid`), `actor_id`, `actor_name`, `action`, `target_type` (`'announcement' | 'campusfind' | 'report'`), `target_id` (`uuid`), `details` (`jsonb`), `created_at`.
- Grants & Immutability: only `SELECT` is granted to `authenticated`; a `BEFORE UPDATE OR DELETE` trigger (`public.prevent_append_only_mutation`) rejects all mutations. Only admins can read rows.

### `public.moderate_report(p_report_id uuid, p_decision text) -> public.reports`
- `SECURITY DEFINER` function (`set search_path = ''`) callable by `authenticated`, enforcing active `admin` status (`42501`), locking the target `reports` row `FOR UPDATE`, ensuring `status = 'open'`, updating `reports` (`status`, `handled_by`, `handled_by_name`, `handled_at`), removing the underlying item (`announcements.removed_at` or `lost_items.status = 'removed'`) on `'removed'`, and appending one entry to `public.audit_log` in a single transaction.

---

## Campus Intelligence & Document Workflows (`20261220000000_module4_campus_intelligence.sql`)

Supersedes the earlier `20261219000000_campus_intelligence.sql` schema with the versioned `MODULE4_SPEC` data model, enables `pgvector` inside the `extensions` schema, and allows `'document'` and `'document_version'` in `public.audit_log.target_type`.

### `public.documents` & `public.document_versions`
- `public.documents` stores parent document metadata: `id`, `title` (3–150), `category` (`'regulations' | 'circulars' | 'syllabus' | 'policies'`), `description` (<= 500), `created_by`, `created_at`.
- `public.document_versions` stores file versions: `id`, `document_id`, `version_label` (1–40, unique per `document_id`), `status` (`'draft' | 'processing' | 'pending_approval' | 'approved' | 'rejected' | 'archived'`), `file_path`, `page_count` (0–150), `size_bytes` (1–10 MB [`10485760`]), `uploaded_by`, `approved_by`, `approved_at`, `error_message` (<= 500), `created_at`.
- Partial unique index `document_versions_one_approved_uidx` enforces at most one `'approved'` version per `document_id`.
- Triggers force new client-inserted versions to start in `'draft'`, protect immutable fields, and reject direct client updates to `status`, `approved_by`, `approved_at`, `page_count`, or `error_message`.
- RLS: active `student` and `faculty` read only `'approved'` versions and parent `documents` that have an `'approved'` version; active `admin` manages metadata and drafts/non-approved rows.

### Security-Definer Approval & Quota RPCs (`public.document_versions`, `public.ai_usage`)
All three workflow RPCs enforce active `admin` (`42501`), lock rows `FOR UPDATE`, update `status` via `app.version_transition` (resetting it to `'off'` immediately afterward), and write immutable entries to `public.audit_log`:
- `public.approve_document_version(p_version_id uuid)`: Requires `'pending_approval'` or `'archived'` status with `page_count` 1–150 and indexed chunks; automatically archives any prior `'approved'` version of the same document before approving.
- `public.reject_document_version(p_version_id uuid, p_reason text default null)`: Transitions `'draft'`, `'pending_approval'`, `'approved'`, or stale (`> 10` minutes) `'processing'` to `'rejected'` and clears approval metadata.
- `public.archive_document_version(p_version_id uuid)`: Archives any non-`'processing'` version (or stale `> 10` minutes `'processing'` version).
- `public.consume_ai_quota(p_user_id uuid, p_day date, p_limit integer default 30)` & `public.refund_ai_quota(p_user_id uuid, p_day date)` (`20261223000000_module4_hardening.sql`): `SECURITY DEFINER` RPCs executable only by `service_role` that atomically increment `ai_usage.question_count` under `p_limit` and refund quota if an upstream request fails before returning a response.

### `public.document_chunks` & `public.match_chunks(...)`
- `public.document_chunks` stores page-scoped chunks (`id`, `version_id`, `chunk_index`, `page_number`, `heading`, `content`, `embedding extensions.vector(1536)`) with an HNSW index (`extensions.vector_cosine_ops`) and unique `(version_id, chunk_index)`.
- Grants & RLS: only `SELECT` is granted to `authenticated` (all writes occur strictly via service credential inside `process-document`); active `student` and `faculty` read chunks only when the parent version is `'approved'`, while active `admin` reads all chunks.
- `public.match_chunks(query_embedding, k default 5, threshold default 0.45)` is `SECURITY INVOKER` (`set search_path = ''`, active user check, rejects `NaN` thresholds) returning `(chunk_id, version_id, document_id, document_title, version_label, page_number, heading, content, similarity)` strictly for `'approved'` versions.

### Chat, Feedback & Rate Limiting (`public.chat_sessions`, `public.chat_messages`, `public.message_sources`, `public.answer_feedback`, `public.ai_usage`)
- `public.chat_sessions`, `public.chat_messages` (`role` in `'user' | 'assistant'`, `answer_status` in `'answered' | 'not_found' | 'error' | 'rate_limited'`), `public.message_sources` (`rank`, `similarity`), and `public.ai_usage` (PK `(user_id, day)`) grant `SELECT` only to `authenticated`; all inserts/updates happen via service credential inside the `ask` Edge Function, and RLS isolates every row to its owning active user.
- `public.answer_feedback` (`helpful`, `comment <= 300`, unique `(message_id, user_id)`) grants `SELECT, INSERT, UPDATE` to `authenticated`, restricted by triggers and RLS strictly to the user's own `'assistant'` messages.

### Storage Bucket: `documents`
- Private bucket (`public = false`, 10 MB [`10485760`] max, `application/pdf` only). Only active `admin` users have `SELECT, INSERT, UPDATE, DELETE` policies on `storage.objects` for `bucket_id = 'documents'`; students, faculty, and `anon` have zero direct storage access.
