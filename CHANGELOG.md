# Changelog

All notable changes to **ThymeLine** (formerly HarvestLine) are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.25.3] — 2026-12-29

### Changed
- **Gemini Primary Model (`src/gemini.ts`, `PROJECT_OVERVIEW.md`)**:
  - Added `gemini-4-helium` as the first attempted model in `GEMINI_MODELS`, with `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` retained as fallbacks.

---

## [2.25.2] — 2026-12-27

### Fixed
- **Wall-Clock Timer Anchoring (`timerEndAt`) Across Tab Sleep, Reload & Sync (`src/types.ts`, `src/scheduler.ts`, `src/workspace.ts`, `src/sync.ts`, `src/syncMerge.ts`, `src/App.tsx`)**:
  - Added `MealStep.timerEndAt` (epoch ms when a running timed step is expected to hit `00:00`) and pure helpers `getLiveRemainingSec` and `computeRemainingSecFromStart` so countdowns derive directly from wall-clock time instead of decrementing by `1` per tick.
  - Added `syncWorkspaceTimers()` on `localStorage` load plus `visibilitychange` / `focus` wake-up resync in `App.tsx`, preventing backgrounded tabs, sleeping devices, or page reloads from stretching running bars beyond their planned duration.
  - Upgraded cloud sync (`prepareWorkspaceForPush`, `hydrateWorkspaceAfterPull`) and 3-way merge (`mergeStep`) to preserve `timerEndAt` and prefer intentional timer shifts (`> 5s`) on concurrent running steps.
  - Fixed unassigned running/paused untimed steps (`requiresTimer === false`) to compute end time from planned duration consistently with assigned steps, and cleared `timerEndAt`/`timerSyncedAt` on step/event/library duplication.
- **Active-Step Duration, Start/End Time Editing & Live Timer Controls (`src/components/StepModal.tsx`, `src/components/MealItemModal.tsx`, `src/App.tsx`, `src/index.css`)**:
  - Fixed `StepModal` resetting `remainingSec` to a full `dur * 60` countdown starting from now whenever `Expected Duration` was edited on a running/paused step. Changing duration or `Actual Start Time` now recalculates remaining time relative to `actualStartMin` (while raising the duration input max to `1440` min).
  - Added a **Live Timer & Start Time** panel to `StepModal` for active steps (exposing `Actual Start Time`, `Time Remaining (min)`, projected start–end span, and a one-click drift alert button to **Sync to Start + Duration**), and hid `Manual Start Time` while a step is active.
  - Fixed `commitInlineTimeEdit` on running/paused steps to recalculate `remainingSec` / `timerEndAt` when editing either start time or projected end time inline (and show accurate toast feedback).
  - Updated `MealItemModal` (`handleEstimateCookTime`, `handleApplySuggestedStepUpdates`) to preserve elapsed cook time on active steps, and guarded both `handleSaveStep` and `handleSaveMealItem` against overwriting live ticking timers with stale modal snapshots.

---

## [2.25.1] — 2026-12-21

### Fixed
- **Mobile Companion Viewport Lock & Persistent Top/Bottom Bars (`index.html`, `src/index.css`)**:
  - Replaced `height: 100vh` on `.app-shell` with `height: 100%; height: 100dvh;` and locked `html, body, #root` to `100dvh` with `overflow: hidden` and `overscroll-behavior: none` so mobile browser chrome (iOS Safari / Android Chrome toolbars) no longer makes the outer page taller than the visible viewport.
  - Anchored `.companion-shell` via `position: fixed; inset: 0;` (`z-index: 1`) so both `.companion-top-bar` and `.companion-bottom-nav` remain simultaneously visible regardless of scroll position.
  - Added `viewport-fit=cover` to `index.html` and full safe-area inset padding on `.companion-top-bar` and `.companion-bottom-nav`, plus `max-height: 90dvh` on `.modal-card`.
  - Removed the redundant nested scroll container on `.companion-shell .grocery-view` so `.companion-body` (`flex: 1 1 0%; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch;`) acts as the single smooth scroll container across all 4 Companion tabs.

---

## [2.25.0] — 2026-12-21

### Added
- **Auto-Sync Across Devices (`src/App.tsx`, `src/sync.ts`, `src/types.ts`, `src/workspace.ts`, `src/components/SyncModal.tsx`, `src/components/SettingsModal.tsx`, `src/components/MobileCompanionView.tsx`, `src/index.css`)**:
  - Enabled **Auto-Sync** by default once a family sync passcode is configured (`AppSettings.autoSyncEnabled`), toggleable anytime in **Sync** and **Settings**.
  - Runs debounced background pushes (~3s after edits, skipping 1s countdown ticks so running timers never loop), silent pulls on app load, tab focus, `visibilitychange`, and reconnect (`online`), plus a lightweight 30-second version poll (`GET /api/sync?meta=1`) while active.
  - Shows live sync state (`syncing`, `pending`, `synced`, `offline`, `conflict`, `error`) with spinning/offline icons and conflict/dirty indicator dots in both the desktop top bar and Mobile Companion Mode.
  - Stamps `timerSyncedAt` on running timed steps during push and compensates elapsed time on pull so live countdown timers stay accurate across devices.
- **3-Way Smart Merge & Conflict Resolution (`src/syncMerge.ts`, `src/components/SyncModal.tsx`)**:
  - Tracks the last cleanly synced baseline (`thymeline_last_synced_workspace_v1`) and runs a pure 3-way merge on concurrent edits—auto-merging non-overlapping changes (e.g., phone Grocery check-offs alongside desktop recipe edits, or metadata edits alongside separate step updates) while preserving each device's `activeEventId`.
  - Only pauses Auto-Sync to prompt (**Use Cloud** vs. **Keep Mine & Push**) with an itemized diff list when both devices edit the exact same field/step concurrently.
- **Cloud Version History, Checkpoints & Non-Destructive Rollback (`functions/api/sync.ts`, `src/sync.ts`, `src/components/SyncModal.tsx`)**:
  - Added versioned snapshot storage compatible with both R2 (`THYMELINE_BUCKET`) and KV (`THYMELINE_KV`), retaining the last **25** auto-sync revisions (coalescing rapid same-device edits within 5 minutes anchored on `createdAt`) plus up to **15** pinned manual checkpoints (e.g., *"Before Thanksgiving Day"*).
  - Added `GET ?meta=1`, `GET ?history=1`, `GET ?version=<id>`, and `POST` actions (`restore`, `pin`, `deleteSnapshot`). Restoring preserves the current cloud state in history and writes a new latest version (`remoteVersion + 1`) so rollbacks themselves are reversible.
  - Added **Save Checkpoint**, **Preview** (workspace diff summary via `summarizeWorkspaceDiff`), **Pin**, inline-confirmed **Restore**, and checkpoint deletion in `SyncModal`.

---

## [2.24.0] — 2026-12-20

