# GEMINI.md — Project Rules & Standards for ThymeLine

This file defines mandatory rules, coding standards, and repository workflows for any AI coding agent working on **ThymeLine** (`thanksgiving-scheduler`, formerly HarvestLine).

For full project context, intent, and architecture, read [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) first.

---

## 1. Mandatory Repo Check-In Protocol

**Before reading, planning, or editing any code** at the start of a conversation—or whenever significant time has elapsed since the last action—you MUST check in with the Git repository:

1. Run `git status` to inspect any uncommitted local changes.
2. Run `git fetch origin` and compare local `main` against `origin/main` (`git log -n 5 --oneline --decorate` and `git rev-list --left-right --count HEAD...origin/main`).
3. If `origin/main` is ahead and the working tree is clean, pull updates (`git pull --ff-only`) before making changes.
4. If there are uncommitted changes or diverged branches, inspect them and confirm with the user before overwriting or resetting anything.
5. Never force-push (`git push --force`) or discard uncommitted user work without explicit approval.

---

## 2. Tech Stack & Dependencies

- **Framework**: React 19 + TypeScript (`strict` mode) + Vite
- **Styling**: Vanilla CSS with CSS custom properties in `src/index.css` (do **not** introduce TailwindCSS or CSS-in-JS libraries unless explicitly requested).
- **Icons**: `lucide-react`
- **Audio & Speech**: Browser-native Web Audio API (`AudioContext`) and Web Speech API (`speechSynthesis`) — zero external audio asset dependencies so the app works offline.
- **Notifications**: Browser `Notification` API (`src/notifications.ts`).
- **Persistence**: Browser `localStorage` (`thymeline_workspace_v1`, `thymeline_settings_v1`) + JSON import/export + optional Cloudflare R2/KV sync (`functions/api/sync.ts`).

---

## 3. File Structure

```text
thanksgiving-scheduler/
├── GEMINI.md                   # Agent rules, git check-in protocol & coding standards
├── PROJECT_OVERVIEW.md         # Full project intent, architecture & scheduler math
├── CHANGELOG.md                # Release history (SemVer)
├── README.md                   # Quick start & local run instructions
├── index.html                  # Entry HTML + Google Fonts + PWA manifest/icon meta tags
├── public/
│   ├── manifest.webmanifest    # Installable Web App Manifest
│   ├── sw.js                   # Static app-shell Service Worker (bypasses /api/* & blob:/data:)
│   └── *.svg, *.png            # Branded Herb Sage favicon & PWA/Apple touch icons
├── functions/
│   └── api/sync.ts             # Cloudflare Pages Function for R2/KV workspace sync
└── src/
    ├── main.tsx                # React root mount
    ├── index.css               # Design tokens, split-view layout, Timeline, Dish Board & modal styles
    ├── App.tsx                 # Top-level state, 1s timer/alarm loop, undo stack, split view
    ├── types.ts                # Core TypeScript interfaces (Appliance, MealItem, MealEvent, etc.)
    ├── scheduler.ts            # Deterministic backward/forward scheduler, preheat estimation & pull-up
    ├── prepAhead.ts            # Pure Prep-Ahead candidate heuristics & lead-time formatters
    ├── groceryList.ts          # Pure offline ingredient parser, unit converter & consolidator
    ├── dishColors.ts           # Dish accent color palette and deterministic color lookup
    ├── defaultData.ts          # Default kitchen appliances (with preheat baselines) & sample menu
    ├── workspace.ts            # Multi-event workspace persistence & migration helpers
    ├── recipeScaler.ts         # Deterministic ingredient/servings scaler & recipe URL validator
    ├── planFormatter.ts        # Clean chronological / per-dish text plan formatter
    ├── audio.ts                # Web Audio API alarm synthesizer & SpeechSynthesis helper
    ├── notifications.ts        # Browser Notification API helper & permission management
    ├── pwa.ts                  # Production-only Service Worker registration & update prompt helper
    ├── sync.ts                 # Cloudflare R2/KV sync API client, history & rollback helpers
    ├── syncMerge.ts            # Pure 3-way smart merge & workspace diff summarizer
    ├── gemini.ts               # Gemini prompt builder, skill instructions, JSON importer & API client
    └── components/
        ├── DishBoard.tsx       # Default right-pane scrollable dish columns with synced timers/check-offs
        ├── InlineTimeRange.tsx # Shared inline start/end time editor & quick Unpin control
        ├── PrepAheadView.tsx   # Pre-meal-day Prep-Ahead vertical dish lanes with lead-time filter
        ├── GroceryListView.tsx # Consolidated grocery list with Pantry Check, Shopping Mode & extras
        ├── MobileCompanionView.tsx # Second-screen phone companion view (Grocery, Recipes, Timeline, Prep)
        ├── GanttTimeline.tsx   # Optional appliance-lane Gantt chart, SVG dependency arrows, NOW playhead
        ├── EventManagerModal.tsx # Browse, create, edit details/notes, duplicate & delete events
        ├── StepModal.tsx       # Add/edit/duplicate/delete cooking step modal
        ├── MealItemModal.tsx   # Add/edit dish, notes, color swatch, scaling & Gemini processing
        ├── MealLibraryModal.tsx # Browse & import reusable dishes across events
        ├── ApplianceModal.tsx  # Configure appliances, capacities, modes & preheat baselines
        ├── GeminiModal.tsx     # Prompt copy/paste JSON import, Gemini API evaluator & JSON export
        ├── SyncModal.tsx       # Auto-Sync controls, conflict resolution, checkpoints & version rollback
        ├── SettingsModal.tsx   # Credentials, Auto-Sync, audio/voice/notification tests & clock mode
        └── PrintPlanModal.tsx  # View, copy, pop out, or print clean text meal plans
```

