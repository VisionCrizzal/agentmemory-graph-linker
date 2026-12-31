# AgentMemory Knowledge Graph Linker, Semantic Planner, Edge Compactor & Smart AI Router (v4.7.1 — Break of Dawn)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Companion for AgentMemory](https://img.shields.io/badge/Companion%20For-rohitg00%2Fagentmemory-blue.svg)](https://github.com/rohitg00/agentmemory)

🌐 **Language / Ngôn ngữ:** **🇬🇧 English** | [🇻🇳 Tiếng Việt](./README-VN.md)

> [!IMPORTANT]
> **Prerequisite / Ecosystem Requirement:**
> This toolkit is a companion skill built specifically for **[AgentMemory (`rohitg00/agentmemory`)](https://github.com/rohitg00/agentmemory)**.
> It interacts directly with the `@agentmemory/agentmemory` daemon (`0.9.35–0.9.41`, `iii 0.25.1`), WebSocket (`ws://127.0.0.1:49134`), and Knowledge Graph (`http://localhost:3113/#graph`). You must have [AgentMemory](https://github.com/rohitg00/agentmemory) installed and running to use it.

A **Hybrid Neuro-Symbolic Antigravity Skill (`agentmemory-graph-linker` v4.7.1 — "Break of Dawn")** and **Task-Aware Smart AI Router (v4.5)** engineered for **Gemini Helium & Gemini 4 Hydrogen** and `@agentmemory/agentmemory@0.9.35–0.9.41` (compact 64-shard `schema: 5` + full `schema: 2/3/4` backward compatibility). Combines full `0.9.41` parity (`mem:graph:sources` provenance scope, `GRAPH_OVERVIEW_BYTES` `maxReads: 4096`, `isGraphAutoExtractEnabled()` lock guard, `parseTemporalBlock` & `extractBatch`/`extractAll` anchors), a one-command closed-loop **`--maintain`** cycle (`--dedup -> --clean-self-loops -> --auto-safe -> --prune -> isolated-only --beautify`) with Before/After `deltaSummary`, index-integrity & `mem:graph:coverage` telemetry in `--status`/`--verify-json`, transient-pending read retries, 3-layer concurrent-writer immunity, hard symbolic merge/link safety guardrails (`evaluateMergeSafetyGuard` with URL & relative-subpath root checks, existing-endpoint enforcement, `function`/`file`/`library` plural exclusion), zero-fabrication `runBeautify` (`related_to` `w=0.35–0.4`), `viewOnlyUnlinked`-aware `--verify-json --strict`, zero-token structural audits, page/global read-budget simulation (`maxReads: 4096`), compact noise-filtered synonym/link extraction, safe edge compaction (`edge-compactor.mjs`), zero-tombstone 64-shard + dead `index-manifest` reclamation (`--reclaim-dead`), and gzipped Cold Graveyard rotation & restore.

---

## ✨ Key Features (v4.7.1 — Break of Dawn)

1. **One-Command Closed-Loop Maintenance (`--maintain`) & Accurate Verification Gate (`--verify-json [--strict]`)**:
   - `--maintain [--dry-run] [--compact-graveyard --graveyard-days N] [--target-reads 3750] [--force-view-links] [--full]` runs a lock-protected workflow: dist patches -> temporary lock -> quiescence & inventory-drift preflight (`waitForGraphIndexQuiescence`) -> `--dedup` -> `--clean-self-loops` (`removeSelfLoopEdges`) -> `--auto-safe` merges -> built-in scratch/hallucination `--prune` (`includeStale: false`) -> selective `runBeautify` (only for `globalDeg === 0` unless `--force-view-links`) -> conditional `--compact-edges` -> `--reclaim-dead` (including orphaned `mem:graph:index-manifest` pages when migration is `"ready"`) -> optional `--graveyard-compact` -> guaranteed lock release in `finally` -> `--verify-json --strict`, outputting a structured Before/After `deltaSummary`.
   - `--verify-json [--strict]` absorbs transient live-write `control.pending` blips via `fetchGraphIndexWithRetry` / `queryGraph` retries, separates `trulyIsolatedViewCount` (`globalDeg === 0`) from `viewOnlyUnlinkedCount`, checks `selfLoopCount === 0` and `inventoryCountMatch !== false` (`nodesRootDelta`/`edgesRootDelta`), reports `coverageSessionsCount`, separates `fromSnapshot: true` top-500 overviews from `overview: false` inventory read-budget checks, outputs structured JSON (`status: "verified" | "failed"`, `version: "4.7.1"`), and exits `0` iff all invariants & read-budget checks pass.
2. **Read-Budget Simulator & Page/Global Safe Edge Compaction (`--simulate-budget` & `--compact-edges`)**:
   - Models the `GraphIndexReader` `maxReads: 4096` (`8MB`) read cost across top-500 `pageNodes`, and adds `--global` to simulate or safely compact redundant low-weight `related_to` (`weight <= 0.45`) edges across historical hubs into `graveyard.jsonl` (`estimatedKvRecordsFreed`, dry-run by default; pass `--apply` to execute).
   - Strictly enforces `minDegree >= 2` so compaction never orphans nodes and preserves strong semantic edges (`fixes`, `depends_on`, `imports`, `modifies`, `uses`, or `weight >= 0.8`).
3. **Compact 64-Shard Schema 5 Routing, Tombstone Reclamation, `64 MiB` Chunked Fallback & Cold Graveyard Rotation (`--reclaim-dead`, `--graveyard-compact`, `--restore`)**:
   - Supports `@agentmemory/agentmemory@0.9.35` **schema 5** (`22`-char `base64url` digests, `10`-char build prefix `:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`, inline posting arrays up to `32` IDs / `4096` bytes with linked-list overflow, omitted record `.postings` with derived `storedPostings`, and `SHORT_DIGEST_ALPHABET` modulo-64 sharding across `mem:graph:retrieval-data:shard:00..3f`), plus full backward compatibility with schema 4, schema 3, and schema 2.
   - Deletes `record:*` entries and empty non-inventory `root:*` entries via `kvDelete` instead of leaving `{ row: null, postings: [] }` tombstones; `--reclaim-dead` uses `resolveRetrievalDataBinPaths` to scan all 64 shard `.bin` files (or legacy `.bin`) and purge verified tombstones, empty roots, orphaned `node-degree`/`name-index`/`edge-key` keys, and completed `mem:graph:index-manifest` pages safely without tripping the `64 MiB` `state::list_keys` IPC limit.
   - `listScopeWithFallback` gracefully falls back to `state::list_keys` + chunked `state::get` on `payload_too_large`; `applySemanticMergePlan` cleans composite `["adjacency", id]` & `["mem:graph:name-index", ...]` keys in `mem:graph:membership`.
   - `--graveyard-compact [--days N]` compresses older `~/.agentmemory/graveyard.jsonl` rows to monthly `.jsonl.gz` archives while `--restore` supports `kind: "edge"` records and `--from-archive`.
4. **Helium-Safe Semantic Guardrails, Synonym Planning & Bi-Temporal Graph (`--suggest-merges`, `--merge-plan`, `--suggest-links`, `--apply-temporal`)**:
   - `--suggest-merges` pre-filters disjoint file basenames, conflicting path/URL/relative-subpath roots, & attached numeric version mismatches by default (`--include-noisy` opts back in) and excludes `function`/`file`/`library` from `plural_singular_safe`; `--merge-plan` enforces `evaluateMergeSafetyGuard` (`disjoint_file_basenames_blocked`, `conflicting_path_roots_blocked`, `numeric_version_mismatch_blocked` unless `--force`) while bounding `node.aliases <= 10` and `sourceObservationIds <= 24`.
   - `--suggest-links` bundles unlinked and low-degree `related_to`-only nodes with `mem:obs:*` excerpts and domain hubs; `--apply-temporal` rejects ghost endpoints by default (`existingOnly: true` unless `--allow-new-nodes`) and persists bi-temporal fields (`tvalid`, `tvalidEnd`, `isLatest`, `supersededBy`).
5. **12-Tier Task-Aware Smart AI Router v4.5 (`router/smart-router.mjs`)**:
   - Routes `<observation>` / `any` requests through a fast, high-quota chain (`gemini-3.1-flash-lite-preview`, `gemini-flash-lite-latest`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`, `gemma-4-26b-a4b-it`, `gemma-4-31b-it`, ...) and `<summary>` / `<entities>` / `<temporal_graph>` requests through an accuracy-first chain (`gemini-4-hydrogen`, `gemini-3-flash-preview`, `gemini-3.8-flash`, `gemini-flash-latest`, `openai/gpt-oss-120b`, ...).
   - Enforces a per-target `8,500`-char prompt cap on Groq tiers (`413` prevention), `14s` timeouts on Gemma 4 & Gemini 3.1 Flash Lite, exponential backoff (`1m -> 3m -> 5m`) on consecutive `503` / timeout errors, self-loop stripping & `brain/<uuid>/scratch` blocking, compact single-line error logs, `<temporal_graph>` + self-closing `<relationships/>` handling, and dual-path `maintenance.lock` detection.
6. **Dist Self-Patches, RAM Optimization & OTel-Filtered Log Healing (`--optimize-ram`, `--heal`, `--logs`)**:
   - `applyDistContentPatches` patches 11 runtime anchors: `maxReads: 4096`, `parseAttrs` & `parseTemporalGraphXml` XML decoding, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, `mem::graph-extract` `obsIds.slice(-32)` audit cap, dual-path `maintenance.lock` guards in `mem::graph-extract` and `event::session::stopped`, and mid-flight `extractBatch` / `extractAll` `maintenance.lock` guards (preventing concurrent daemon writes during maintenance).
   - `--logs` / `--heal` strips `engine.log` OTel spam lines via cursor (`~/.agentmemory/.log-heal-cursor.json`), monitors `agentmemory-watcher.error.log`, and flags `payload_too_large`, `404`, `413`, `router_upstream_503`, `router_timeout_storm`, and `router_extractive_fallback_storm` without false-resuming transient live-write pauses.

---

## 📂 Repository Structure

```text
agentmemory-graph-linker/
├── LICENSE                                        # MIT License
├── README.md                                      # English Documentation (Default)
├── README-VN.md                                   # Vietnamese Documentation (Tiếng Việt)
├── install.sh                                     # Automated v4.7.1 installer & system patcher (--no-restart supported)
├── skill/
│   └── agentmemory-graph-linker/
│       ├── SKILL.md                               # 2-Rail Helium & Hydrogen Hybrid Neuro-Symbolic skill (v4.7.1)
│       ├── REFERENCE.md                           # Budget math, 5-layer KV, schema 5/3/2, guardrails & changelog
│       └── scripts/
│           ├── graph-linker.mjs                   # Executable CLI, --maintain cycle, --clean-self-loops & verify gate (v4.7.1)
│           ├── edge-compactor.mjs                 # Read-budget simulator & page/global safe edge compactor
│           └── semantic-planner.mjs               # Guarded synonym scoring, alias merging & bi-temporal links (v4.7.1)
├── router/
│   ├── smart-router.mjs                           # 12-Tier Task-Aware Smart AI Router v4.5 (reads ~/.agentmemory/.env)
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

# 1. Inspect graph status, baseline invariants, or run 1-command closed-loop maintenance
node "$SCRIPT" --status
node "$SCRIPT" --verify-json [--strict]
node "$SCRIPT" --maintain [--target-reads N] [--limit N] [--compact-graveyard] [--graveyard-days N] [--no-auto-safe] [--no-strict] [--force-view-links] [--full] [--dry-run] [--quiet] [--minify]

# 2. Zero-token candidate extraction & page/global read-budget simulation (compact JSON by default)
node "$SCRIPT" --audit [--days 14]
node "$SCRIPT" --simulate-budget [--limit N] [--target-reads N] [--query-limit N] [--global]
node "$SCRIPT" --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--include-noisy] [--full] [--minify]
node "$SCRIPT" --suggest-links [--limit N] [--pair-mode] [--full] [--minify]

# 3. Safe symbolic execution & one-shot cycle (5-layer KV + Cold Graveyard)
node "$SCRIPT" --lock "Manual refactoring"
node "$SCRIPT" --dedup [--auto-safe]
node "$SCRIPT" --clean-self-loops [--dry-run] [--quiet] [--json]
node "$SCRIPT" --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run]
node "$SCRIPT" --prune [--days 14] [--include-stale] [--include-hallucinations] [--no-hallucinations]
node "$SCRIPT" --apply-temporal '<json_or_file>' [--allow-new-nodes] [--dry-run]
node "$SCRIPT" --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--query-limit N] [--full]
node "$SCRIPT" --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--force] [--allow-new-nodes] [--target-reads N] [--limit N] [--dry-run] [--strict]
node "$SCRIPT" --unlock

