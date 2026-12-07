# AgentMemory Knowledge Graph Linker, Semantic Planner, Edge Compactor & Smart AI Router (v4.5)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Companion for AgentMemory](https://img.shields.io/badge/Companion%20For-rohitg00%2Fagentmemory-blue.svg)](https://github.com/rohitg00/agentmemory)

🌐 **Language / Ngôn ngữ:** **🇬🇧 English** | [🇻🇳 Tiếng Việt](./README-VN.md)

> [!IMPORTANT]
> **Prerequisite / Ecosystem Requirement:**
> This toolkit is a companion skill built specifically for **[AgentMemory (`rohitg00/agentmemory`)](https://github.com/rohitg00/agentmemory)**.
> It interacts directly with the `@agentmemory/agentmemory` daemon (`0.9.35` / `0.9.34` / `0.9.33` / `iii 0.25.1`), WebSocket (`ws://127.0.0.1:49134`), and Knowledge Graph (`http://localhost:3113/#graph`). You must have [AgentMemory](https://github.com/rohitg00/agentmemory) installed and running to use it.

A **Hybrid Neuro-Symbolic Antigravity Skill (`agentmemory-graph-linker` v4.5)** and **Task-Aware Smart AI Router (v4.4)** engineered for **Gemini 4 Hydrogen** and `@agentmemory/agentmemory@0.9.35` (compact 64-shard `schema: 5` + full `schema: 2/3/4` backward compatibility). Pairs zero-token structural audits, page/global read-budget simulation (`maxReads: 4096`), compact clustered synonym/link extraction (`hubCatalog`, `--auto-safe`, `--pair-mode`), safe page/global edge compaction (`edge-compactor.mjs`), compacted 64-shard schema 5 + schema 2/3/4 zero-tombstone KV lifecycle reclamation (`--reclaim-dead`), gzipped Cold Graveyard rotation & edge/archive restore (`--graveyard-compact`, `--restore --from-archive`), 5-layer semantic alias merging & bi-temporal linking (`semantic-planner.mjs`), single-command `--apply-and-compact` execution, and `0.9.33`–`0.9.35` dist self-patching / OTel-filtered log healing with `--verify-json [--strict]`.

---

## ✨ Key Features (v4.5)

1. **Mandatory Verification Gate (`--verify-json [--strict]`)**:
   - Runs non-destructive invariant checks across `queryGraph`, `/agentmemory/graph/index`, `/agentmemory/graph/stats`, `performGraphAudit`, `estimateSubgraphReadCost`, `mem:graph:retrieval-control`, and dual-path `maintenance.lock`.
   - Outputs structured JSON (`status: "verified" | "failed"`, `version: "4.5"`, `invariants` including `indexSchema` and `singleScopeBytes`, `checks`) and exits `0` iff `unlinkedCount === 0 && globalDeg0Count === 0 && incompleteRecords === 0 && auditReducible === 0 && (!strict || !budgetExhausted)` (`pageTruncated` from 500-node cursor pagination no longer falsely blocks `--strict`).
2. **Read-Budget Simulator & Page/Global Safe Edge Compaction (`--simulate-budget` & `--compact-edges`)**:
   - Models the `GraphIndexReader` `maxReads: 4096` (`8MB`) read cost across top-500 `pageNodes`, and adds `--global` to simulate or safely compact redundant low-weight `related_to` (`weight <= 0.45`) edges across historical hubs into `graveyard.jsonl` (`estimatedKvRecordsFreed`, dry-run by default; pass `--apply` to execute).
   - Strictly enforces `minDegree >= 2` so compaction never orphans nodes and preserves strong semantic edges (`fixes`, `depends_on`, `imports`, `modifies`, `uses`, or `weight >= 0.8`).
3. **Compact 64-Shard Schema 5 Routing, Tombstone Reclamation, `64 MiB` Chunked Fallback & Cold Graveyard Rotation (`--reclaim-dead`, `--graveyard-compact`, `--restore`)**:
   - Supports `@agentmemory/agentmemory@0.9.35` **schema 5** (`22`-char `base64url` digests, `10`-char build prefix `:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`, inline posting arrays up to `32` IDs / `4096` bytes with linked-list overflow, omitted record `.postings` with derived `storedPostings`, and `SHORT_DIGEST_ALPHABET` modulo-64 sharding across `mem:graph:retrieval-data:shard:00..3f`), plus full backward compatibility with schema 4, schema 3, and schema 2.
   - Deletes `record:*` entries and empty non-inventory `root:*` entries via `kvDelete` instead of leaving `{ row: null, postings: [] }` tombstones; `--reclaim-dead` uses `resolveRetrievalDataBinPaths` to scan all 64 shard `.bin` files (or legacy `.bin`) and purge verified tombstones, empty roots, and orphaned `node-degree`/`name-index`/`edge-key` keys safely without tripping the `64 MiB` `state::list_keys` IPC limit.
   - `listScopeWithFallback` gracefully falls back to `state::list_keys` + chunked `state::get` on `payload_too_large`; `applySemanticMergePlan` cleans composite `["adjacency", id]` & `["mem:graph:name-index", ...]` keys in `mem:graph:membership`.
   - `--graveyard-compact [--days N]` compresses older `~/.agentmemory/graveyard.jsonl` rows to monthly `.jsonl.gz` archives while `--restore` supports `kind: "edge"` records and `--from-archive`.
4. **Semantic Synonym Planning & Bi-Temporal Graph (`--suggest-merges`, `--merge-plan`, `--suggest-links`, `--apply-temporal`)**:
   - `--suggest-merges` scores structural/lexical synonym pairs at 0 LLM tokens (`scoreSynonymPair`); `--merge-plan` executes Hydrogen-approved merges across all 5 KV layers while bounding `node.aliases <= 10` and `sourceObservationIds <= 24` under `MAX_POSTINGS=192`.
   - `--suggest-links` bundles unlinked and low-degree `related_to`-only nodes with `mem:obs:*` observation excerpts and domain hubs; `--apply-temporal` persists rich typed relations plus bi-temporal fields (`tvalid`, `tvalidEnd`, `isLatest`, `supersededBy`).
5. **12-Tier Task-Aware Smart AI Router v4.4 (`router/smart-router.mjs`)**:
   - Routes `<observation>` / `any` requests through a fast, high-quota chain (`gemini-3.1-flash-lite-preview`, `gemini-flash-lite-latest`, `openai/gpt-oss-20b`, `gemma-4-26b-a4b-it`, `gemma-4-31b-it`, ...) and `<summary>` / `<entities>` / `<temporal_graph>` requests through an accuracy-first chain (`gemini-4-hydrogen`, `gemini-3-flash-preview`, `gemini-3.8-flash`, `gemini-flash-latest`, `openai/gpt-oss-120b`, ...).
   - Enforces a per-target `8,500`-char prompt cap on Groq tiers (`413` prevention), smart cooldowns (`413 -> 0ms`, `404 -> 30m`, `400 tool_use_failed -> 15s`, `429 PerDay / 400 -> 10m`, `499 -> 15s`, default `45s`), `<temporal_graph>` + self-closing `<relationships/>` handling, and dual-path `maintenance.lock` detection.
6. **0.9.33–0.9.35 Self-Patches, RAM Optimization & OTel-Filtered Log Healing (`--optimize-ram`, `--heal`, `--logs`)**:
   - `applyDistContentPatches` patches 10 `0.9.33`/`0.9.34`/`0.9.35` anchors: `maxReads: 4096`, `parseAttrs` & `parseTemporalGraphXml` XML decoding, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, `mem::graph-extract` `obsIds.slice(-32)` audit cap, and dual-path `maintenance.lock` guards in `mem::graph-extract` and `event::session::stopped`.
   - `--logs` / `--heal` strips `engine.log` OTel spam lines via cursor (`~/.agentmemory/.log-heal-cursor.json`) and flags `payload_too_large`, `404`, and `413` router errors.

---

## 📂 Repository Structure

```text
agentmemory-graph-linker/
├── LICENSE                                        # MIT License
├── README.md                                      # English Documentation (Default)
├── README-VN.md                                   # Vietnamese Documentation (Tiếng Việt)
├── install.sh                                     # Automated v4.5 installer & system patcher (--no-restart supported)
├── skill/
│   └── agentmemory-graph-linker/
│       ├── SKILL.md                               # Gemini 4 Hydrogen Hybrid Neuro-Symbolic skill (v4.5)
│       ├── REFERENCE.md                           # Budget math, 5-layer KV, schema 5/3/2 & changelog
│       └── scripts/
│           ├── graph-linker.mjs                   # Executable CLI, compacted 64-shard KV & verify gate (v4.5)
│           ├── edge-compactor.mjs                 # Read-budget simulator & page/global safe edge compactor
│           └── semantic-planner.mjs               # Synonym scoring, alias merging & bi-temporal links (v4.5)
├── router/
│   ├── smart-router.mjs                           # 12-Tier Task-Aware Smart AI Router v4.4 (reads ~/.agentmemory/.env)
│   └── com.agentmemory.smartrouter.plist.example  # macOS LaunchAgent template
└── tests/
    ├── edge-compactor.test.mjs                    # node:test suite for budget math & page/global compaction
    ├── graph-linker.test.mjs                      # node:test suite for schema 5/4/3/2, dist patches, reclaim & CLI
    ├── semantic-planner.test.mjs                  # node:test suite for synonym scoring & bounded merges
    └── smart-router.test.mjs                      # node:test suite for tiering, cooldowns, temporal XML & fallback
```

---

## 🚀 Quick Install (One Command)

```bash
git clone https://github.com/VisionCrizzal/agentmemory-graph-linker.git
cd agentmemory-graph-linker
bash install.sh
```

---

## 🛠️ Usage

```bash
SCRIPT=~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs

# 1. Inspect graph status & baseline invariants
node "$SCRIPT" --status
node "$SCRIPT" --verify-json [--strict]

# 2. Zero-token candidate extraction & page/global read-budget simulation (compact JSON by default)
node "$SCRIPT" --audit [--days 14]
node "$SCRIPT" --simulate-budget [--limit N] [--target-reads N] [--query-limit N] [--global]
node "$SCRIPT" --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--full] [--minify]
node "$SCRIPT" --suggest-links [--limit N] [--pair-mode] [--full] [--minify]

# 3. Safe symbolic execution & one-shot cycle (5-layer KV + Cold Graveyard)
node "$SCRIPT" --lock "Manual refactoring"
node "$SCRIPT" --dedup [--auto-safe]
node "$SCRIPT" --merge-plan '<json_or_file>' [--auto-safe] [--dry-run]
node "$SCRIPT" --prune [--days 14] [--include-stale] [--include-hallucinations] [--no-hallucinations]
node "$SCRIPT" --apply-temporal '<json_or_file>' [--dry-run]
node "$SCRIPT" --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--query-limit N] [--full]
node "$SCRIPT" --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--target-reads N] [--limit N] [--dry-run] [--strict]
node "$SCRIPT" --unlock

# 4. In-place rename, Cold Graveyard compact/restore, dead KV reclamation & explicit delete
node "$SCRIPT" --rename "Old Name or gn_id" "New Clean Name" [--type <new_type>]
node "$SCRIPT" --restore --list [--from-archive]
node "$SCRIPT" --restore --last [--from-archive]
node "$SCRIPT" --restore "Node Name or gn_id or ge_id" [--from-archive]
node "$SCRIPT" --graveyard-compact [--days 14] [--dry-run]
node "$SCRIPT" --reclaim-dead [--dry-run]
node "$SCRIPT" --delete "Node Name 1" "gn_id_2"

# 5. Zero-token linking fallback, RAM optimization & health/log recovery
node "$SCRIPT" --beautify
node "$SCRIPT" --auto
node "$SCRIPT" --dump
node "$SCRIPT" --apply /path/to/links.json
node "$SCRIPT" --optimize-ram
node "$SCRIPT" --heal                              # alias: --drain
node "$SCRIPT" --logs [--reset-cursor]
node "$SCRIPT" --help                              # or -h

# 6. Mandatory final verification gate
node "$SCRIPT" --verify-json --strict
```

---

## 📋 Changelog

- **v4.5 (2026-12-07)**:
  - **Compact 64-Shard Schema 5 & Schema 4 Support (`@agentmemory/agentmemory@0.9.35`)**: Implemented `22`-char `base64url` digests, `SHORT_DIGEST_ALPHABET` modulo-64 routing in `retrievalDataScope(control, key)`, `10`-char `keyPrefix` (`:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`), inline posting arrays (`INLINE_POSTING_IDS = 32`, `INLINE_POSTING_BYTES = 4096`) with linked-list overflow, empty root cleanup at `count === 0`, and derived record postings (`postingsOf`, `storedRecord`, `storedPostings`) omitting stored `.postings` under `schema: 5` — while keeping full `schema: 2/3/4` backward compatibility.
  - **Schema 5 `.bin` Reclamation, Offline Install & Verification**: Extended `resolveRetrievalDataBinPaths` (`schema >= 3`) and `reclaimDeadRetrievalAndOrphanKeys` to support `:rn:`/`:re:`/`:rh:`/`:o:` prefixes and posting-less tombstones, added `--no-restart` offline patching mode to `install.sh`, added comprehensive `schema: 5` unit tests (40/40 passing), and bumped `VERSION` / `PLANNER_VERSION` to `"4.5"`.
- **v4.4 (2026-11-29)**:
  - **64-Shard Schema 3 Support for `@agentmemory/agentmemory@0.9.34` (#1840)**: Added `RETRIEVAL_DATA_SHARD_COUNT = 64`, `isGraphScope`, `retrievalDataShardScope`, and `retrievalDataScope(control, key)` to route `createApplyRetrievalRecord` and `createGraphKvEngine` (`:generation:<uuid>` suffixing) across `mem:graph:retrieval-data:shard:00..3f` under `schema: 3`, while retaining backward compatibility with `0.9.33` `schema: 2` (`mem:graph:retrieval-data`).
  - **Multi-Shard `.bin` Reclamation & Index Telemetry**: Added `resolveRetrievalDataBinPaths` in `--reclaim-dead` to scan all 64 shard `.bin` snapshots (plus optional generation suffix) and verify/delete tombstones & empty roots in their exact shards (`indexSchema`, `shardFilesScanned`); added `indexSchema` + `singleScopeBytes` to `--verify-json` and `indexState` + `singleScopeBytes` to `--status`, and bumped `VERSION` / `PLANNER_VERSION` to `"4.4"`.
  - **12-Tier Smart AI Router v4.4 (`router/smart-router.mjs`)**: Removed the low-performance Z Fold 3 local LLM targets (`127.0.0.1:8080`, `192.168.1.231:8080`, `qwen2.5-3b-instruct`) and their `:8080` cooldown rule, streamlining routing to 11 cloud/Gemma LLM tiers plus Local Extractive Fallback.
- **v4.3 (2026-11-24)**:
  - **`@agentmemory/agentmemory@0.9.33` & `iii 0.25.1` Compatibility**: Updated `applyDistContentPatches` with 10 patches (`parseTemporalGraphXml` XML entity decoding, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, `mem::graph-extract` `obsIds.slice(-32)` audit cap, dual-path `maintenance.lock` in `AGENTMEMORY_DATA_DIR` + `~/.agentmemory` across `mem::graph-extract` & `event::session::stopped`), added `listScopeWithFallback` for `64 MiB` `payload_too_large` frames, and fixed composite `mem:graph:membership` cleanup in `semantic-planner.mjs` & `graph-linker.mjs`.
  - **Zero-Tombstone KV Lifecycle & Global Edge Compaction (`--reclaim-dead`, `--compact-edges --global`, `--graveyard-compact`)**: Replaced `{ row: null, postings: [] }` tombstones and empty non-inventory roots with `kvDelete`, added `--reclaim-dead` (verifying every `.bin`/graveyard candidate live via `kvGet`), added `--global` scoping to `edge-compactor.mjs`, gzipped older `graveyard.jsonl` entries to `.jsonl.gz` (`--graveyard-compact`), supported edge & `--from-archive` recovery in `--restore`, and updated `--verify-json --strict` to separate informational `pageTruncated` from `budgetExhausted`.
  - **Smart AI Router v4.3 (`router/smart-router.mjs`)**: Added per-target `8,500`-char Groq trimming (`413` avoidance), status-aware `computeCooldownMs` (`413 -> 0ms`, `404 -> 30m`, `400 tool_use_failed -> 15s`, Z Fold 3 -> `5m`), `<temporal_graph>` + self-closing `<relationships/>` handling, and dual-path `maintenance.lock` detection.
  - **Token-Efficient Consolidation (`--suggest-merges`, `--suggest-links`, `--auto-safe`)**: Compact output default (`--full` restores verbose fields) strips redundant `sourceObservationIds` arrays, deduplicates hubs into a root `hubCatalog`, groups connected synonyms into multi-node `clusters`, and splits zero-risk morphological/compact merges (`--auto-safe` with numeric version guards).
  - **Budget-Aware Linking & One-Shot Cycle (`--pair-mode`, `--apply-and-compact`)**: Separates `trulyIsolatedCount` (`globalDegree === 0`) from `viewOnlyUnlinkedCount`, surfaces compactable `deg=2` hot-hub `hubLeafGroups` (`expectedNetReadDeltaPerPair: -4` / `-2`), runs merge + link + compact + verification with 1 deferred snapshot rebuild in `--apply-and-compact`, and suppresses `[OTel]`/`[iii]` CLI stdout chatter for pure JSON parsing.
  - **14-Tier Smart AI Router v4.1 (`router/smart-router.mjs`)**: Added `gemini-4-hydrogen` (`reasoning_effort: "low"`), `gemini-3-flash-preview` (`reasoning_effort: "low"`), and `gemma-4-31b-it` (`14.4K RPD`, `timeoutMs: 25000`); prioritized Hydrogen/Gemini 3 Flash in Accuracy tier while keeping high-quota Lite/Groq/Gemma models first in Fast `<observation>` tier.
- **v4.0 (2026-11-13)**:
  - **Hybrid Neuro-Symbolic Upgrade (Gemini 4 Hydrogen)**: Added `edge-compactor.mjs` (`--simulate-budget`, `--compact-edges [--apply]`), `semantic-planner.mjs` (`--suggest-merges`, `--merge-plan`, `--suggest-links`, `--apply-temporal`), and `--verify-json [--strict]`.
  - **Task-Aware Smart AI Router v4.0**: Added `FAST_MODEL_ORDER` vs `ACCURACY_MODEL_ORDER` (`selectTargetsForFormat`), added `gemini-flash-latest`, cleaned `<observation>` `buildLocalExtractiveFallback` (removed hardcoded `.env` edges), expanded `sanitizeGraphXmlOutput` for body tags, and added entrypoint guards + `tests/*.test.mjs`.
- **v3.2 (2026-11-09)**:
  - Tuned `MAX_OBS_PER_SESSION=0` (no per-session cap) to eliminate dead-letter drops, preserved `song` & Hi-Res audio nodes, added the `event::session::stopped` watermark (`graph_wm:<sessionId>`), `extractGraphHeuristics` noise/orphan guards, `<observation>`/`<summary>` XML sanitization, and Unicode hyphen `‑` normalization (`normalizeSoftHyphens`).
- **v3.1 (2026-11-08)**:
  - Added Maintenance Lock Mode (`--lock` & `--unlock`) and the CJK & off-domain hallucination gate.
- **v3.0 (2026-11-07)**:
  - Added `--audit`, Sentry-style `--dedup`, 5-layer `--rename`, Cold Graveyard (`~/.agentmemory/graveyard.jsonl`) with `--prune` / `--restore`, `--optimize-ram`, and `parseAttrs` XML entity self-patching.
- **v2.2 (2026-11-05)**:
  - Added Zero-Token Incremental Log Inspector (`--logs` & `--heal`, #1662 / #1674), Smart AI Router Truncated Reply Failover (#1495) & Surrogate-Safe Slicing (#1598), and 5-layer `--delete` with Facet cleanup (#1642).
- **v2.1 (2026-11-05)**:
  - Added `maxReads: 4096` (`8MB`) auto-patching and automatic paused graph index resumption.
- **v2.0 (2026-11-05)**:
  - Added `--delete`, `--heal` / `--drain`, Auto-Anchor Visibility Protection (`pageNodes[0..24]`), Same-Name Entity Collision Batching, and Multi-Pass Boundary Sweep.

---

## 📄 License

This project is licensed under the [MIT License](./LICENSE) - see the [LICENSE](./LICENSE) file for details.
