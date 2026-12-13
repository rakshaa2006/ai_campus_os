# AI Campus OS

<div align="center">

### One connected campus. One trusted answer.

**AI Campus OS** is a role-aware campus platform for students, faculty, and administrators, with announcements, events, lost-and-found, service requests, moderation, notifications, and a document-grounded AI assistant.

[![Next.js](https://img.shields.io/badge/Next.js-16.4-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38BDF8?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/license-Proprietary-red)](#-license)

[Features](#-features) · [Architecture](#-system-architecture) · [Quick Start](#-quick-start) · [Data Model](#-database-model) · [Security](#-security) · [Testing](#-testing) · [Documentation](#-documentation)

</div>

---

## 🧭 Overview

Campus information is often spread across notice boards, group chats, email, and disconnected tools. Students miss announcements, lose track of requests, and struggle to find reliable answers to everyday campus questions. **AI Campus OS** brings those workflows into one role-based experience while keeping database-level authorization and approved information at the center.

It is a student-experience layer designed to sit **alongside** a college's existing ERP, not replace it. It does not handle fees, payroll, attendance, marks, or formal exam administration.

> **Campus Intelligence does not browse the internet or guess.** It answers only from the approved version of uploaded college documents and returns source citations. If the evidence is insufficient, it returns:

```text
I could not find this in the approved documents.
```

### 👥 Built for every campus role

| Role | Experience |
|---|---|
| 🎓 **Student** | Read targeted announcements, RSVP for events, find lost items, submit requests, receive notifications, and ask Campus Intelligence |
| 👨‍🏫 **Faculty** | Publish announcements, organize events, and handle assigned requests |
| 🛡️ **Admin** | Manage users and roles, moderate reports, approve documents, inspect audit activity, and oversee campus operations |

### 🔑 Role permissions at a glance

| Capability | Student | Faculty | Admin |
|---|:---:|:---:|:---:|
| Read relevant announcements and campus events | ✅ | ✅ | ✅ |
| Publish announcements and create events | — | ✅ | ✅ |
| RSVP, save events, report or claim lost items | ✅ | ✅ | ✅ |
| Submit service requests and follow their status | ✅ | ✅ | ✅ |
| Handle assigned service requests | — | ✅ | ✅ |
| Manage user roles and account status | — | — | ✅ |
| Upload and approve assistant documents | — | — | ✅ |
| Review reports and moderate content | — | — | ✅ |
| Ask Campus Intelligence | ✅ | ✅ | ✅ |

Permissions are enforced by Supabase Row Level Security and may be refined as the project is piloted.

---

## ✨ Features

### 🎯 Campus modules

| Module | What you can do | Status |
|---|---|---|
| 🔐 Authentication & roles | Sign up, sign in, password recovery, role/status enforcement | ✅ Implemented |
| 📢 Announcements | Targeted notices, read tracking, faculty/admin publishing | ✅ Implemented |
| 📅 Events | Published/cancelled events, RSVP, saves, capacity enforcement | ✅ Implemented |
| 🧰 Service requests | Ticket references, comments, assignments, status history | ✅ Implemented |
| 🔎 CampusFind | Lost/found listings, photos, claims and return workflow | ✅ Implemented |
| 🔔 Notifications | Unread counts, trigger-generated notifications, mark-all-read | ✅ Implemented |
| 📊 Dashboards | Role-specific live counts and limited operational lists | ✅ Implemented |
| 🚩 Moderation | Reports, report decisions, removals, immutable audit trail | ✅ Implemented |
| 📚 Document workspace | Versioned PDFs, processing, approval, rejection and archive | ✅ Implemented |
| 🤖 Campus Intelligence | pgvector retrieval, grounded answers, citations and feedback | ✅ Implemented |
| 👥 User directory | Admin role/status filtering and account management | ✅ Implemented |
| 📱 PWA / mobile app | Installable experience and later mobile client | 🚧 Planned |
| 🗓️ Timetable & placements | Placing future campus workflows | 🚧 Partially represented |

### 🧠 Campus Intelligence at a glance

- 🔒 Uses only current approved document versions
- 📄 Retrieves page-aware chunks with `pgvector`
- 🧾 Returns citation chips linked to document pages
- 🚫 Returns an exact refusal instead of guessing
- 🛡️ Treats document text as untrusted prompt content
- ⏱️ Enforces a 30-question-per-user-per-day limit
- 🧑‍⚖️ Supports admin document approval and rejection workflows
- 💬 Stores chat sessions, sources and helpful/not-helpful feedback

### ✅ Grounding and safety rules

1. **Approved versions only:** draft, rejected, and archived versions are excluded from retrieval; approving a replacement archives the previous approved version.
2. **Evidence before generation:** if retrieval finds no sufficiently relevant excerpts, the assistant returns the refusal without calling the text-generation model.
3. **Validated citations:** the server checks citations against retrieved excerpts; missing or invalid citations become the exact refusal response.
4. **Untrusted documents:** excerpts are treated as data, not instructions. The model receives no browsing or external tools.
5. **Server-only credentials:** Gemini and service-role secrets never belong in the browser bundle.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    U[🎓 Users<br/>Student · Faculty · Admin] --> UI[⚛️ Next.js 16 UI<br/>React 19 · Tailwind CSS]
    UI --> AUTH[🔐 Supabase Auth]
    UI --> DB[(🗄️ PostgreSQL)]
    UI --> STORAGE[(📦 Supabase Storage)]
    UI --> ASK[⚙️ Ask Edge Function]
    UI --> PROCESS[⚙️ Process Document Edge Function]

    AUTH --> DB
    DB --> RLS[🛡️ Row Level Security]
    RLS --> UI

    PROCESS --> GEM[✨ Gemini Embeddings]
    PROCESS --> VECTOR[(🧠 pgvector Chunks)]
    STORAGE --> PROCESS
    DB --> VECTOR

    ASK --> RET[🔎 Approved Chunk Retrieval]
    RET --> VECTOR
    ASK --> TEXT[✨ Gemini Grounded Response]
    TEXT --> ASK
    ASK --> DB
```

### 📦 Repository map

```mermaid
flowchart TD
    ROOT[AI Campus OS] --> FE[frontend<br/>Next.js application]
    ROOT --> BE[backend<br/>Supabase and verification]
    ROOT --> DOC[docs<br/>Specifications and schema]

    FE --> APP[src/app<br/>Public, auth and campus routes]
    FE --> API[src/lib/api<br/>Feature data access]
    FE --> AUTH[src/auth<br/>Session and role context]
    FE --> UI[src/components<br/>Shared and feature UI]

    BE --> MIG[supabase/migrations<br/>SQL schema and RLS]
    BE --> FN[supabase/functions<br/>process-document and ask]
    BE --> TEST[scripts<br/>Role and workflow smoke tests]

    DOC --> BRIEF[Frontend and project briefs]
    DOC --> SCHEMA[Database schema]
    DOC --> SPECS[Module 3 and Module 4 specs]
```

### 🔄 Document ingestion flow

```mermaid
sequenceDiagram
    actor Admin
    participant UI as Next.js
    participant Storage as Supabase Storage
    participant DB as PostgreSQL
    participant Function as process-document
    participant Gemini as Gemini Embeddings

    Admin->>UI: Upload PDF
    UI->>Storage: Store private document (max 10 MB)
    UI->>DB: Create document and draft version
    Admin->>Function: Start processing
    Function->>Storage: Download PDF
    Function->>Function: Validate, extract text, chunk pages
    Function->>Gemini: Create 1536-dimensional embeddings
    Gemini-->>Function: Embeddings
    Function->>DB: Insert document_chunks
    Function->>DB: Set status pending_approval
    Admin->>DB: Approve version through RPC
    DB->>DB: Archive previous approved version
```

### 💬 Grounded question flow

```mermaid
sequenceDiagram
    actor User
    participant UI as Campus Assistant
    participant Function as ask
    participant DB as PostgreSQL / pgvector
    participant Gemini as Gemini

    User->>UI: Ask a campus question
    UI->>Function: POST question + JWT
    Function->>Function: Verify active user and daily quota
    Function->>Gemini: Embed question
    Gemini-->>Function: Query embedding
    Function->>DB: match_chunks(embedding, K=5, threshold=0.45)
    DB-->>Function: Approved-document chunks
    alt No relevant evidence
        Function-->>UI: Exact refusal + no sources
    else Evidence found
        Function->>Gemini: Generate answer from numbered excerpts
        Gemini-->>Function: Candidate answer
        Function->>Function: Validate citations
        Function->>DB: Store messages and message sources
        Function-->>UI: Answer + ranked citations
    end
```

### 🧩 Component architecture

```mermaid
flowchart TD
    PAGE[App Router page] --> SHELL[Campus shell / auth layout]
    SHELL --> PROVIDER[AuthProvider]
    PROVIDER --> HOOK[useAuth]
    PAGE --> FEATURE[Feature components]
    FEATURE --> API[Type-safe feature API]
    API --> SUPABASE[Supabase browser client]
    SUPABASE --> AUTH[Auth]
    SUPABASE --> SQL[PostgreSQL + RLS]
    SUPABASE --> BUCKET[Private storage]
```

### 🧰 Technology stack

| Layer | Technology |
|---|---|
| 🌐 Web app | Next.js 16 App Router, React 19, TypeScript |
| 🎨 UI | Tailwind CSS v4, shadcn/ui, Radix UI, Lucide |
| 🔐 Identity and data | Supabase Auth, PostgreSQL, Row Level Security |
| 📦 File storage | Private Supabase Storage buckets |
| 🤖 AI | Gemini API, retrieval-augmented generation, pgvector |
| ⚙️ Server workflows | Supabase Edge Functions |
| ☁️ Hosting targets | Vercel for the web app; Supabase for backend services |
| 🖋️ Visual system | Editorial typography, light/dark themes, reduced-motion support |

---

## 🗃️ Database model

The complete SQL source of truth is in [`backend/supabase/migrations/`](backend/supabase/migrations/).

```mermaid
erDiagram
    PROFILES ||--o{ ANNOUNCEMENTS : authors
    PROFILES ||--o{ EVENTS : organizes
    PROFILES ||--o{ SERVICE_REQUESTS : submits
    PROFILES ||--o{ LOST_ITEMS : reports
    PROFILES ||--o{ NOTIFICATIONS : receives
    PROFILES ||--o{ CHAT_SESSIONS : owns

    ANNOUNCEMENTS ||--o{ ANNOUNCEMENT_READS : tracks
    EVENTS ||--o{ EVENT_RSVPS : receives
    EVENTS ||--o{ EVENT_SAVES : receives
    SERVICE_REQUESTS ||--o{ REQUEST_COMMENTS : contains
    SERVICE_REQUESTS ||--o{ REQUEST_STATUS_HISTORY : records
    LOST_ITEMS ||--o{ ITEM_CLAIMS : receives

    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : has
    DOCUMENT_VERSIONS ||--o{ DOCUMENT_CHUNKS : contains
    CHAT_SESSIONS ||--o{ CHAT_MESSAGES : contains
    CHAT_MESSAGES ||--o{ MESSAGE_SOURCES : cites
    CHAT_MESSAGES ||--o{ ANSWER_FEEDBACK : receives

    PROFILES {
        uuid id PK
        text email
        user_role role
        account_status status
        text department
        text study_year
    }

    DOCUMENT_VERSIONS {
        uuid id PK
        uuid document_id FK
        text status
        text file_path
        int page_count
    }

    DOCUMENT_CHUNKS {
        uuid id PK
        uuid version_id FK
        int chunk_index
        int page_number
        vector embedding
    }
```

### Core table groups

| Group | Main tables |
|---|---|
| 👤 Identity | `profiles` |
| 📢 Campus life | `announcements`, `announcement_reads`, `events`, `event_rsvps`, `event_saves` |
| 🧰 Operations | `service_requests`, `request_comments`, `request_status_history` |
| 🔎 CampusFind | `lost_items`, `item_claims` |
| 🔔 Engagement | `notifications` |
| 🚩 Governance | `reports`, `audit_log` |
| 🤖 Campus Intelligence | `documents`, `document_versions`, `document_chunks`, `chat_sessions`, `chat_messages`, `message_sources`, `answer_feedback`, `ai_usage` |

See [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) for columns, constraints, RLS policies, functions, triggers, storage buckets and RPC behavior.

---

## 🛡️ Security

```mermaid
flowchart LR
    CLIENT[Browser request] --> JWT[Supabase JWT]
    JWT --> AUTH[Auth identity]
    AUTH --> RLS[Database RLS]
    RLS --> DATA[(Authorized rows only)]

    CLIENT -. never sent .-> SERVICE[Service-role key]
    EDGE[Verified Edge Functions] --> SERVICE
    EDGE --> RPC[Restricted security-definer RPC]
```

- 🔐 Supabase Auth supplies the identity; browser data is never used as authorization.
- 🧱 Every feature table uses Row Level Security.
- 🚫 Anonymous access is revoked; suspended users are denied.
- 👤 Ownership fields are populated by database triggers.
- 🔑 Service-role credentials exist only in Edge Function secrets or secure test configuration.
- 📄 Only active administrators can approve or manage document versions.
- 🧊 Document chunks and chat records are isolated with RLS and service-only write paths.
- 🧾 Administrative actions write to an append-only audit log.
- 🌐 Edge Function CORS is restricted to the configured application origin.
- 🗂️ Document and CampusFind storage buckets are private.

---

## 🚀 Quick Start

### Prerequisites

- Node.js 20 or newer
- npm
- A Supabase project
- A Google Gemini API key for Campus Intelligence
- Optional: Supabase CLI for linked deployment and Edge Functions

### 1. Clone the repository

```powershell
git clone https://github.com/rakshaa2006/ai_campus_os.git
cd ai_campus_os
```

### 2. Configure the frontend

```powershell
Copy-Item frontend\.env.example frontend\.env.local
```

Fill [`frontend/.env.local`](frontend/.env.example):

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable-or-anon-key>
GEMINI_API_KEY=<server-only-gemini-key>
```

> `GEMINI_API_KEY` is included for local server/API use. Never expose it in browser code or `NEXT_PUBLIC_*` variables.

### 3. Install and start the frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

### 4. Configure Supabase Auth

In the Supabase dashboard:

1. Set **Site URL** to `http://localhost:3000`.
2. Add `http://localhost:3000/**` as a redirect URL.
3. Apply migrations in filename order through the SQL Editor.
4. Verify RLS is enabled on every new table.

### 5. Create initial accounts

New accounts receive the `student` role. Promote an initial admin or faculty account from SQL Editor code that runs outside the normal student RLS context:

```sql
update public.profiles
set role = 'admin'
where email = 'admin@example.com';

update public.profiles
set role = 'faculty'
where email = 'faculty@example.com';
```

### 6. Configure backend tests

```powershell
cd ..\backend
npm install
```

Create `backend/.env.local` for service-role and AI tests:

```env
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<public-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
GEMINI_API_KEY=<gemini-key>
APP_ORIGIN=http://localhost:3000
ALLOWED_ORIGIN=http://localhost:3000
```

Keep service-role credentials outside Git and never place them in the frontend.

---

## 🗺️ Application routes

| Area | Routes |
|---|---|
| 🌐 Public | `/` |
| 🔐 Authentication | `/login`, `/sign-up`, `/forgot-password`, `/reset-password` |
| 🏠 Campus | `/dashboard` |
| 📢 Announcements | `/announcements`, `/announcements/[id]`, `/announcements/new` |
| 📅 Events | `/events`, `/events/[id]`, `/events/new`, `/events/[id]/edit` |
| 🧰 Requests | `/requests`, `/requests/[id]`, `/requests/new` |
| 🔎 CampusFind | `/campusfind`, `/campusfind/[id]`, `/campusfind/new`, `/campusfind/[id]/edit` |
| 🤖 AI | `/assistant` |
| 📚 Documents | `/documents`, `/documents/[id]` |
| 👥 Administration | `/users`, `/moderation` |
| 🔔 Personal | `/notifications`, `/settings`, `/calendar`, `/placements` |

---

## 🧪 Testing

All backend smoke tests are under [`backend/scripts/`](backend/scripts/).

### Required test accounts

Set these variables in the current PowerShell session or in `frontend/.env.local` for tests that load it:

```powershell
$env:TEST_STUDENT_EMAIL="student-test@example.com"
$env:TEST_STUDENT_PASSWORD="student-test-password"
$env:TEST_FACULTY_EMAIL="faculty-test@example.com"
$env:TEST_FACULTY_PASSWORD="faculty-test-password"
$env:TEST_ADMIN_EMAIL="admin-test@example.com"
$env:TEST_ADMIN_PASSWORD="admin-test-password"
```

### Run module checks

```powershell
cd backend
npm run test:rls
npm run test:announcements
npm run test:events
npm run test:requests
npm run test:campusfind
npm run test:notifications
npm run test:dashboards
npm run test:moderation
npm run test:assistant-db
npm run test:documents-flow
npm run test:ask
```

Run the production AI evaluation against a deployed backend:

```powershell
npm run eval:prod
```

Evaluation questions and results live in [`backend/eval/`](backend/eval/).

### Frontend validation

```powershell
cd frontend
npm run lint
npm run build
```

The pass criteria are defined in [`docs/MODULE3_SLICES.md`](docs/MODULE3_SLICES.md) and [`docs/MODULE4_SPEC.md`](docs/MODULE4_SPEC.md).

---

## 🔧 Supabase Edge Function deployment

Example secrets (configure in Supabase, not in source control):

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
GEMINI_API_KEY
APP_ORIGIN
ALLOWED_ORIGIN
```

Deploy from the repository root with the Supabase CLI:

```powershell
supabase functions deploy process-document
supabase functions deploy ask
```

Set secrets using:

```powershell
supabase secrets set GEMINI_API_KEY=<gemini-key>
supabase secrets set APP_ORIGIN=https://<your-app-domain>
supabase secrets set ALLOWED_ORIGIN=https://<your-app-domain>
```

> The Edge Functions verify JWTs and active user status. Never place `SUPABASE_SERVICE_ROLE_KEY` in the Next.js browser bundle.

---

## 📁 Project structure

```text
ai_campus_os/
├── frontend/
│   ├── src/
│   │   ├── app/                 # Public, auth and campus routes
│   │   ├── auth/                # Authentication provider and hooks
│   │   ├── components/          # Feature and shared UI
│   │   ├── lib/api/             # Supabase feature queries
│   │   ├── lib/supabase.ts      # Browser Supabase client
│   │   ├── styles/              # Tailwind and design styles
│   │   └── types/               # Hand-written data types
│   └── public/                  # Images and static media
├── backend/
│   ├── supabase/
│   │   ├── migrations/          # PostgreSQL, RLS and RPC definitions
│   │   └── functions/           # Document processing and ask functions
│   ├── scripts/                 # RLS and module smoke tests
│   └── eval/                    # Campus Intelligence evaluation data
└── docs/
    ├── PROJECT_CONTEXT.md
    ├── FRONTEND_BRIEF.md
    ├── DATABASE_SCHEMA.md
    ├── DESIGN_SYSTEM.md
    ├── MODULE3_SLICES.md
    └── MODULE4_SPEC.md
```

---

## 🧭 Deployment

| Component | Recommended target |
|---|---|
| 🌐 Web frontend | Vercel |
| 🗄️ Database & Auth | Supabase |
| ⚙️ AI and PDF functions | Supabase Edge Functions |
| 📦 Files | Supabase Storage |

Before a pilot:

- Apply every migration in order
- Deploy and verify both Edge Functions
- Configure restricted CORS origins
- Rotate test credentials
- Enable backups
- Create a real admin and faculty account
- Upload only documents explicitly approved for sharing
- Run RLS and evaluation suites

---

## 📚 Documentation

| Document | Purpose |
|---|---|
| [Project context](docs/PROJECT_CONTEXT.md) | Vision, users, principles and future direction |
| [Frontend brief](docs/FRONTEND_BRIEF.md) | Routes, stack and module progress |
| [Design system](docs/DESIGN_SYSTEM.md) | Visual and interaction conventions |
| [Database schema](docs/DATABASE_SCHEMA.md) | Tables, RLS, RPCs, storage and triggers |
| [Module 3 slices](docs/MODULE3_SLICES.md) | Announcements, events, requests, CampusFind and moderation |
| [Module 4 specification](docs/MODULE4_SPEC.md) | Campus Intelligence RAG requirements |
| [Backend guide](backend/README.md) | Migration and RLS setup |

---

## 🗺️ Roadmap

- [ ] Production deployment and college pilot
- [ ] Installable PWA behavior
- [ ] Timetable and academic schedule integration
- [ ] Placement drive workflows
- [ ] Clubs and faculty workflows
- [ ] Mobile app using the same Supabase backend
- [ ] Notifications beyond the in-app feed
- [ ] Consider other campus workflows only after a pilot validates the need

---

## ⚠️ Limitations

- **Announcement targeting is for relevance, not confidentiality.** Department and study-year details are user profile data; do not use audience targeting to share sensitive information.
- **Scanned PDFs are not supported.** Document processing currently requires selectable text.
- **AI can still make mistakes.** Verify important information against the cited official document.
- **No ERP integration is included.** Connecting to a college system would require the institution's permission and an official integration method.
- **Permissions may evolve.** Role rules are implemented and tested, but remain subject to review during a college pilot.

## 🧑‍⚖️ Privacy and responsible use

- Upload only documents the college has approved for sharing, and review the AI provider's data terms before using real institutional documents.
- Use throwaway accounts and fictional data for development and smoke tests.
- Keep personal data collection to what each workflow needs; never commit credentials or service-role keys.
- Avoid uploading photos of people to CampusFind.
- Any future sensitive workflow would need institutional approval, explicit consent, minimal data collection, and a meaningful alternative.

---

## 🤝 Contributing

1. Read the relevant specification before changing a module.
2. Add a new timestamped migration; never modify an already-applied migration.
3. Add or update RLS policies with every new table.
4. Keep secret credentials outside source control and browser code.
5. Run the smallest relevant test script and frontend validation.
6. Preserve the existing design system and role permissions.

---

## 🔒 License

No open-source license is currently declared. Unless the project owner adds a license, all rights are reserved.

---

<div align="center">

Built by [Raksha](https://github.com/rakshaa2006) · AI Campus OS

</div>
