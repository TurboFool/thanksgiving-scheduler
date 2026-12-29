# ThymeLine — Project Overview & Architecture

## 1. Project Intent & Goals

**ThymeLine** is a browser-based, offline-capable family & holiday meal command center designed to run locally or via Cloudflare Pages with optional multi-user R2/KV cloud sync.

Cooking a large family or holiday meal involves tightly coupled constraints:
- **Dish-First Meal Items & Reusable Library**: Dishes (`MealItem`) are the primary record (`rawNotes`, `sourceUrl`, `convertedNotes`, `prepAheadNotes`, `finishConstraint`, `steps[]`, `manualChangeLog[]`). Items can be saved to a cross-event **Meal Library** and imported into any event.
- **Multi-Event Support**: Manage multiple events (e.g., Holiday Dinner, Christmas Eve, Summer BBQ) from a top-bar selector with automatic migration from legacy single-event storage.
- **Per-Item Finish Windows**: Dishes can target the main serve time, finish `X` minutes before (cooling/appetizers), use a flexible window (e.g., 30m–4h early for room-temp/reheatable items to free oven space), or run post-dinner.
- **Appliance Capacity & Temperature Sharing**: Appliances have limited physical space (e.g., 2 oven racks, 4 stovetop burners) and shared chamber temperatures.
- **Real-Time Schedule Slip & Cascading Timers**: Live countdown timers with audible & spoken voice alerts (**Test Bell** and **Test Voice**) cascade downstream and appliance-bound steps automatically.
- **Gemini AI Reconciliation**: Per-item and cross-event Gemini (`gemini-4-helium` → `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` with 1.5s transient retry) respects logged manual edits (`manualChangeLog`), infers missing operating modes from notes, and explains mode/appliance trade-offs.

---

## 2. Core Data Model (`src/types.ts`)

- **`Appliance`**: `id`, `name`, `category?`, `supportedModes?`, `capacity`, `slotLabel`, `hasTemperature`, `tempTolerance`, `needsPreheat?`, `preheatBaselineTemp?`, `preheatBaselineMin?`, `preheatBufferMin?`, `cooldownBufferMin?`, `color`
- **`MealStep`**: `id`, `title`, `dish`, `stepKind?`, `preheatDurationManual?`, `durationMin`, `applianceId` (specific ID, `category:<Name>`, or `''` unassigned), `applianceMode?`, `modePreference?`, `slotsRequired`, `temperature?`, `dependencies[]`, `readyBeforeIds[]`, `relativeDeps?`, `mustFinishByDinner`, `requiresTimer?`, `finishConstraint?`, `pinnedStartMin?`, `canPrepEarly?`, `earlyPrepMinBefore?`, `earlyPrepMaxBefore?`, `prepAheadDaysBefore?`, `movedToPrepAhead?`, `preservationNotes?`, `timerSyncedAt?`, `timerEndAt?`, plus live timer fields.
- **`MealItem`**: `id`, `name`, `course`, `color?`, `servings?`, `portionMultiplier?`, `baseWeight?`, `actualWeight?`, `weightUnit?`, `safeInternalTempF?`, `dietaryTags?`, `rawNotes`, `sourceUrl?`, `ingredients?`, `recipeInstructions?`, `convertedNotes`, `prepAheadNotes?`, `scalingReview?`, `finishConstraint`, `steps[]`, `aiProcessedAt?`, `manualChangeLog[]`, `libraryItemId?`
- **`MealEvent`**: `id`, `name`, `date?`, `notes?`, `targetDinnerMin`, `simulatedNowMin`, `simTimeOverridden?`, `mealItems[]`, `appliancesOverride?`, `groceryState?`
- **`ThymeLineWorkspace`**: `schemaVersion`, `syncVersion`, `activeEventId`, `events[]`, `mealLibrary[]`, `defaultAppliances[]`

---

## 3. Deterministic Scheduling, Preheat Calibration, Grocery & Scaling (`src/scheduler.ts`, `src/prepAhead.ts`, `src/groceryList.ts`, `src/dishColors.ts`, `src/recipeScaler.ts`)