# 4. In-place rename, Cold Graveyard compact/restore, dead KV reclamation & explicit delete
node "$SCRIPT" --rename "Old Name or gn_id" "New Clean Name" [--type <new_type>]
node "$SCRIPT" --restore --list [--from-archive]
node "$SCRIPT" --restore --last [--from-archive]
node "$SCRIPT" --restore "Node Name or gn_id or ge_id" [--from-archive]
node "$SCRIPT" --graveyard-compact [--days 14] [--dry-run]
node "$SCRIPT" --reclaim-dead [--dry-run]
node "$SCRIPT" --rebuild-snapshot [--force-kv] [--quiet] [--json]
node "$SCRIPT" --delete "Node Name 1" "gn_id_2"

# 5. Zero-token linking fallback, RAM optimization & health/log recovery
node "$SCRIPT" --beautify [--force-view-links] [--quiet] [--json]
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

- **v4.7.1 — "Break of Dawn" (2027-01-01)**:
  - **Full `@agentmemory/agentmemory@0.9.41` Compatibility (`mem:graph:sources` + 11-Anchor Dist Patches)**: Added `0.9.41`'s new `mem:graph:sources` provenance scope to `GRAPH_SCOPES` / `isGraphScope`; updated `applyDistContentPatches` for all `0.9.41` bundle signatures while keeping `0.9.35–0.9.40` backward compatibility (`maxReads: 4096` with `GRAPH_OVERVIEW_BYTES`, native `parseAttrs` `decodeXmlText` detection, `parseTemporalBlock` XML decoding, `brain/<uuid>/scratch` + `extractGraphHeuristics` wrapper orphan filter, `llmPass` 5-arg signature, `recordAudit` with `nodesRejected`, `event::session::stopped` lock guard honoring `isGraphAutoExtractEnabled()` + `nameSession`, and mid-flight `extractBatch`/`extractAll` lock guards with `rejected: {}`); bumped `VERSION` / `PLANNER_VERSION` to `"4.7.1"`.

