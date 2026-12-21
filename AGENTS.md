# Project Pitwall agent guide

## Project goal

Project Pitwall is a deterministic, browser-based Formula 1 race weekend and three-round championship simulator. Preserve the playable flow from team selection through practice, qualifying, race operations, reports, championship progression, and save/restore.

## Setup and verification

- Use Node.js 22.x and npm 10.x.
- Install from the lockfile with `npm ci`.
- Start locally with `npm run dev`.
- Start in Codex Cloud with `npm run dev:cloud`; the application listens on port 3000.
- Before handing off changes, run `npm run verify`.
- For UI or flow changes, also smoke-test: select a team, enter the weekend, run FP1, and confirm the classification and driver report render without console errors.

No environment variables, database, or external service are required for the current game.

## Architecture

- `src/app`: Next.js App Router entry points and global styles.
- `src/components/race`: team selection, weekend, race operations, map, strategy, radio, reports, saves, and settings UI.
- `src/domain`: shared race state and command types.
- `src/fixtures`: 2026 teams, drivers, and performance fixtures.
- `src/hooks/use-race-worker.ts`: browser UI to Web Worker command boundary.
- `src/workers/race.worker.ts`: fixed-step runtime and snapshot publication.
- `src/simulation`: deterministic race, weekend, weather, tyres, energy, pit, stewarding, reliability, championship, and save systems.
- `src/store`: Zustand snapshot and UI selection state.

The live race flows from React UI → worker protocol → Web Worker simulation → immutable snapshots → Zustand → React UI. Weekend progression and browser persistence are coordinated by `RaceShell`.

## Invariants

- Keep the race engine deterministic for the same seed and command sequence.
- Preserve the 100 ms fixed simulation step unless the change explicitly includes timing migration and regression coverage.
- Keep heavy live-race simulation inside the Web Worker; communicate through typed messages in `src/simulation/protocol.ts`.
- Do not import browser-only modules into server components.
- Preserve dynamic player-team selection; do not hard-code control to Ferrari or a specific driver.
- Preserve save compatibility. If the persisted schema changes, version it and add validation/migration tests.
- Treat `qa/` as historical visual evidence. Do not regenerate or add large screenshot sets unless the task requires them.
- Avoid broad rewrites of `engine.ts`, `weekend.ts`, or `race-map.tsx`; extract one well-tested subsystem at a time.

## Testing expectations

- Add or update focused Vitest coverage for simulation and state changes.
- Use seeded scenarios for balance tests so failures are reproducible.
- Keep `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` green.
- Never weaken a test merely to accept nondeterministic output; fix the source of nondeterminism or define an explicit tolerance.

## Git and deployment

- `main` is the GitHub and Codex Cloud source-of-truth branch.
- Use `codex/`-prefixed branches for new agent work.
- Vercel can detect this repository as a Next.js app without a custom `vercel.json`.
- The current game stores progress in browser `localStorage`; deployment changes do not migrate player saves between browsers or origins.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