All scheduling and cascading math runs **100% locally and deterministically** in `computeSchedule`:
1. **Unified DAG & Cycle Detection**: Merges `dependencies` and `readyBeforeIds` with Kahn's topological sort.
2. **Pass 1 — Backward Resource-Constrained Pass**: Anchors each step to its `finishConstraint` (`at_target`, `before_target`, `window`, `after_target`) or manual `pinnedStartMin`, resolves `category:<Name>` targets across matching appliances, populates `resolvedApplianceId`, and places tasks ALAP without exceeding `appliance.capacity`, `tempTolerance`, mode exclusivity, or sequential preheat/cooldown buffers.
3. **Baseline Preheat Estimation (`estimatePreheatDurationMin`)**: Uses each appliance's `needsPreheat`, `preheatBaselineTemp` (default `400°F`), and `preheatBaselineMin` to linearly estimate cold preheats from `70°F` and mid-cook temperature jumps proportionally. Saving appliance baselines auto-recalculates pending auto-generated preheat steps while preserving manually edited durations (`preheatDurationManual`).
4. **Pass 2 — Forward Live-Cascade & Early-Start Pull-Up Pass**: Pins `done`, `running`, and `paused` steps, slips pending steps (including past-due `pinnedStartMin` overrides) forward to `nowMin` and delayed prerequisites, and—when `pullUpEarlyDependents` is enabled (default `true` in `SettingsModal`)—automatically pulls dependent pending steps earlier (`pulledUpMin`) when a **cooking or preheat** prerequisite (not Counter/prep-only steps) finishes or starts ahead of schedule. Live running timers are anchored to wall-clock `timerEndAt` (`getLiveRemainingSec` / `computeRemainingSecFromStart`) so tab sleep, reloads, and duration edits preserve elapsed cook time accurately.
5. **Primary Workspace UI (`App.tsx`, `DishBoard.tsx`, `PrepAheadView.tsx`, `GroceryListView.tsx`, `MobileCompanionView.tsx`, `EventManagerModal.tsx`, `GanttTimeline.tsx`)**: Left pane pairs a pinned, collapsible scrollable **Active Timers** drawer (live for both Meal-Day and Prep-Ahead timers) with an **Unfinished Prep-Ahead** recovery banner (`Mark Done` / `Meal Day`) and a chronological **Vertical Timeline** (live countdowns inline, dish color accents/pills, `Early -Xm` / `+Xm` pills, `Can Prep Ahead` quick-move controls, collapsible Completed section, and `⋯` overflow menu for Sample/Clear). Right pane uses a segmented **`Dish Board` | `Prep-Ahead` | `Grocery` | `Gantt`** switcher: **Dish Board** is default (horizontally & vertically scrollable dish columns with sticky headers, progress/slip/weight/safe-temp/recipe-link badges, synced step check-offs/timers, `Prep-Ahead` cards, and incomplete-prep callouts); **Prep-Ahead** uses the same side-by-side vertical dish lane layout (only dishes with matching Prep-Ahead steps, sorted earliest-first, optional `Recipe` link pill, **Edit** button, progress bar) with a toolbar lead-time filter (`All`, `2+ Days`, `1 Day`, `Flexible`), storage notes, full timer/alarm controls, and **Suggest Prep-Ahead** scanning (Gemini API or offline `detectLocalPrepAheadCandidates` heuristics); **Grocery** consolidates scaled dish ingredients offline (Shared Ingredients + per-dish sections + Manual items + inline `+ Extra` side-use adjustments + partial **`Have some`** pantry deduction) with **`Pantry Check` | `Shopping Mode`**, Copy/Print, and optional Gemini **Smart Consolidate**; **Gantt** reveals the appliance-lane chart on demand. Top bar includes the compact event selector, **Notes** badge button, and **Events** manager modal (create, edit details & notes, duplicate with options, delete). On phone screens (`<= 768px`, or when toggled via Settings), **Mobile Companion Mode** (`MobileCompanionView.tsx`) presents a 4-tab bottom bar (**`Grocery` | `Recipes` | `Timeline` | `Prep`**), slim top header with live Sync status, and a pinned mini Active Timers strip for second-screen kitchen and shopping use.
6. **Recipe, Weight & Safety Scaling (`src/recipeScaler.ts`, `src/gemini.ts`)**: Deterministically scales `1X` ingredient quantities and servings labels, normalizes `http(s)` recipe URLs (`normalizeRecipeUrl`), estimates cook times for weight/size changes (`baseDuration * (actual/base)^0.75`), and reviews scaling/weight changes against USDA food-safety standards via Gemini (`GEMINI_SKILL_VERSION = '1.4.0'`).