### Added
- **Partial On-Hand ("Have Some") Pantry Deduction (`src/groceryList.ts`, `src/types.ts`, `src/components/GroceryListView.tsx`, `src/components/MobileCompanionView.tsx`, `src/App.tsx`, `src/index.css`)**:
  - Added `Have some` inline editor in **Pantry Check** mode on shared, per-dish, and manual grocery items so you can enter how much you already have (e.g., `2 sticks` of butter or `1 cup` of broth).
  - Deterministically subtracts compatible volume (`tsp`/`tbsp`/`cup`/`stick`/etc.), weight (`oz`/`lb`/`g`/`kg`), and count units from the total needed (including `+ Extra`), displays a **`Have <amount>`** pill alongside the reduced remaining quantity, and auto-marks the item **`Have`** when the pantry amount fully covers the total.
  - Added `computeRemainingFromText()` so **Smart Consolidated** and **Manual** items support the same unit-aware deduction, and updated Copy/Print formatting (`formatGroceryListText`) to reflect remaining amounts and `[have ...]` notes.

### Fixed
- **`+ Extra` Editor Cancel Option (`src/components/GroceryListView.tsx`)**:
  - Added an explicit **`Cancel`** button and `Escape` key handling to the inline `+ Extra` editor (and to the new `Have some` editor) so you can back out without saving changes.

### Docs
- Added **Auto-Sync & Versioned Rollback** to the roadmap in `PROJECT_OVERVIEW.md`.

---

## [2.23.0] — 2026-12-20

### Added
- **Mobile View & Companion Mode (`src/components/MobileCompanionView.tsx`, `src/components/SettingsModal.tsx`, `src/App.tsx`, `src/index.css`)**:
  - Auto-activates on phone-width viewports (`<= 768px`) with a persistent **`Auto (≤ 768px)` | `Companion Mode` | `Full View`** selector in `SettingsModal`, a **`Switch to Full View`** item in the Companion `⋯` menu, and a **`Companion`** return button in the Full View header on phone screens.
  - Features a thumb-friendly 4-tab fixed bottom navigation bar (**`Grocery`** | **`Recipes`** | **`Timeline`** | **`Prep`**) with live badges (remembers last-used tab, defaulting to **Grocery**), a slim top bar (Event selector, target serve pill, Sync icon with unsynced dot, `⋯` menu), and safe-area inset support for installed PWAs.
  - Adds a pinned **Mini Active Timers Strip** across all 4 tabs whenever timers are running/paused (with `Silence`, `+5m`, `Pause`/`Resume`, and `Done`).
  - Adds a purpose-built **Recipes** reader tab with search, collapsible Event Notes, scaled ingredients with tap-to-strike check-off, instructions/notes, prep-ahead notes, scheduled steps, and new-tab **`Recipe`** links.
  - Keeps **Grocery**, **Timeline** (including the Unfinished Prep-Ahead recovery banner), and **Prep** (with lead-time filter) fully interactive for second-screen kitchen & in-store use while hiding heavy planning editors.

---

## [2.22.0] — 2026-12-20

### Added
- **Meal Grocery List Workspace (`src/groceryList.ts`, `src/components/GroceryListView.tsx`, `src/types.ts`, `src/App.tsx`, `src/index.css`)**:
  - Added a 4th tab in the right-pane switcher: **`Dish Board` | `Prep-Ahead` | `Grocery` | `Gantt`** with a live pending-to-buy count badge.
  - Added a pure deterministic offline parser & unit consolidator (`buildGroceryList`, `parseIngredientLine`, `parseQuantityAndUnit`) that scales recipes by `portionMultiplier`, converts compatible volume (`tsp`/`tbsp`/`fl oz`/`cup`/`pint`/`quart`/`gal`/`ml`/`L`/`stick`), weight (`oz`/`lb`/`g`/`kg`), and count units, and automatically merges recurring ingredients (e.g., **Butter** shown as cups + sticks) under **Shared Ingredients** with per-dish breakdown chips while placing dish-specific items under each dish heading.
  - Added **`Pantry Check` | `Shopping Mode`** toggle: mark on-hand items as `Have` in Pantry Check, then switch to Shopping Mode to hide `Have` items and check off items as `Bought` while you shop.
  - Added inline **`+ Extra`** editors on every item to increase needed quantity for side uses (e.g., `+ 1 stick — for the table`) without losing the recipe breakdown, plus a quick **Add Manual Item** bar for unattached items (e.g., `Parmesan cheese — 1 wedge — optional topping`).
  - Added **Copy** and **Print** support respecting the active mode (`formatGroceryListText`), plus sample ingredients (`DEFAULT_SAMPLE_INGREDIENTS` in `src/defaultData.ts`) attached automatically on **Load Sample Menu**.
- **Optional Gemini Smart Consolidate (`src/gemini.ts`)**:
  - Added `consolidateGroceryListWithGemini()` and a **Smart Consolidate** button in `GroceryListView` for tricky phrasing or extracting ingredients from dishes with raw notes only, with stale-snapshot detection (`sourceHash`) and one-click **Revert to Live List**.

---

## [2.21.1] — 2026-12-20

### Fixed
- **Clear Dish, Step & Diff Labels in Gemini Schedule Optimizer (`src/components/GeminiModal.tsx`, `src/gemini.ts`, `src/index.css`)**:
  - Each **Proposed Timeline Adjustment** now renders in a structured card showing the **dish pill**, **resolved step title**, explicit before → after **change chips** covering every editable field (`pinnedStartMin` / unpin, `applianceId` resolved to appliance name, `applianceMode`, `durationMin`, `temperature`, `slotsRequired`, and `dependencies` resolved to `Dish: Step Title`), and the reasoning below.
  - Updated **New Preheat** proposals to display human-readable appliance names and dependent step names instead of raw IDs.
  - Updated `evaluateAndAdjustScheduleWithGemini()` to instruct Gemini to always populate `stepTitle` and use human-readable names (never raw IDs), backfilled missing `stepTitle` values from `scheduledSteps`, and preserved `stepTitle` when merging multi-pass verification updates.

---

## [2.21.0] — 2026-12-20

### Added
- **Dish Recipe Links (`src/recipeScaler.ts`, `src/components/DishBoard.tsx`, `src/components/PrepAheadView.tsx`, `src/index.css`)**:
  - Added `normalizeRecipeUrl()` helper to validate and normalize saved `http://`/`https://` recipe URLs (`MealItem.sourceUrl`).
  - Added a compact **`Recipe`** external-link pill (with full URL tooltip) in each dish's header card on both the **Dish Board** and **Prep-Ahead** board when a valid URL is saved, always opening safely in a new tab (`target="_blank" rel="noopener noreferrer"`).
- **Categorized Vertical Dish Lanes on Prep-Ahead Board (`src/components/PrepAheadView.tsx`, `src/App.tsx`, `src/index.css`)**:
  - Refactored **Prep-Ahead** from flat lead-time grids into side-by-side vertically scrollable dish columns matching the **Dish Board** layout (sticky color-accented headers, course chip, optional `Recipe` link, **Edit** button, and progress bar).
  - Only displays dishes with matching Prep-Ahead steps, sorted earliest-first (`2+ Days` → `1 Day` → `Flexible`) inside each lane, with a new toolbar **Lead-Time Filter Bar** (`All`, `2+ Days`, `1 Day`, `Flexible` with live counts).
  - Preserved all Prep-Ahead features: Lead Time `<select>`, refrigeration/storage notes, synced live timers & alarms, `Move to Meal Day`, and the collapsible **Suggested Prep-Ahead Candidates** section below.
