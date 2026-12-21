# ThymeLine — Family & Holiday Meal Scheduler

**ThymeLine** is an offline-capable, browser-based meal command center for coordinating multi-dish dinners with limited ovens, burners, temperatures, and live cascading timers.

For full architecture and scheduling math, see [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md). Release history is tracked in [CHANGELOG.md](./CHANGELOG.md).

## Key Features

- **Vertical Timeline & Collapsible Active Timers**: A clean chronological timeline with live countdowns inline, pinned expandable/collapsible scrollable active timers, color-coded dish pills, and a collapsible Completed section.
- **Scrollable Dish Board, Prep-Ahead, Grocery & Optional Gantt View**: Side-by-side vertically scrollable dish columns with sticky headers (progress bars, target finish windows, slip badges, and new-tab **`Recipe`** links when a dish URL is saved) synced live with the Vertical Timeline. Move make-ahead tasks (1–2+ days early) to **Prep-Ahead** (matching vertical dish lanes with lead-time filter and **Suggest Prep-Ahead**), consolidate scaled ingredients in the **Grocery** tab (Shared Ingredients + per-dish sections, **Pantry Check** vs. **Shopping Mode**, inline `+ Extra` side-use quantities, manual items, Copy/Print, and optional Gemini **Smart Consolidate**), or switch to **Gantt** anytime via the header toggle.
- **Deterministic Resource-Constrained Scheduler**: Respects appliance slot capacities, shared chamber temperatures, operating modes, manual pins, and sequential preheat/cooldown buffers—plus automatic **early-start pull-up** when cooking or preheat steps finish early (toggleable in Settings).
- **Per-Appliance Preheat Calibration**: Configure `Needs Preheat` and a baseline (default `400°F` taking `X` minutes) per appliance to linearly estimate cold preheats and mid-cook temperature jumps, with permanent kitchen defaults and automatic recalculation of auto-generated preheat steps.
- **Multi-Event Manager & Event Notes**: Browse, create, edit details/notes, duplicate (with selectable dishes/notes/appliance overrides), and delete meal events. Event notes are automatically passed into Gemini schedule evaluations and dish processing.
- **Meal Library, Recipe Scaling & Printable Plan**: Reuse saved dishes across events, deterministically scale ingredient quantities, and print or pop out clean chronological or per-dish plans.
- **Mobile Companion Mode**: Auto-activates on phone-width screens (`<= 768px`, toggleable anytime in Settings) with a 4-tab bottom bar (**Grocery**, **Recipes**, **Timeline**, **Prep**), slim top header with Sync, and a pinned mini Active Timers strip for second-screen kitchen and in-store use.
- **Installable PWA, Offline Audio & Auto-Sync**: Home-screen installable Progressive Web App with safe static app-shell caching (strictly bypassing `/api/sync`, import/export, and cross-origin requests) and a non-disruptive update toast, plus Web Audio alarms, Web Speech announcements, desktop notifications, `localStorage` persistence, and automatic multi-device Cloudflare R2/KV sync (`functions/api/sync.ts`) with 3-way smart merge and versioned rollback.

## Local Development

```bash
npm install
npm run dev      # Start local Vite dev server
npm run build    # Type-check (tsc -b) and build production bundle
npm run lint     # Run oxlint
```

## Production & Cloud Sync

Hosted at `https://thymeline.sariandjarrett.com` on Cloudflare Pages. Optional multi-device Auto-Sync uses `GET`/`PUT`/`POST /api/sync` backed by the `THYMELINE_BUCKET` R2 binding (or `THYMELINE_KV`) and secured by the `SYNC_PASSCODE` environment secret—featuring debounced background sync, 3-way smart merge across non-overlapping edits, pinned checkpoints, and non-destructive version rollback (25 auto-revisions + 15 pinned checkpoints).