---

## 4. Cloud Sync, PWA, Settings & Gemini Skill (`functions/api/sync.ts`, `src/sync.ts`, `src/syncMerge.ts`, `src/pwa.ts`, `public/sw.js`, `SettingsModal.tsx`, `src/gemini.ts`)

- **Production Domain**: `https://thymeline.sariandjarrett.com` (hosted on Cloudflare Pages).
- **Installable PWA (`public/manifest.webmanifest`, `public/sw.js`, `src/pwa.ts`)**: Zero-dependency static app-shell Service Worker (`thymeline-static-v1`) registered in production builds only, with a non-disruptive **Update ready → Reload / Later** toast so live timers are never interrupted mid-cook. Strictly bypasses `/api/*`, non-`GET`, `blob:`/`data:` (import/export), and cross-origin requests (Gemini API & external recipe links).
- **Auto-Sync, 3-Way Smart Merge & Version History (`GET`/`PUT`/`POST /api/sync`, `src/sync.ts`, `src/syncMerge.ts`, `SyncModal.tsx`)**:
  - Backed by R2 bucket `app-thymeline` bound as `THYMELINE_BUCKET` (or optional KV namespace `THYMELINE_KV`), protected by the `SYNC_PASSCODE` secret under **Settings → Variables and Secrets**.
  - **Auto-Sync ON by default** once a passcode is set (`AppSettings.autoSyncEnabled`): debounced background push (~`3s` after edits, ignoring 1s timer ticks), silent pull on load / focus / `visibilitychange` / `online`, and a `30s` lightweight poll (`GET ?meta=1`).
  - **3-Way Smart Merge**: Compares against `thymeline_last_synced_workspace_v1` to auto-merge non-overlapping multi-device changes (e.g., phone Grocery check-offs + desktop recipe edits) and keeps running countdown timers synced via `timerEndAt` (with `timerSyncedAt` fallback), pausing only on true same-item conflicts (**Use Cloud** vs. **Keep Mine & Push**).
  - **Versioned Rollback**: Stores up to **25** auto-sync revisions (coalescing rapid same-device edits within 5 min anchored on `createdAt`) plus up to **15** pinned checkpoints (`GET ?history=1`, `GET ?version=<id>`, `POST` `restore`/`pin`/`deleteSnapshot`). Restoring creates a new latest version (`remoteVersion + 1`) so rollbacks are non-destructive and reversible.
- **Unified Settings (`SettingsModal.tsx`, `src/notifications.ts`)**: Centralizes Gemini API key, sync passcode, **Auto-Sync across devices** toggle, audio/voice/browser-notification toggles, **Test Bell**, **Test Voice**, **Test Notification**, `pullUpEarlyDependents` scheduling toggle, simulated clock, **Mobile / Display Mode** override (`Auto` / `Companion Mode` / `Full View`), and SemVer version display (`__APP_VERSION__`).
- **Event Notes in Gemini (`src/gemini.ts`)**: Automatically injects active `MealEvent.notes` into Gemini schedule evaluation, optimization, generation, recovery advice, event scan, and dish-processing prompts.
- **Gemini Skill Versioning (`src/gemini.ts`, `GeminiModal.tsx`)**: `GEMINI_SKILL_VERSION` versions the copyable Gemini Gem/Skill prompt (`buildGeminiSkillInstructions`) and is displayed in `GeminiModal.tsx`. Any schema/scheduling changes affecting the skill require updating the prompt, bumping `GEMINI_SKILL_VERSION`, and alerting the user.
- `localStorage` (`thymeline_workspace_v1`, `thymeline_settings_v1`, `thymeline_last_synced_workspace_v1`, `thymeline_device_id_v1`) caches everything locally for offline kitchen reliability.

---

## 5. Local Development

- `npm install` — install dependencies
- `npm run dev` — start local Vite dev server
- `npm run build` — run `tsc -b && vite build`
- `npm run lint` — run `oxlint`

---

## 6. Roadmap