- **Zero-Dependency PWA Support (`public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`, `public/favicon.svg`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `src/pwa.ts`, `index.html`, `src/App.tsx`)**:
  - Added a Web App Manifest, branded Herb Sage vector/PNG icons (including maskable icons and Apple touch icon), and theme-color/iOS standalone meta tags for home-screen installation.
  - Added a lightweight Service Worker (`thymeline-static-v1`) that caches only the static app shell for offline use while **strictly bypassing** `/api/*` (Cloudflare R2/KV sync), non-`GET`, `blob:`/`data:` (import/export), and cross-origin requests (Gemini API & external recipe links).
  - Registered `/sw.js` in production builds only with a non-disruptive **"Update ready — Reload / Later"** toast so live cooking timers are never interrupted mid-cook.

---

## [2.20.0] — 2026-12-20

### Added
- **Pre-Meal-Day Prep-Ahead Workspace (`src/prepAhead.ts`, `src/components/PrepAheadView.tsx`, `src/App.tsx`, `src/index.css`)**:
  - Added a 3rd tab in the right-pane segmented switcher: **`Dish Board` | `Prep-Ahead` | `Gantt`** (with a compact badge highlighting pending Prep-Ahead count in amber).
  - Moved steps (`movedToPrepAhead: true`) leave the Meal-Day Vertical Timeline and Gantt appliance lanes to free Meal-Day capacity, while staying synced with the pinned **Active Timers** drawer (complete with `Prep-Ahead` pill, live countdowns, overtime alarms, voice alerts, and browser notifications).
  - Grouped Prep-Ahead cards by target lead time (**`2+ Days Before`**, **`1 Day Before`**, **`Earlier / Flexible`**) with a Lead Time `<select>`, prominent refrigeration/storage notes (`preservationNotes`), full inline timer controls, and a **Move to Meal Day** restore button.
- **Prep-Ahead Candidate Detection & One-Click Move (`src/prepAhead.ts`, `src/defaultData.ts`, `src/components/StepModal.tsx`)**:
  - Flagged candidate steps show a `Can Prep Ahead` pill and one-click `Prep Ahead` button on pending cards in both the Vertical Timeline and **Dish Board**, plus lead-time and **"Move to Prep-Ahead tab"** controls in `StepModal`.
  - Added an on-demand **Suggest Prep-Ahead** scan in `PrepAheadView` using Gemini API when configured with graceful fallback to deterministic offline culinary heuristics (`detectLocalPrepAheadCandidates`).
  - Updated sample menu defaults (`DEFAULT_STEPS`) with `canPrepEarly`, `prepAheadDaysBefore`, and `preservationNotes` for **Simmer Cranberry Sauce** (`2` days), **Season & Truss Turkey** (`1` day), and **Peel & Cube Potatoes** (`1` day).
