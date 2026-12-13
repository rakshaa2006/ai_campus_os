# AI Campus OS — Design System ("The Register")

## Aesthetic Direction

Editorial institutional register: warm paper surfaces in light mode, dark charcoal ink in dark mode, 1px hairline rules instead of drop shadows, tabular monospace metadata, and one seal-red accent mark leading sections.

## Typography

Configured in `frontend/src/app/layout.tsx` via `next/font/google` and mapped in `frontend/src/app/globals.css`:

- **Display / Editorial (`--font-display`, `--font-serif`, `--font-heading`):** `Source Serif 4` (regular & italic) — used for `.page-title`, `.stat-number`, italic `.eyebrow` markers, and `.lede`.
- **Body (`--font-sans`):** `Archivo` — clean sans-serif for interface copy and controls.
- **Metadata / Machine voice (`--font-mono`):** `JetBrains Mono` — used for `.mono-label` (10.5px uppercase, `0.12em` tracking) and `.mono-data` (`tabular-nums`).

## Color Tokens (`frontend/src/app/globals.css`)

Defined in OKLCH across `:root` (light) and `.dark` (dark):

| Token | Light (`:root`) | Dark (`.dark`) | Role |
|---|---|---|---|
| `--background` | `oklch(0.958 0.011 84)` | `oklch(0.168 0.008 68)` | Base page canvas |
| `--foreground` | `oklch(0.208 0.014 62)` | `oklch(0.938 0.010 86)` | Primary text & ink |
| `--card` | `oklch(0.984 0.007 86)` | `oklch(0.206 0.009 68)` | Surface panels |
| `--popover` | `oklch(0.988 0.006 86)` | `oklch(0.226 0.009 68)` | Menus & dialogs |
| `--primary` | `oklch(0.208 0.014 62)` | `oklch(0.938 0.010 86)` | Primary action fill |
| `--accent-foreground` | `oklch(0.412 0.126 27)` | `oklch(0.792 0.104 32)` | Seal-red rule & mark accent |
| `--destructive` | `oklch(0.47 0.171 27)` | `oklch(0.686 0.152 26)` | Destructive / error state |
| `--success` | `oklch(0.44 0.098 150)` | `oklch(0.762 0.116 152)` | Approved / positive status |
| `--warning` | `oklch(0.5 0.104 67)` | `oklch(0.79 0.126 78)` | Pending / warning status |
| `--info` | `oklch(0.42 0.086 249)` | `oklch(0.742 0.098 236)` | Informational banners |
| `--border` | `oklch(0.208 0.014 62 / 0.145)` | `oklch(0.938 0.010 86 / 0.145)` | 1px hairline rules |

## Shape, Layout & Isolation

- **Radii:** Tight editorial geometry (`--radius: 2px`, `--radius-badge: 2px`, `--radius-lg: 3px`, `--radius-2xl: 4px`).
- **Landing isolation:** Marketing styles live in `frontend/src/styles/landing.css` under `.landing` (`color-scheme: light`) so dark/light switching inside the app never alters `/`.
- **App shell refinements:** `frontend/src/styles/app-ui.css` scopes `.app-experience` rules (ruled `.settings-section` blocks, `.assistant-chat-shell`, `.ledger` metrics).
- **Motion & A11y:** CSS-only `.animate-entrance` (`420ms`) and `.stagger-1`..`5`, disabled under `prefers-reduced-motion: reduce`; 2px `--ring` focus outlines on `:focus-visible`.