### Placement Rules
- Keep **pure scheduling/domain logic** in `src/scheduler.ts` (no React or DOM dependencies) so it remains deterministic, fast, and testable.
- Keep **UI components** in `src/components/` as focused functional components typed with explicit `interface *Props`.
- Keep **all styling** in `src/index.css` using existing CSS variables (`--bg-*`, `--ink-*`, `--accent-*`, `--status-*`).

---

## 4. Coding Standards

- **TypeScript**:
  - Maintain strict typing; avoid `any`. Use `import type` for type-only imports (`verbatimModuleSyntax` / `tsconfig.app.json`).
  - Remove unused imports and variables (`noUnusedLocals` is enforced by `tsc -b`).
- **React**:
  - Functional components and hooks only.
  - Derive computed schedule state via `useMemo` from `(steps, appliances, targetDinnerMin, nowMin, options)` rather than duplicating derived timing fields in state.
  - Keep state updater callbacks (`setState((prev) => ...)`) pure without side effects used after the call.
  - Push a snapshot via `pushUndo(label)` before any user-initiated mutation (starting/extending/completing/editing/deleting steps, changing dinner time, updating appliances, or importing).
- **UI & CSS**:
  - Use `tabular-nums` (`.mono`) on all timers, durations, and timestamps to prevent layout jitter.
  - Any modal containing a `<form>` must keep `.modal-header` and `.modal-footer` pinned (`flex-shrink: 0`) while `.modal-body` scrolls (`flex: 1; min-height: 0; overflow-y: auto;`).
- **Comments & Docs**:
  - Preserve existing docstrings and comments unrelated to your changes.
  - **Mandatory Rule**: Keep project documentation (`PROJECT_OVERVIEW.md`, `CHANGELOG.md`, `README.md`, and `GEMINI.md` when workflows or standards change) up to date **as work is done** whenever data models, scheduling behavior, UI capabilities, or Gemini integrations change.

---

## 5. Versioning & Release Standards

- **Single Source of Truth**: The application version lives in `package.json` (`"version"`) and is injected into the client bundle at build time as `__APP_VERSION__` via `vite.config.ts` (declared in `src/vite-env.d.ts`) and displayed in `SettingsModal.tsx`.
- **Semantic Versioning (`MAJOR.MINOR.PATCH`)**:
  - **`MAJOR`**: Breaking data-model changes, full rebrands, or major architectural overhauls.
  - **`MINOR`**: New backwards-compatible features (e.g., new modals, scheduler capabilities, sync features, AI tools).
  - **`PATCH`**: Bug fixes, CSS/UI polish, documentation updates, or dependency/model string updates.
- **Release Checklist**:
  1. Bump `"version"` in `package.json` before pushing a release commit.
  2. Add a dated entry to `CHANGELOG.md` summarizing changes.
- **Gemini Skill Versioning (`GEMINI_SKILL_VERSION`)**:
  - `GEMINI_SKILL_VERSION` in `src/gemini.ts` tracks the version of the copyable Gemini Gem/Skill prompt (`buildGeminiSkillInstructions`) and is displayed in `GeminiModal.tsx` and inside the generated skill header.
  - **Mandatory Rule**: Whenever changes to the app affect the `MealItem`/`MealStep` JSON import schema, appliance/mode rules, or scheduling behavior that the Gemini Skill should reflect, you MUST update `buildGeminiSkillInstructions()` in `src/gemini.ts`, bump `GEMINI_SKILL_VERSION`, and **explicitly alert the user** in your response that the Gemini Skill was updated (with the new version number) so they can re-copy it into their Gemini Gem.

---

## 6. Verification Before Finishing

Before reporting work complete or pushing to `origin`:
1. Run `npm run build` (`tsc -b && vite build`) and ensure it exits with code `0`.
2. Run `npm run lint` (`oxlint`) and ensure 0 warnings and 0 errors.
3. If you modified UI or scheduling logic, verify in the running dev server (`npm run dev`) that:
   - Modals scroll properly on smaller viewports and do not accidentally dismiss on backdrop click.
   - Extending a running timer (`+5m` / `+10m`) or letting it hit `00:00` cascades downstream steps and updates the projected dinner delta.
   - Active timers, check-offs, and dish colors stay synced across Active Timers, Vertical Timeline, and Dish Board.
   - Test Bell, Test Voice, and Test Notification in Settings work without console errors.
