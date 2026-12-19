# Build plan and status

| Phase (spec §13) | Status | Notes |
|---|---|---|
| 0 Research / data | Not started | Needs official-source ingestion with provenance. See "Data" below. |
| 1 Core engine | **Done (prototype)** | `packages/engine`, 16 tests incl. full 110-lot AI auction, seed reproducibility, idempotency, purse/overseas/squad limits. |
| 2 Visual prototype | **Done (prototype)** | Landing/select, arena, results, mobile. Original generated portraits; no licensed assets. |
| 3 Realtime | Next | Server (Node + Socket.IO + Postgres + Redis) wrapping the same `Auction` class. `SoloHost` in `apps/web/src/host.ts` is the seam to replace. |
| 4 AI/solo | Partly | Five profiles exist; difficulty levels, role-specific strategy and persisted decisions remain. |
| 5 Historical modes | Not started | Replay viewer, ruleset registry, verified datasets. |
| 6 Public beta | Not started | |
| 7 Expansion | Not started | |

## Not yet implemented in the engine
Retentions and purse deductions, RTM state machine, accelerated rounds / unsold recall, minimum-spend, overseas special-fee cap, custom-room overrides, pause/resume, withdrawn players, multi-room isolation.

## Decisions worth confirming
1. **Single-writer per room.** The spec lacks an owner for each room's timer. Options: one Node process owning a room with Redis leases, or Cloudflare Durable Objects (one per room; the reference game does this).
2. **Money unit** is integer **lakh** (spec said "paise or lakh"). Switch to paise if sub-lakh amounts ever matter.
3. **First verified seasons.** The spec suggests IPL 2025 Mega + 2027 Mini; the 2027 data needs a full audit before it can carry a VERIFIED badge.

## Data
Real historical data must come from the sources listed in spec §15, stored with `SourceRecord`s. This sandbox could not reach those sites. Do any scraping only where the site's terms allow it and keep snapshots with retrieval dates.
