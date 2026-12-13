# AI Campus OS — Frontend Brief

## Overview

AI Campus OS is a role-based engineering campus platform serving three personas (`student`, `faculty`, `admin`) across announcements, events, CampusFind (lost and found), service requests, placements, notifications, document workflows, moderation, and **Campus Intelligence** (an assistant grounded in approved college documents with source citations).

## Stack & Structure (`frontend/`)

- **Framework:** Next.js 16.4.5 App Router (`cacheComponents: true`, `partialPrefetching: true`), React 19, TypeScript.
- **Styling & UI:** Tailwind CSS v4 (`@tailwindcss/turbopack`), shadcn/ui (`radix-nova`, `radix-ui`), Lucide icons, `next-themes`, `sonner`.
- **Auth & Data:** `@supabase/supabase-js` client in `src/lib/supabase.ts`, `AuthProvider` and `useAuth` in `src/auth/AuthProvider.tsx`, types in `src/types/`.
- **Temporary Mock Data:** `src/data/mock-data.ts` (progressively replaced by `src/lib/api/` modules; mock document and mock assistant data removed in Module 4).

## Routes

### Public & Authentication (`src/app/`)
- `/` (`page.tsx`): Public editorial landing page (`src/components/landing/*`, scoped under `.landing` in `src/styles/landing.css`).
- `/login`, `/sign-up`, `/forgot-password` (`src/app/(auth)/*`): Editorial split-screen authentication shell (`AuthHero` + form card).

### Authenticated Campus Shell (`src/app/(app)/*`)
- `/dashboard`: Role-tailored overview (`student`, `faculty`, `admin`).
- `/announcements`: Campus notice board with category filtering.
- `/events`: Campus schedule and RSVP tracking.
- `/placements`: Placement drives, eligibility, and preparation sessions.
- `/campusfind`: Lost & found listings and reporting dialog (student/admin).
- `/requests`: Service desk ticket submission and tracking.
- `/assistant`: Campus Intelligence chat with citation links and source drawer/panel.
- `/documents` & `/documents/[id]`: Document library and approval/version inspection (admin).
- `/users`: Admin user directory with role/status filtering and management actions.
- `/moderation`: Admin content moderation queue.
- `/notifications` & `/settings`: Role-aware notification feed and user profile/appearance preferences.

## Module Progress

- **Module 1 (Frontend UI with mock data):** Built across `frontend/src/`.
- **Module 2 (Backend & Identity):** Implemented across `backend/supabase/migrations/20261208000000_profiles_and_roles.sql`, `frontend/src/lib/supabase.ts`, `frontend/src/types/profile.ts`, `frontend/src/auth/`, auth pages (`/login`, `/sign-up`, `/forgot-password`, `/reset-password`), and live `/users` admin management.
- **Module 3 (Core Campus Modules):** Announcements, events, CampusFind, service requests, notifications, dashboards, and moderation live via Supabase RLS and `frontend/src/lib/api/`.
- **Module 4 (Campus Intelligence):** Versioned documents (`documents`, `document_versions`, `document_chunks`), pgvector `match_chunks`, Edge Functions (`process-document`, `ask`), daily `ai_usage` cap, and live `/documents`, `/documents/[id]`, and `/assistant` flows.