- **v4.7.0 (2026-12-26)**:
  - **Self-Healing `--maintain` (`--prune` before `--beautify`), URL/Subpath Merge Safety, Dead Manifest Reclamation, Transient-Pending Retries & Smart Router v4.5**: Wired scratch/hallucination `--prune` (`includeStale: false`, including `brain/<uuid>/scratch`) into `--maintain` right before `beautifyPass1` (exposing `prunedScratchCount` & `orphanManifestReclaimed` in `deltaSummary`); hardened `classifyPathRoot`/`hasConflictingPathRoots` in `semantic-planner.mjs` to block distinct `https?://` URL paths/origins and distinct multi-segment relative parent dirs; added safe `mem:graph:index-manifest` reclamation to `--reclaim-dead` whenever `migrationJob.state === "ready"`; added `fetchGraphIndexWithRetry` and `queryGraph` transient-pending retries across `--status`, `--verify-json`, `--heal`, and `--logs` (plus `agentmemory-watcher.error.log` and router `503`/timeout/fallback storm diagnostics); upgraded `smart-router.mjs` to **v4.5** (promoting `qwen/qwen3.8-27b` ahead of Gemma 4 in fast tier, `14s` Gemma/Flash-Lite timeouts, `1m -> 3m -> 5m` exponential backoff on `503`/timeout, self-loop stripping, `brain/<uuid>/scratch` gate, and compact single-line error logs).

