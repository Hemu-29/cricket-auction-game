# Gavel Night — Cricket Auction

A browser-based cricket auction game: cinematic auction arena, automatic auctioneer, AI franchise managers, server-style authoritative rules engine. Built from `Cricket Auction Game Rulebook and Development Specification` (v1.0).

> **Status: Milestone 1 + 2 prototype.** Solo auction against 9 AI managers, running entirely in your browser on the real rules engine. Multiplayer, database, historical replay and verified IPL datasets are **not built yet** (see `docs/PLAN.md`).

## Run it (Windows, from `C:\Hemanth\cricket-auction`)
```
npm install
npm run dev        # http://localhost:5173
npm test           # 16 engine tests
npm run build
```
Needs Node.js 20+.

## What is in it
| Path | What |
|---|---|
| `packages/engine` | Pure TypeScript auction engine: integer-lakh money, increment ladder, atomic bid validation with reason codes, idempotent commands, sequenced event log, server-owned timer, automatic auctioneer (`tick`), seeded AI bidders using the same `bid()` path as humans. |
| `apps/web` | React + Vite arena: layered 2.5D stadium (SVG/CSS), LED player reveal, franchise desks, bid console (button or **B** key), SOLD/UNSOLD moments, WebAudio sound, squad drawer, results. Reduced-motion, keyboard and mobile supported. |
| `docs/` | Plan, design notes, how the reference skills were used. |
| `.claude/skills/` | Design/scraping skills vendored for Claude Code (ui-ux-pro-max, hallmark, scrapling). |

## Data honesty
All teams and players are **fictional**, the ruleset is labelled **SAMPLE**, and the increment ladder/timers are placeholders. No IPL/BCCI names, logos or photographs are used. Historical seasons will only be added with source records and a verification status, per spec section 5.