### Planned
- **Gemini Recipe Suggestions**: Add a recipe discovery & gap-filling flow inside the **Gemini** modal that evaluates the active event's current menu, appliances, and schedule:
  - **Prompted or Proactive Suggestions**: Trigger via a direct prompt (e.g., *"suggest a vegetable-based side that is easy to make and won't complicate the current schedule"* or *"suggest a dish for a dietary limitation/preference"*) or let Gemini proactively identify menu gaps.
  - **3–5 Schedule-Aware Options**: Return 3–5 concrete recipe suggestions designed to fit existing appliance/time constraints, with conversational follow-up replies to refine or iterate on the list.
  - **One-Click Add to Meal**: Select one or more suggestions to add directly to the event's dish list, complete with a clear, full recipe (ingredients, instructions, and scheduled steps) and preferably an external recipe URL (`sourceUrl`).
- **Serving Plans**: Track what servingware and heat-management items are needed for each dish—such as serving dishes/platters, serving utensils, warming pads, chafing dishes, or trivets—so table setup and plating are organized alongside the cooking schedule.
- **Dark Mode**: Add a dark theme option (with system preference support and a manual toggle in Settings) using the existing CSS custom properties in `src/index.css`.
- **Temperature Probe Time Projections**: Support probe-based cooking for appliances/dishes targeting an internal temperature, allowing periodic temperature check-ins during a cooking step to refine the temperature curve and dynamically update the projected end time.
- **Evaluate Oven Preheat Setup**: Audit why automatic oven preheat steps may not be appearing on current schedules, and ensure preheats are reliably auto-generated as scheduled steps ahead of appliance need—including adjusting durations between temperature changes.
- **Execution-Mode Gemini Schedule Guardrails**: When using Gemini to optimize or improve the schedule in Execution Mode, lock completed (`done`) steps and steps with active timers (`running`/`paused`) so proposals only adjust upcoming pending work rather than altering the past.
- **Sous Vide Appliance Support**: Add **Sous Vide** as a built-in appliance type, accounting for its configuration details (water bath capacity, target temperature/tolerance, heat-up/preheat timing, container/rack constraints) and typical prep steps (filling/heating the water bath, bagging/sealing, optional ice bath or finishing sear).
- **Smart Idle-Time Prep Shifting & Cross-Recipe Bundling**: Identify prep steps (e.g., washing produce, peeling, or slicing) that can shift into earlier idle windows to reduce peak-time bottlenecks—respecting ingredient perishability/browning (avoiding moving items that oxidize or lose quality quickly once cut or peeled)—and spot opportunities to bundle complementary steps from separate recipes together (such as combining washing steps).
- **Better Recipe Steps Layout & Side-by-Side Desktop Panel**: Improve visual formatting of recipe instructions and steps (including proper line breaks), and allow desktop users to pin/display a dish's recipe steps alongside the main workspace so both can be read and interacted with simultaneously.
- **Sync Event Clock Mode (Planning vs. Execution)**: Move/sync the event's Planning vs. Execution Mode state on `MealEvent` (instead of local-only `thymeline_settings_v1`) so synced devices automatically match the active clock mode, and surface a subtle **Sim / Planning** indicator with a quick toggle in `MobileCompanionView.tsx` when not using the live clock.
- **Per-Step Ingredients & Instruction Visibility**: When clicking into an individual cooking step, display the specific ingredients from the parent recipe that step uses—with scaled quantities/volumes—alongside clearer, more prominent step instructions.
- **Inline Time Editing in Dish Board**: Allow editing planned start and end times directly on step cards in the **Dish Board** view, matching the inline time editing available on the Vertical Timeline.
- **Cross-Device Alarm Dismissal & Mute Sync**: When a synced companion device marks a timer as **Done** (or dismisses/mutes it), immediately stop and mute the actively sounding alarm and active timer state on all other synced devices.

*(Previously tracked items—**Hideable Gantt Chart**, **Active Timers vs. Upcoming Split**, **Better Event Management & Event Notes**, **Early-Start Pull-Up**, **Meal Grocery List**, **Mobile View & Companion Mode**, and **Auto-Sync & Versioned Rollback**—are complete; **Gantt Popout Window** was dropped after the optional right-pane toggle satisfied the goal.)*