- **v4.5.7 (2026-12-24)**:
  - **Before/After `deltaSummary`, Index-Integrity Telemetry & Graveyard Compaction Accuracy**: Added structured Before/After `deltaSummary` to `--maintain` (`nodesBefore/After/Delta`, `edgesBefore/After/Delta`, `duplicatesMerged`, `autoSafeMerged`, `selfLoopsRemoved`, `readsAfter/maxReads`, `durationMs`), exported `inspectIndexIntegrity` exposing `inventoryCountMatch`, `nodesRootDelta`, `edgesRootDelta`, and `coverageSessionsCount` in `--status` & `--verify-json --strict` (`checks.inventoryConsistent`), fixed `--graveyard-compact` `savingsPercent` to measure incremental `archiveDeltaBytes` instead of pre-existing `.jsonl.gz` sizes while skipping untouched archives, removed the duplicate `--clean-self-loops` branch in `main()`, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5.7"`.
- **v4.5.6 (2026-12-24)**:
  - **3-Layer Concurrent-Writer Immunity & Index-Rebuild Guardrail**: Added dist patch #11 (`extractBatchLockGuard`) guarding `0.9.40+` `extractAll` batch loop and `extractBatch` pre-`persistGraphDelta` against `maintenance.lock` (covering both `mem::graph-extract` and `mem::graph-build` without falsely marking `mem:graph:coverage`), added `waitForGraphIndexQuiescence` (3 stable clean `retrieval-control` polls + `nodes`/`edges` inventory-count drift preflight) before `--maintain`, `--dedup`, `--compact-edges --apply`, `--merge-plan`, and `--apply-and-compact`, enforced `assertControlUnchanged` (`GraphIndexConflictError`) inside `createApplyRetrievalRecord`, `removeSelfLoopEdges`, and `compactRedundantEdges` to prevent stale `retrieval-control` overwrites, added `SKILL.md` Guardrail Rule #5 forbidding unapproved `graph-index migrate` rebuilds, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5.6"`.