- **Unfinished Prep-Ahead Recovery & Dish Board Sync (`src/App.tsx`, `src/components/DishBoard.tsx`)**:
  - Added a collapsible amber **Unfinished Prep-Ahead (N)** banner above **Upcoming & Live** in the Vertical Timeline listing incomplete Prep-Ahead steps with one-click **`Mark Done`** (already completed early) and **`Meal Day`** (fold straight back into today's schedule).
  - Dish Board columns show moved Prep-Ahead cards at the top with a `Prep-Ahead` badge, synced check-offs/live timers, and a `Meal Day` button, plus **`Prep-Ahead not done: <Step>`** amber recovery callouts on dependent Meal-Day cards.
- **Gemini Skill `v1.4.0` (`src/gemini.ts`)**:
  - Bumped `GEMINI_SKILL_VERSION` from `1.3.0` to `1.4.0`, added `prepAheadDaysBefore` and Rule **9** (**Pre-Meal-Day Prep-Ahead Candidates**) to `buildGeminiSkillInstructions()`, parsed `prepAheadDaysBefore` and `movedToPrepAhead` in `parseImportedSteps()`, and added `suggestPrepAheadWithGemini()`.

---

## [2.19.0] — 2026-12-20

### Added
- **Size / Weight-Based Cook Time & Food Safety Adjustments (`types.ts`, `recipeScaler.ts`, `MealItemModal.tsx`, `DishBoard.tsx`, `planFormatter.ts`, `App.tsx`)**:
  - Added optional `baseWeight`, `actualWeight`, `weightUnit` (`lb` | `oz` | `kg`), and `safeInternalTempF` on `MealItem`.
  - Added offline deterministic thermal cook-time scaling (`estimateCookTimeForWeight` using `baseDuration * (actual / base)^0.75`, rounded to nearest 5 min) with a one-click **Estimate Cook Time** button targeting `findPrimaryCookStep`.
  - Added compact weight (e.g., `18 lb`) and `Safe: 165°F` badges in the **Dish Board** column header and in both plain-text and HTML **Plan Sheet** exports (keeping the Vertical Timeline uncluttered).
  - Saving a dish to the **Meal Library** preserves `baseWeight`, `weightUnit`, and `safeInternalTempF` as a reusable template while clearing event-specific `actualWeight`.
- **Gemini Skill `v1.3.0` & USDA Food Safety Review (`src/gemini.ts`)**:
  - Bumped `GEMINI_SKILL_VERSION` to `1.3.0`, added the new optional weight/safety JSON fields and Rule **8** (Size/Weight-Dependent Dishes & USDA Food Safety) to `buildGeminiSkillInstructions()`, and parsed them in `parseImportedMeals()`.
  - Upgraded `reviewScaledRecipeWithGemini()` to evaluate both portion scaling and weight/size cook-time/resting-time/temp adjustments against USDA food-safety standards, returning `recommendedSafeInternalTempF` with one-click Apply.
  - Injected weight and safe internal temperature context into `processMealItemWithGemini()`, `reEvaluateEventWithGemini()`, and `evaluateAndAdjustScheduleWithGemini()`.

---

## [2.18.0] — 2026-12-19

### Added
- **Event Manager Modal & Event-Specific Notes (`EventManagerModal.tsx`, `App.tsx`, `types.ts`, `index.css`)**:
  - Replaced all browser `window.prompt` / `window.confirm` dialogs with a full **Event Manager** modal (accessible from the **Events** button in the top bar) featuring card previews, **Create**, **Edit Details & Notes** (`name`, `date`, `targetDinnerMin`, `notes`), **Duplicate** with customizable copy options (**Dishes & Steps** deep-cloned with fresh pending timers & remapped dependencies, editable **Event Notes**, and **Appliance Overrides**), switching to the duplicate on save, and inline-confirmed **Delete**.
  - Added a top-bar **Notes** icon button with an amber indicator dot when the active event has notes (opens that event's notes directly).
- **Event Notes in Gemini Prompts (`src/gemini.ts`, `GeminiModal.tsx`, `MealItemModal.tsx`, `App.tsx`)**:
  - Automatically injects `MealEvent.notes` into Gemini schedule evaluation, optimization, generation, recovery advice, re-evaluation scans, and dish-processing prompts.
- **Early-Start Pull-Up for Cooking & Preheat Prerequisites (`src/scheduler.ts`, `SettingsModal.tsx`, `DishBoard.tsx`, `App.tsx`, `index.css`)**:
  - Automatically pulls dependent pending steps earlier when a **cooking or preheat** prerequisite (not Counter/prep-only steps) starts or finishes ahead of its ideal schedule, cascading through downstream chains while respecting appliance conflicts and manual `pinnedStartMin`.
  - Added a global **Auto pull-up dependent steps** toggle in `SettingsModal` (default `true`) and an `Early -Xm` badge in both the **Vertical Timeline** and **Dish Board**.

### Changed
- **Documentation Refresh (`GEMINI.md`, `README.md`, `PROJECT_OVERVIEW.md`)**:
  - Updated `GEMINI.md` to ThymeLine branding, current `localStorage` keys, and the accurate `src/` & `src/components/` file tree.
  - Replaced the stock Vite `README.md` with a ThymeLine project guide.
  - Cleared completed items and removed **Gantt Popout Window** from `PROJECT_OVERVIEW.md`'s roadmap (satisfied by the optional right-pane toggle).

---

## [2.17.0] — 2026-12-19

### Added
- **Simplified Vertical Timeline & Collapsible Active Timers (`App.tsx`, `index.css`)**:
  - Replaced the stacked Kitchen Mode sections with a pinned, expandable/collapsible scrollable **Active Timers** drawer at the top of the left pane (auto-expands when a timer starts, displays ringing/overtime indicator) above a chronological **Vertical Timeline** showing Ready, Active (with live countdowns & controls inline), and Upcoming steps in time order, plus a collapsible **Completed** section at the bottom.
  - Removed the redundant "Dishes" pill bar from the left pane and moved **Load Sample Menu** and **Clear All Dishes** into a clean `⋯` overflow menu in the header.
- **Scrollable Dish Board & Optional Gantt View (`DishBoard.tsx`, `App.tsx`, `index.css`)**:
  - Added a horizontally and vertically scrollable **Dish Board** as the default right-pane view: each dish has a sticky header (color stripe, dish name, course chip, target finish window, progress bar, overall slip badge if delayed, plus **Focus**, **+ Step**, and **Edit** buttons) and cascading step cards with synced check-off circles, synced live countdowns, and dependency/push callouts (`Pushed +Xm`, `Waiting on: ...`, preheat/cooldown gaps).
  - Hidden the Gantt chart by default behind a segmented **`Dish Board` | `Gantt`** toggle in the right pane header.
- **Dish Accent Colors (`src/dishColors.ts`, `MealItemModal.tsx`, `types.ts`)**:
  - Auto-assigns a distinct color per dish (editable via swatches in `MealItemModal`, persisted as `MealItem.color`), shown as a left accent bar and prominent dish pill on every timer, timeline card, and Dish Board column with cross-view hover/filter highlighting.
- **Per-Appliance Baseline Preheat Calibration (`scheduler.ts`, `ApplianceModal.tsx`, `App.tsx`, `defaultData.ts`, `types.ts`)**:
  - Added `needsPreheat`, `preheatBaselineTemp` (default `400°F`), and `preheatBaselineMin` (`15m` oven, `5m` air fryer) on `Appliance`, linear preheat estimation from `70°F` ambient (and proportional mid-cook temp jumps), live cold-preheat estimate previews (`300°F`, `350°F`, `400°F`, `450°F`), and a **Save as permanent kitchen defaults** checkbox.
  - Saving updated appliance baselines automatically recalculates pending auto-generated preheat steps while preserving manually edited durations (`preheatDurationManual`).

---

## [2.16.2] — 2026-11-25

### Fixed
- **Gantt Callout Label Hover Flashing (`index.css`)**: Removed `.gantt-task:hover .gantt-task-callout { display: none; }` which caused narrow-bar callout labels to hide and immediately re-appear in an infinite hover loop when hovered; replaced with a clean shadow/border highlight.

---

## [2.16.1] — 2026-11-25

### Improved
- **Ready (Light Green) & Overdue (Light Pink) Kitchen Mode Step Tinting (`App.tsx`, `index.css`)**:
  - Pending steps in **Up Next** and **Dish Steps** now tint light green (`.is-ready` with `READY` label) when all prerequisites are complete and `nowMin >= startMin` (0–5 min past scheduled start), and transition to light pink (`.is-overdue` with `OVERDUE +Xm` label) once they remain unstarted `> 5` minutes past their scheduled start time.
- **Live Schedule Slip for Pinned Steps (`scheduler.ts`)**:
  - Updated Pass 2 (`computeSchedule`) so manually pinned pending steps also slip forward to `nowMin` once `nowMin > pinnedStartMin` and respect delayed prerequisites, ensuring downstream dependencies and appliance-bound steps cascade gracefully as reality changes.

---

## [2.16.0] — 2026-11-25

### Added
- **Browser Notifications (`src/notifications.ts`, `SettingsModal.tsx`, `App.tsx`, `GeminiModal.tsx`, `MealItemModal.tsx`)**:
  - Added browser `Notification` API support with a **Browser notifications** toggle, permission status indicator, and **Test Notification** button in `SettingsModal`.
  - Dispatches desktop/browser notifications for 5-minute timer warnings, timer completion alarms, due-to-start steps/preheats, newer cloud backup detection, and Gemini agent responses (schedule evaluation, generation, dish auto-fill/processing, URL import, scaling review, and event scans).

---

## [2.15.2] — 2026-11-25

### Added
- **Unsynced Local Changes Indicator (`App.tsx`, `SyncModal.tsx`, `index.css`)**:
  - Added `lastSyncedAt` tracking (`thymeline_last_synced_at_v1`) to detect when local workspace edits (`workspace.updatedAt > lastSyncedAt`) have not yet been pushed to the cloud backup.
  - Highlighted the header **Sync** button with an amber dot (`.sync-dirty-dot`) and border/tint when unsynced changes exist, and added an **Unsynced local changes** / **In sync** status pill inside `SyncModal`.

---

## [2.15.1] — 2026-11-25

### Added
- **Paste Gemini Dish JSON in Add Dish Modals (`MealItemModal.tsx`)**: Added an **Or Paste Gemini Dish JSON** toggle inside `MealItemModal` (available from both the main toolbar's **Add Dish** and the **Meal Library**'s **Add Dish**), parsing Gemini `MealItem` JSON directly into all dish fields and steps.
- **Save Imported Meals to Library Option (`GeminiModal.tsx`, `App.tsx`)**: Added an **Also add imported meal(s) to Saved Meal Library** checkbox in the Gemini **Import / Add Items** tab that upserts imported dishes into `mealLibrary` upon import.

---

## [2.15.0] — 2026-11-25

### Added
- **Standalone Appliance Preheat Steps & Alerts (`App.tsx`, `types.ts`, `scheduler.ts`, `GanttTimeline.tsx`)**:
  - Added `stepKind: 'preheat'` support for standalone appliance preheat tasks stored in an event-level **Appliance Preheats** group outside individual dishes, with downstream cooking steps depending on them.
  - Added a 1-click **Preheats** button in Kitchen Mode to auto-generate initial and mid-event preheat steps for all temperature-controlled appliances and wire dependencies automatically.
  - Added automatic start-time chime, voice, and toast alerts when a pending preheat (or start-alert) step reaches its scheduled start time in live mode, plus full countdown alarm when started.
- **Gemini Preheat Proposals (`gemini.ts`, `GeminiModal.tsx`)**:
  - Updated `evaluateAndAdjustScheduleWithGemini` and `evaluateAndVerifyScheduleWithGemini` to see `[PREHEAT]` steps, propose `newPreheatSteps` with `dependentStepIds`, and verify them in the local simulation loop.
  - Updated `GEMINI_SKILL_VERSION` to `1.2.0` to document standalone `stepKind: "preheat"` steps.

---

## [2.14.7] — 2026-11-25

### Improved
- **Resizable Kitchen Mode / Timeline Divider (`App.tsx`, `index.css`)**: Added a draggable vertical divider (`.split-resizer`) between Kitchen Mode and the Gantt Timeline (min `360px`, capped at 60% / min `360px` timeline width), persisted in `localStorage` (`thymeline_kitchen_width_v1`), with double-click to reset to `360px`.
- **Removed Redundant Step Edit Buttons (`App.tsx`)**: Removed the duplicate pencil **Edit Step** icon buttons from Kitchen Mode **Up Next** and **Dish Steps** cards since clicking any step card already opens `StepModal`.

---

## [2.14.6] — 2026-11-24

### Improved
- **Collapsible Dishes Filter in Kitchen Mode (`App.tsx`)**: Made the **Dishes** filter section header clickable with a chevron toggle to collapse/expand the dish chip list and save vertical space (while keeping any active dish filter visible as a compact pill when collapsed).

---

## [2.14.5] — 2026-11-24

### Fixed & Added
- **Gantt Bar Hover Flashing Fix (`index.css`)**: Removed layout-shifting `transform: translateY(-1px)`, `min-width: max-content`, and `.is-narrow:hover` opacity toggles on `.gantt-task:hover` that caused rapid hover/unhover oscillation when the cursor rested near bar edges or callout labels.
- **Pinch-to-Zoom on Gantt Timeline (`GanttTimeline.tsx`)**: Added trackpad (`ctrl`/`meta` + `wheel`) and touchscreen (two-finger pinch) zoom gestures on the timeline scroll container, zooming smoothly around the pointer/pinch midpoint without triggering browser page zoom.

---

## [2.14.4] — 2026-11-24

### Improved
- **Gemini Retry & Friendly Overload Message (`gemini.ts`)**: Added a 1.5s automatic retry pass in `callGeminiWithFallback` when all fallback models (`gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`) hit transient `503`/`429`/timeout errors, and replaced the raw last-model `503` error with a human-friendly message explaining that all tried models reported high demand.

---

## [2.14.3] — 2026-11-24

### Improved
- **Pinned Gemini Running Status Indicator (`GeminiModal.tsx`)**: Moved the active Gemini running status (`verifyStatus` / `Evaluating...` / `Generating...`) into the pinned `.modal-footer` to the left of the **Close** button so it remains visible when chat replies scroll the modal body.

---

## [2.14.2] — 2026-11-24

### Improved
- **Default Schedule Evaluation Prompt (`GeminiModal.tsx`)**: Updated the initial prompt sent to Gemini when clicking **Evaluate Current Schedule** to explicitly ask for optimal appliance and operating mode choices (e.g., `Convection` vs. `Bake`), preheat/cooldown temperature gaps, and explanations of how and why mode/appliance trade-offs were decided.

---

## [2.14.1] — 2026-11-24

### Fixed & Improved
- **Gemini Mode Steering & Context (`gemini.ts`, `GeminiModal.tsx`)**:
  - Updated `processMealItemWithGemini` to include appliance `supportedModes` and `applianceMode`/`modePreference` in step schemas.
  - Updated `evaluateAndAdjustScheduleWithGemini` to include step `notes`, dish notes, and scheduler `effectiveMode`/`modeDecisionNote`, instructing Gemini to infer missing modes (such as `Convection`) from notes and explicitly explain *how and why* one mode was chosen over another in `reply` and `reason`.
  - Displayed `applianceMode` on proposed timeline adjustments in `GeminiModal`.
- **Preferred Mode Steering & Fallback Explanations (`scheduler.ts`, `types.ts`, `App.tsx`, `GanttTimeline.tsx`, `planFormatter.ts`, `index.css`)**:
  - Updated `computeSchedule` to strongly steer `preferred`-mode steps to mode-supporting appliances whenever they meet the target finish time, falling back only if busy/late or to share a slot, and recording `effectiveMode` and `modeDecisionNote`.
  - Surfaced `modeDecisionNote` via `.pill.mode-fallback` (`ⓘ`) badges and tooltips on step cards, Gantt bars, and exported/printed plans.

---

## [2.14.0] — 2026-11-24

### Added & Improved
- **Unified Appliance Mode Indicators Across All Views (`App.tsx`, `GanttTimeline.tsx`, `MealItemModal.tsx`, `planFormatter.ts`, `index.css`)**:
  - Added distinct `.pill.mode` badges and unified `Appliance · Mode` labels across **Active Timers**, **Up Next**, **Dish Steps**, **Meal Item Modal** steps, **Gantt Timeline** bars/narrow callouts/tooltips, and **Print / Export** plans.
- **Preheat & Cooldown Transition Scheduling (`scheduler.ts`, `ApplianceModal.tsx`, `GanttTimeline.tsx`, `App.tsx`)**:
  - Automatically enforces preheat (`5m` per `50°F` up, 5–20m) and cooldown (`5m` per `25°F` down, 5–30m) transition buffers between sequential uses of a temperature-controlled appliance when temperature changes beyond `tempTolerance`, with optional per-appliance `Preheat (m)` / `Cooldown (m)` overrides in `ApplianceModal`.
  - Renders hatched **Preheat / Cool** transition bands on the Gantt timeline and transition pills on step cards.
- **Gemini Skill Versioning (`gemini.ts`, `GeminiModal.tsx`, `GEMINI.md`, `PROJECT_OVERVIEW.md`)**:
  - Added `GEMINI_SKILL_VERSION` (`1.1.0`) displayed in `GeminiModal` and embedded in `buildGeminiSkillInstructions()`, updated the skill with `applianceMode` / `modePreference` and preheat/cooldown rules, and documented the mandatory rule to bump the skill version and alert the user when app changes affect it.

---

## [2.13.1] — 2026-11-24

### Improved
- **Kitchen Mode Step Title Tooltips (`App.tsx`)**: Added `title={s.title}` tooltips on step titles across **Dish Steps**, **Active Timers**, **Up Next**, and **Completed** lists so hovering over any truncated step name shows the full title.

---

## [2.13.0] — 2026-11-23

### Improved & Added
- **Spacious 2-Row Kitchen Mode Cards (`index.css`, `App.tsx`)**: Restructured **Up Next** and **Dish Steps** cards into a clean 2-row stacked layout (Title + action buttons on top; full-width editable start/end times, duration, appliance, mode, temp, and delay pills below) so elements never wrap awkwardly or collide.
- **Older Cloud Backup Warning (`SyncModal.tsx`)**: Checking in from the cloud now warns before overwriting newer local changes when the cloud `syncVersion` (or `updatedAt`) is older than your local copy, offering **Load Older Cloud Backup Anyway** or **Keep Local & Update Cloud**.
- **Background Cloud Update Check on Load (`App.tsx`)**: Silently checks for a newer cloud backup on page load when a sync passcode is configured, displaying a non-intrusive **Newer cloud backup available** banner with a 1-click **Sync Down** button.

---

## [2.12.0] — 2026-11-23

### Added
- **Inline Kitchen Mode Start/End Time Editing (`App.tsx`)**: In both **Up Next** and **Dish Steps**, clicking any step's start time or end time opens an inline time picker (`HH:MM`) for exact minute-level rescheduling (undoable via Undo).
- **Explicit Edit Step Button**: Added a pencil **Edit Step** button directly on each Kitchen Mode step row to open `StepModal` for editing prep duration, appliance, mode, or dependencies.

---

## [2.11.1] — 2026-11-23

### Fixed
- **Appliance Modes Input (`ApplianceModal.tsx`)**: Buffered raw mode text in local `modesText` state and parsed comma-separated values on save so spaces and commas can be typed freely without being stripped mid-keystroke.

---

## [2.11.0] — 2026-11-23

### Added
- **Appliance Modes & Mutual Exclusivity (`types.ts`, `ApplianceModal.tsx`, `StepModal.tsx`, `scheduler.ts`)**:
  - Appliances now support an optional comma-separated **Modes** list (`supportedModes`, e.g., `Bake, Convection, Broil` on an Oven, or `Air Fryer, Toaster Oven, Toaster, Bake` on a Toaster Oven).
  - Steps can specify an optional **Appliance Mode** (`applianceMode`) with **Preferred** vs. **Required** enforcement (`modePreference`): `Preferred` prioritizes mode-matching appliances (like Convection on Bottom Oven) and falls back if needed, while `Required` strictly restricts placement.
  - **Mode Exclusivity**: `findValidPlacement` prevents conflicting modes (e.g., `Air Fryer` vs. `Toaster`, or `Convection` vs. `Bake`) from overlapping on the same appliance, while allowing matching modes at compatible temperatures to share racks.
  - Added mode badges on [`GanttTimeline.tsx`](file:///home/antigravity/TurboFool/thanksgiving-scheduler/src/components/GanttTimeline.tsx) and full `supportedModes` / `applianceMode` awareness in [`gemini.ts`](file:///home/antigravity/TurboFool/thanksgiving-scheduler/src/gemini.ts).

---

## [2.10.0] — 2026-11-23

### Added
- **Closed-Loop Schedule Verification (`evaluateAndVerifyScheduleWithGemini` in `gemini.ts`, `GeminiModal.tsx`)**: When evaluating the schedule, Gemini's proposed updates are now simulated locally using ThymeLine's deterministic `computeSchedule` engine. If the updates leave behind or introduce new delays, late finishes, or unassigned steps, ThymeLine automatically feeds the simulated schedule back to Gemini (up to a 3-pass limit) until resolved.
- **Unresolved Conflict & Trade-Off Reporting**: Displays a **Simulated Schedule Verification** banner showing the verified finish time after applying updates, plus any remaining issues or `unresolvedQuestions` that require your decision in the follow-up chat.

---

## [2.9.0] — 2026-11-23

### Added
- **Kitchen Plan Sheet (`Plan Sheet` button, `PrintPlanModal.tsx`, `planFormatter.ts`)**: Added a clean printable & copyable text view supporting **Chronological Timeline**, **Per-Dish Recipes & Steps**, and **Both Combined** modes, with toggles for **Checkboxes (`[ ]`)**, **Recipes, Ingredients & Notes** (with scaled quantities), and **Include Completed Steps**. Includes **Copy Plain Text**, **Pop-Out Window** (dedicated browser window with Copy & Print controls), and direct **Print** actions.

---

## [2.8.0] — 2026-11-23

### Added
- **Meal-Level Gemini Import (`parseImportedMeals` in `gemini.ts`, `GeminiModal.tsx`, `App.tsx`)**: The Gemini **Import / Add Items** tab now accepts full `MealItem` JSON (single dish, array of dishes, or `{ meals: [...] }`) as well as legacy `MealStep[]` arrays—preserving course, servings, ingredients, recipe instructions, raw notes, prep-ahead notes, finish constraints, `requiresTimer`, `canPrepEarly`, and `relativeDeps`.
- **Save Imported Meals to Library**: Imported meals are added as full `MealItem` entries in the active event, so editing any imported meal lets you save it directly to the **Meal Library** via **Save to Library**.
- **Copy Gemini Skill / Gem Instructions (`buildGeminiSkillInstructions`)**: Added a **Copy Gemini Skill Instructions** button in `GeminiModal`'s Import tab that copies a complete, ready-to-use Gemini Gem/Skill prompt containing your current kitchen appliances, auto-balance categories, and the ThymeLine `MealItem` JSON schema.

---

## [2.7.1] — 2026-11-23

### Fixed & Improved
- **Staggered Vertical Callout Planes for Crowded Gantt Steps (`GanttTimeline.tsx`)**: Narrow callout labels now detect collisions with both adjacent task bars and neighboring callout pills, automatically staggering onto separate vertical planes below the bars (with a vertical connector stem and dynamic lane-height expansion) so crowded sequences like *Melt Butter → Sauté Apples → Thicken and Boil Sauce* never overlap each other.

---

## [2.7.0] — 2026-11-23

### Added
- **External Callout Labels for Short-Duration Gantt Bars (`GanttTimeline.tsx`, `index.css`)**: Bars narrower than `110px` now display an adjacent clickable callout pill with the full step title and duration (positioned to the right, or left near the timeline edge) so 2m–5m steps are always readable and interactive even when zoomed out.
- **Crunch-Time Zoom Presets (`15m`, `30m`, `1h`, `Fit`) & Deeper Zoom**: Raised max zoom to `60 px/min` with dynamic `5m`/`10m`/`15m`/`30m`/`60m` axis ticks, allowing a 15-minute or 30-minute crunch-time window around `Now` to fill the visible timeline.
- **Optional Non-Disruptive `Auto` Zoom**: Added an **Auto** zoom toggle that steps down to closer windows as dinner approaches and older steps are started/completed, with a 90s cooldown and an automatic 15s pause whenever you scroll, wheel, or interact with the timeline.

---

## [2.6.4] — 2026-11-23

### Fixed
- **Library Import & Merge ID Remapping for `relativeDeps` (`workspace.ts`, `gemini.ts`, `App.tsx`)**: Fixed `cloneItemForEvent` and `mergeImportedSteps` so `relativeDeps[].stepId` is remapped alongside `dependencies` and `readyBeforeIds` when importing a dish from the Meal Library into an Event. Previously, `relativeDeps[].stepId` still pointed to the old Library step ID, causing the scheduler to ignore the relative link and `StepModal` to display the first step in the dropdown. Also cleaned up `relativeDeps` references when deleting a step.

---

## [2.6.3] — 2026-11-23

### Fixed
- **Pass 1 Prerequisite Pull for `relativeDeps` (`scheduler.ts`)**: When a time-relative step (e.g., *Add sliced apples to cider*, 60m before *Heat cider* ends) has its own finish-to-start prerequisites (e.g., *Slice apples*), Pass 1 now pulls those prerequisites earlier to match the `relativeDeps` start time instead of leaving them at the end of the dish.
- **Gemini `relativeDeps` Step ID Validation (`gemini.ts`)**: Normalized and validated `relativeDeps[].stepId` against generated step IDs and titles so a mismatched ID no longer silently defaults to the first step in the dropdown.

---

## [2.6.2] — 2026-11-23

### Fixed & Added
- **Gemini Request Timeout & Diagnostics (`gemini.ts`)**: Added a 35-second per-model `AbortController` timeout to `callGeminiWithFallback` so stalled network/API requests never hang indefinitely on `Processing...`. Also added detailed network error reporting and `finishReason` / `blockReason` diagnostics when a response is empty.
- **Always-Visible Error Banner & Elapsed Timer (`MealItemModal.tsx`)**: Added a dismissible error alert at the top of the dish modal (so errors from Auto-Fill, Pull Recipe, Scaling Review, or Step Processing are immediately visible regardless of scroll position) and live elapsed-seconds feedback (`Processing... (5s)`).

---

## [2.6.1] — 2026-11-23

### Fixed
- **Same-Appliance Concurrent Vessel Sharing (`scheduler.ts`, `GanttTimeline.tsx`)**: Steps with `relativeDeps` (e.g., *"Add apple slices 60m before end of Heat cider"* on a 1-pot Slow Cooker) now share their anchor step's appliance capacity in `findValidPlacement` instead of being blocked and pushed until after the anchor step finishes. `GanttTimeline` also expands the lane height to stack concurrent shared-vessel steps cleanly.

---

## [2.6.0] — 2026-11-23

### Added
- **Time-Relative / Concurrent Dependencies (`relativeDeps`)**: Steps can now be scheduled concurrently relative to the **start** or **end** of another ongoing step (`before_end`, `after_start`, or `after_end` with a minute offset — e.g., *"Start 60 min before end of Simmer Apple Cider"*).
- **Live Cascading & Gantt Arrows**: Extending, starting late, or moving the anchor step automatically shifts any time-relative concurrent steps in both Planning and Execution modes, and draws dependency arrows in `GanttTimeline`.
- **Step Editor & Gemini Support**: Added a **Time-Relative / Concurrent Timing** builder in `StepModal` and updated `gemini.ts` to parse and generate `relativeDeps`.

---

## [2.5.2] — 2026-11-22

### Fixed
- **Preserved Dish Editor Draft State When Editing Steps**: Clicking **Edit** on a step inside `MealItemModal` (for either a Library or Event dish) now opens `StepModal` inline while keeping `MealItemModal` mounted and hidden. Canceling, saving, or deleting a step no longer discards unsaved edits made to the dish's name, notes, ingredients, or other steps. Also enabled step editing on brand-new unsaved dishes.

---

## [2.5.1] — 2026-11-22

### Fixed & Added
- **Instructions for Gemini & Step-Splitting (`MealItemModal`, `gemini.ts`)**: Added a dedicated **Instructions for Gemini** field right in the dish AI Processing Bar so you can tell Gemini how to split, adjust, or re-time steps (e.g., splitting a combined 10-min sauté into 7-min sauté, stir-in, and 2-min boil), plus a **Regenerate Fresh** button.
- **Fixed Deleted-Steps Regeneration Bug**: When all steps are deleted (`steps.length === 0`) or **Regenerate Fresh** is clicked, `processMealItemWithGemini` now ignores stale `Current steps`, `Previous Converted Notes`, and deletion logs (`manualChangeLog`) so Gemini cleanly regenerates steps from your recipe and notes instead of getting stuck.

---

## [2.5.0] — 2026-11-22

### Added
- **Start-Time Alerts & Announcements**: Pending steps now trigger a distinct ascending chime (`playStartChime`), optional voice announcement (`"Time to start ..."`), and toast notification when their scheduled start time arrives in **Execution Mode** (or during custom Sim rehearsal).
- **Timed Cooking vs. Start-Alert Prep (`requiresTimer`)**: Added a **Needs Countdown Timer** toggle in `StepModal`. Untimed prep steps (e.g., peeling apples) alert you when to start and show **Begin** / **Done** controls without running a countdown alarm, while still cascading downstream steps if they run long or finish late.
- **Flexible Overtime & Post-Completion Extension**: Added `+2m` and `+15m` alongside `+5m` and `+10m` on active/overtime timer cards, plus a `+5m` reopen-and-extend button on completed dish steps so you can add more time even after an alarm has gone off or a step was marked Done—automatically shifting all dependent steps.

---

## [2.4.1] — 2026-11-22

### Changed
- Moved the **Sync** button in the header toolbar to the immediate left of **Settings**.

---

## [2.4.0] — 2026-11-22

### Added
- **Planning vs. Execution Mode Switch**: Replaced the ambiguous `Sim` / `Live` toggle with a clear **Planning** | **Execution** segmented switch in both the header toolbar and `SettingsModal`.
- **Auto-Default Sim Time to Suggested Start**: In **Planning** mode, the schedule is no longer constrained by the real-world clock, and **Sim Time** automatically defaults to `suggestedStartMin` (the earliest ideal start time across your chosen dishes). Manually scrubbing Sim Time (`-15m` / `+15m` or typing a time) enables custom rehearsal mode with a one-click **Auto** reset button.

---

## [2.3.1] — 2026-11-22

### Fixed
- Fixed horizontal overflow in **Kitchen Appliances & Capacity** (`ApplianceModal`) by constraining `.form-field` inputs (`min-width: 0; width: 100%; box-sizing: border-box`) and using `minmax(0, ...)` grid tracks.

---

## [2.3.0] — 2026-11-22

### Added
- **Appliance Categories & Auto-Balancing**: Added `category` to `Appliance` (e.g., `Oven`, `Stovetop`, `Counter`) and `category:<Name>` targeting in `StepModal` and `computeSchedule`, allowing multi-unit appliances like two ovens to automatically balance or share temperature-compatible racks (`resolvedApplianceId`).
- **Needs Location Gantt Lane & Quick-Assign**: Steps with an unassigned `applianceId` (`''`) now appear in a dedicated **Needs Location** swimlane at the top of the Gantt chart with an inline **Assign...** dropdown.
- **Gemini Auto-Fill in Add Dish**: Added an **Auto-Fill Dish with Gemini** bar at the top of `MealItemModal` (for both Event and Meal Library dishes) to parse a dish description, recipe notes, or URL into structured dish details and steps.
- **Conversational Gemini Schedule Evaluator**: Refocused the main **Gemini** modal on evaluating the live schedule for conflicts, bottlenecks, and unassigned steps, supporting follow-up corrections/replies and one-click application of proposed timeline & appliance adjustments (while preserving **Import / Add Items** and **Export / Backup**).
- **Proactive Dish-Add Schedule Review**: Adding a new dish (directly or from the Meal Library) now offers a prompt banner to open Gemini and optimize the updated schedule.

### Changed
- **Smart Library Location Mapping**: Saving a dish to the Meal Library now maps multi-unit/oven appliances to `category:<Category>` (e.g., `category:Oven`) while preserving single-unit prep/stovetop locations like `stovetop` and `counter`.

---

## [2.2.0] — 2026-11-22

### Changed
- **Appliance-Agnostic Meal Library**: Saving a dish to the **Meal Library** now clears specific appliance assignments (`applianceId: ''`) while preserving temperature, duration, slots, and notes.
- **Unassigned Appliance Support**: Added `(Unassigned — choose per event)` in `StepModal` (with temperature editing still available) and updated **AI Re-evaluate Event** in `gemini.ts` to recommend best-fit appliances for unassigned steps.

---

## [2.1.1] — 2026-11-22

### Fixed
- Fixed a bug where editing a step inside a **Meal Library** dish accidentally added that step to the active event's **Up Next** timeline; library step edits now stay isolated to `workspace.mealLibrary`.

### Added
- Added **+ Add Step** and **Delete Dish** (`Trash2`) buttons directly on the focused Dish Card in **Dishes** so you can add steps to a meal item or remove an entire dish and all its child steps from the event (undoable).

---

## [2.1.0] — 2026-11-22

### Added
- **Save Visual Confirmations**: Added a floating `.toast-banner` confirmation toast across all save, update, delete, import, sync, and settings actions.
- **Return-to-Parent Modal Navigation**: Saving, deleting, or canceling a Library dish opened from `MealLibraryModal` now returns you to `MealLibraryModal`, and editing a step from inside `MealItemModal` now returns you to `MealItemModal`.

---

## [2.0.1] — 2026-11-22

### Fixed
- Fixed HTML5 `step` validation mismatch on the custom portion multiplier input in `MealItemModal` (`min={0.1}` + `step="any"`) so `1X`, `0.5X`, `1.5X`, `2X`, `3X`, and custom decimals submit without validation errors.

---

## [2.0.0] — 2026-11-22

### Added
- **ThymeLine Rebrand & Palette**: Broadened from Thanksgiving-only to year-round family & holiday meal planning with a charcoal, warm cream, herb sage, and warm brass color palette.
- **Multi-Event Support**: Added top-bar Event selector to create, switch, rename, and delete events, with automatic migration from legacy `harvestline_state_v1` storage to `thymeline_workspace_v1`.
- **Dish-First `MealItem` Primary Records**: Structured dish records with `course`, `servings`, `dietaryTags`, `rawNotes`, `sourceUrl`, `convertedNotes`, `prepAheadNotes`, `steps[]`, `aiProcessedAt`, and `manualChangeLog[]`.
- **Per-Item Finish Timing & Flexible Windows**: Added `FinishConstraint` (`at_target`, `before_target`, `window`, `after_target`) honored by `computeSchedule` to spread room-temp/reheatable items earlier and free oven/prep space.
- **Recipe Extraction & Portion Scaling (`src/recipeScaler.ts`)**:
  - Added `ingredients` (`1X` base) and `recipeInstructions` on `MealItem`.
  - Added **Pull Recipe** from `sourceUrl` using Gemini's `url_context` tool.
  - Added portion multiplier (`0.5X`, `1X`, `1.5X`, `2X`, `3X`, or custom) with deterministic fraction/range scaling and live scaled preview.
  - Added **Review Scaled Proportions with Gemini** with 1-click **Apply Suggested Step Updates**.
- **Reusable Meal Library (`MealLibraryModal.tsx`)**: Save dishes to a cross-event Library, edit/create Library items directly without adding them to an event, and **Quick Pick** / **Load & Customize** from the Library inside **Add Dish**.
- **Manual Timeline Drag-to-Reschedule & Early Prep Metadata**:
  - Drag pending steps horizontally on the Gantt timeline (5-minute snap) to pin `pinnedStartMin`, with **Auto** reset in `StepModal`.
  - Added `canPrepEarly`, `earlyPrepMaxBefore`–`earlyPrepMinBefore`, and `preservationNotes` on cooking steps with `Snowflake` timeline badges.
- **Manual-Change Scan & AI Reconciliation**: Added **Scan** in Kitchen Mode to detect dishes with manual edits after AI processing and optionally run **AI Re-evaluate Event**.
- **Cloudflare Pages R2/KV Multi-User Sync (`functions/api/sync.ts`, `SyncModal.tsx`)**: Passcode-protected (`SYNC_PASSCODE`) JSON sync backed by R2 (`THYMELINE_BUCKET` / `app-thymeline`) or KV (`THYMELINE_KV`) with optimistic `syncVersion` conflict detection. Deployed at `https://thymeline.sariandjarrett.com`.
- **Unified Settings Panel (`SettingsModal.tsx`)**: Centralized Gemini API Key, Sync Passcode, Audio/Voice toggles, **Test Bell**, **Test Voice**, Simulation Clock settings, and app version display (`__APP_VERSION__`).
- **Direct Sim Time Picker**: Added `<input type="time">` directly in the top-bar Sim clock control.

### Changed
- **Gemini Model Resilience (`src/gemini.ts`)**: Upgraded to `gemini-4-hydrogen` with automatic fallback to `gemini-3.8-flash` and `gemini-3.5-flash-lite` on `503`/`429`/`404` responses.
- **Incremental Gemini Schedule Additions**: Added **Add to Schedule** vs. **Replace Entire Schedule** mode in `GeminiModal`.
- **Gantt Readability & Lane Reordering**: Increased default/max zoom, enabled 2-line title wrapping with hover expansion, and added drag-and-drop reordering for appliance lanes.
- **Modal Safety**: Disabled accidental backdrop-click dismissal across all modals to prevent losing unsaved form entries.
- **Kitchen Mode Polish**: Added undoable **Clear** button and **Dish Groups** filter pills with focused dish view.

---

## [1.0.0] — Initial Release

- Initial **HarvestLine** Thanksgiving meal scheduler & cascading kitchen timer (`computeSchedule`, Web Audio API alarms, `SpeechSynthesis`, `localStorage` persistence, Gantt timeline, and Gemini JSON import).
