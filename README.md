# AI Campus OS

A role-based engineering campus platform for students, faculty, and administrators. Its core differentiator is **Campus Intelligence**, an AI assistant that answers questions **only from approved college documents** and displays source citations.

> **Status:** Active development (Module 1 UI complete with mock data; Module 2 backend/identity in progress).

## Repository Structure

- `.agent/rules/`: Workspace guidance and constraints for coding agents.
- `docs/`: Product brief ([`FRONTEND_BRIEF.md`](docs/FRONTEND_BRIEF.md)), design tokens ([`DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md)), database schema ([`DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md)), and [`PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md).
- `frontend/`: Next.js 16 (App Router, TypeScript, Tailwind CSS v4, shadcn/ui) web application.
- `backend/`: PostgreSQL/Supabase SQL migrations, RLS security checks, and future Edge Functions.

## Getting Started

### Frontend

```powershell
cd frontend
copy .env.example .env.local
# Fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in frontend/.env.local
npm install
npm run dev
```

Open `http://localhost:3000`.

### Backend (Supabase & RLS Verification)

See [`backend/README.md`](backend/README.md) for instructions on running `backend/supabase/migrations/20261208000000_profiles_and_roles.sql` and executing `backend/scripts/test-rls.mjs`.

## Security

Never commit secrets or `.env.local` files. Public client env vars (`NEXT_PUBLIC_*`) rely on Supabase Row Level Security (`public.profiles` policies) for access control.

## Author

Built by [Raksha](https://github.com/rakshaa2006).