- **v4.5.5 (2026-12-24)**:
  - **`@agentmemory/agentmemory@0.9.40` Dist Patch Anchors, `mem:graph:coverage` & `selfLinksExcluded`**: Updated 5 `applyDistContentPatches` anchors for `0.9.40` (`parseTemporalGraphXml` `answerText` wrapper, `mem::graph-extract` `{ observations | sessionId }` lock guard, `extractBatch` `llmPass` orphan filter, `counts.nodes`/`counts.edges` audit cap, and `event::session::stopped` lock wrapper honoring native `mem:graph:coverage` and preserving `await nameSession`), added `mem:graph:coverage` to `GRAPH_SCOPES` / `isGraphScope`, set `selfLinksExcluded: true` on `buildGraphSnapshotPayload`, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5.5"` (`53/53` unit tests passing).
- **v4.5.4 (2026-12-21)**:
  - **`@agentmemory/agentmemory@0.9.39` Snapshot-Overview Budget Safety, `snapshotStale` Clearing & `--rebuild-snapshot` Fallback**: Updated `queryGraph`, `resolveGraphInputs`, `runVerifyJson`, `runMaintainCycle`, and `buildSemanticLinkBatch` to evaluate `GraphIndexReader` read budgets on `{ overview: false }` inventory pages rather than `0.9.39`'s `fromSnapshot: true` top-500 hubs; added `clearSnapshotStaleControl` and out-of-process chunked `rebuildSnapshotFromKv` (`--rebuild-snapshot`) fallback whenever daemon `mem::graph-snapshot-rebuild` fails its `6000ms` enumeration timeout or `25k`-node ceiling, ensuring clean ranked top-500 previews (`fromSnapshot: true`) immediately after maintenance.
  - **Updated `0.9.39` Dist Patch Anchors (`applyDistContentPatches`)**: Patched `0.9.39`'s `const budget = { maxReads: 2048, ... }` and `createGraphIndexReader(kv, ...)` to `4096` / `8 MiB`, updated `event::session::stopped` watermark/lock patching while preserving `await nameSession(kv, data.sessionId);`, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5.4"` (`52/52` unit tests passing).
- **v4.5.3 (2026-12-19)**:
  - **Zero-Fabrication `runBeautify` & `pickAnchorForIsolatedNode` (`graph-linker.mjs`)**: Stopped `runBeautify` from force-linking `viewOnlyUnlinked` (`globalDeg >= 1`) nodes via round-robin `uses` `w=0.9` edges by default (`--force-view-links` opts back in), linking ONLY `globalDeg === 0` nodes via shared observation -> same-domain token overlap -> domain anchor fallback with `related_to` (`w=0.35–0.4`).
  - **Self-Loop Cleanup (`--clean-self-loops`) & Honest `--verify-json` Gates**: Added `removeSelfLoopEdges` (archived to Cold Graveyard as `self_loop_removed`, wired inside `--maintain` after `--dedup`), separated `trulyIsolatedViewCount` from `viewOnlyUnlinkedCount` + added `selfLoopCount` in `evaluateVerifyInvariants`/`runVerifyJson`, skipped unnecessary `beautify` sweeps in `--maintain` when `globalDeg0Count === 0`, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5.3"` (`48/48` unit tests passing).
- **v4.5.2 (2026-12-19)**:
  - **Closed-Loop `--maintain` Pipeline (`runMaintainCycle`)**: Added a single-command maintenance runner (`--maintain [--dry-run] [--target-reads 3750] [--compact-graveyard] [--graveyard-days N] [--full]`) that auto-locks, runs `--dedup` + `--auto-safe` merges, runs `--beautify`, triggers edge compaction if needed (omitting verbose `compactedEdges`/`hotHubsAfter` by default unless `--full`), runs an automatic post-compaction boundary `beautifySweep`, executes `--reclaim-dead` + optional Cold Graveyard gzip rotation, releases the lock cleanly in `finally`, and runs `--verify-json --strict`.
  - **Helium-Proof Symbolic Guardrails & 2-Rail `SKILL.md`**: Exported `evaluateMergeSafetyGuard` in `semantic-planner.mjs` (enforced inside `applySemanticMergePlan` against disjoint normalized basenames, conflicting path roots such as `/Users/<user>/...` vs `/Library/...`, and attached numeric/version mismatches unless `--force`), pre-filtered noisy pairs in `--suggest-merges` (`--include-noisy` to opt out), excluded `function`/`file`/`library` from `plural_singular_safe`, defaulted `applyTemporalLinks` to `existingOnly: true` unless `--allow-new-nodes`, streamlined `SKILL.md` into a 2-Rail Helium-Proof workflow, and verified `@agentmemory/agentmemory@0.9.35–0.9.37` compatibility (`46/46` unit tests passing).
- **v4.5 (2026-12-07)**:
  - **Compact 64-Shard Schema 5 & Schema 4 Support (`@agentmemory/agentmemory@0.9.35`)**: Implemented `22`-char `base64url` digests, `SHORT_DIGEST_ALPHABET` modulo-64 routing in `retrievalDataScope(control, key)`, `10`-char `keyPrefix` (`:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`), inline posting arrays (`INLINE_POSTING_IDS = 32`, `INLINE_POSTING_BYTES = 4096`) with linked-list overflow, empty root cleanup at `count === 0`, and derived record postings (`postingsOf`, `storedRecord`, `storedPostings`) omitting stored `.postings` under `schema: 5` — while keeping full `schema: 2/3/4` backward compatibility.
  - **Schema 5 `.bin` Reclamation, Offline Install & Verification**: Extended `resolveRetrievalDataBinPaths` (`schema >= 3`) and `reclaimDeadRetrievalAndOrphanKeys` to support `:rn:`/`:re:`/`:rh:`/`:o:` prefixes and posting-less tombstones, added `--no-restart` offline patching mode to `install.sh`, added comprehensive `schema: 5` unit tests (40/40 passing), and bumped `VERSION` / `PLANNER_VERSION` to `"4.5"`.
- *For earlier releases (`v2.0–v4.4`), see `git log`.*

---

## 📄 License

This project is licensed under the [MIT License](./LICENSE) - see the [LICENSE](./LICENSE) file for details.
