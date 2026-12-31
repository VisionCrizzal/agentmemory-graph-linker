---
name: agentmemory-graph-linker
description: Hybrid neuro-symbolic companion skill for AgentMemory (v4.7.1 "Break of Dawn", Gemini Helium & Hydrogen safe, @agentmemory/agentmemory@0.9.35–0.9.41 compacted 64-shard schema 5 + schema 2/3/4 compatibility). Runs one-command closed-loop graph maintenance (--maintain [--compact-graveyard] [--graveyard-days N]) with built-in scratch/hallucination pruning before beautify, Before/After deltaSummary, quiescence/inventory-drift preflight & optimistic concurrency guards, index integrity & coverage telemetry (--status / --verify-json --strict), transient-pending read retries, zero-token audits (--audit), self-loop cleanup (--clean-self-loops), read-budget simulation (--simulate-budget [--global]), safe redundant edge compaction (--compact-edges [--global]), tombstone/empty-root/orphan/dead-manifest reclamation (--reclaim-dead), Cold Graveyard gzip rotation & restore (--graveyard-compact / --restore --from-archive), noise-filtered synonym/link batching (--suggest-merges / --suggest-links --pair-mode), zero-risk auto-safe merging (--auto-safe) with URL & relative-subpath root guards, guarded apply-and-compact cycles (--apply-and-compact / --cycle), 5-layer atomic alias merges (--merge-plan), existing-endpoint bi-temporal linking (--apply-temporal), maintenance locking (--lock / --unlock), RAM/log healing (--optimize-ram / --heal / --logs), safe isolated-only linking fallback (--beautify / --auto), and clean JSON stdout (--quiet / --json / --minify).
user-invocable: true
---

# AgentMemory Knowledge Graph Linker, Semantic Planner, Edge Compactor & RAM Optimizer (v4.7.1 — Break of Dawn)

> **Companion Skill for [AgentMemory (`rohitg00/agentmemory`)](https://github.com/rohitg00/agentmemory)**  
> Requires [`@agentmemory/agentmemory`](https://github.com/rohitg00/agentmemory) daemon (`0.9.35–0.9.41`, `iii 0.25.1`) and engine running locally. Distributed under the [MIT License](./LICENSE).

Hybrid Neuro-Symbolic skill upgraded for **v4.7.1 ("Break of Dawn") — Full `@agentmemory/agentmemory@0.9.41` Parity, `mem:graph:sources` Provenance Scope & Updated 11-Anchor Dist Patches** on `@agentmemory/agentmemory@0.9.35–0.9.41` compact 64-shard `schema: 5` (plus `schema: 2/3/4` backward compatibility): supports `0.9.41`'s `mem:graph:sources` scope, `GRAPH_OVERVIEW_BYTES`, native `parseAttrs` `decodeXmlText`, `parseTemporalBlock`, `extractGraphHeuristics` wrapper, `isGraphAutoExtractEnabled()` lock guard, and updated `extractBatch`/`extractAll` mid-flight lock anchors; runs scratch/hallucination `--prune` automatically inside `--maintain` before `beautify`, guards `https?://` URL paths & distinct multi-segment relative subpaths from false auto-safe merges, reclaims orphaned `mem:graph:index-manifest` pages inside `--reclaim-dead` when migration state is `"ready"`, absorbs transient live-write `state: "paused"` / `"Graph index is unavailable"` blips via `fetchGraphIndexWithRetry` and `queryGraph` retries, pairs with **Smart Router v4.5**, reports structured Before/After `deltaSummary`, surfaces `inventoryCountMatch`/`nodesRootDelta`/`edgesRootDelta` & `mem:graph:coverage` session count in `--status` & `--verify-json --strict`, adds 3-layer concurrent-writer immunity, enforces hard prohibition against unapproved `graph-index migrate` rebuilds, and supports zero-fabrication `runBeautify` and Cold Graveyard gzip rotation & restore.

## 2-Rail Helium-Proof Workflow

### Guardrail Rules (Do Not Violate)
1. **Default to Rail A (`--maintain`)** for routine cleanup/optimization — do not chain 5+ manual commands when one closed-loop command handles locking, dedup, auto-safe merges, edge compaction, boundary sweep, reclaim, and strict verification.
2. **Never pass `--force`** on `--merge-plan` or `--apply-and-compact` unless the user explicitly asks to override `disjoint_file_basenames_blocked`, `conflicting_path_roots_blocked`, or `numeric_version_mismatch_blocked`.
3. **Never invent new nodes** in `--apply-temporal` / `--apply-and-compact` links — missing endpoints are rejected (`unknown_source_endpoint:*` / `unknown_target_endpoint:*`) unless `--allow-new-nodes` is explicitly requested.
4. **Never skip `--verify-json --strict`** after manual mutations (`--maintain` already releases its lock in `finally` and runs strict verification automatically).
5. **NEVER trigger `graph-index migrate` or mutate `mem:graph:retrieval-control.status` to `"paused"` without explicit user confirmation** — full schema-5 index rebuilds on 20k+ node corpora take **45–90 minutes** (sweeping all 64 shards + re-indexing every node/edge). If `--maintain`, `--verify-json`, or `/agentmemory/graph/query` fails with `concurrent_graph_index_mutation`, `graph_index_busy_concurrent_writer`, `graph_index_inventory_drift`, `paused`, or `"Graph index could not be read consistently"`, **STOP immediately**, verify `maintenance.lock` is released, report the exact status/delta, and ask the user before taking any rebuild action.

### Rail A — 1-Command Closed-Loop Maintenance (Default)
```bash
SCRIPT=~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs

# Optional read-only preview (0 mutations, 0 locks):
node "$SCRIPT" --maintain --dry-run --quiet --json

# Execute closed-loop maintenance (auto-locks -> dedup -> clean-self-loops -> autoSafe -> prune scratch/hallucinations -> beautify [globalDeg===0 only] -> budget compaction -> reclaim-dead [+ dead index-manifests] -> optional graveyard compact -> unlocks -> verify-json --strict):
node "$SCRIPT" --maintain --compact-graveyard --graveyard-days 1 --target-reads 3750
```
- `--maintain` keeps JSON compact by default (omitting `compactedEdges` and `hotHubsAfter`; pass `--full` for verbose edge lists), includes a top-level Before/After `deltaSummary` (`nodesBefore/After`, `edgesBefore/After`, `duplicatesMerged`, `selfLoopsRemoved`, `prunedScratchCount`, `orphanManifestReclaimed`, `readsAfter/maxReads`, `durationMs`) for clear plain-language reporting, prunes transient scratch/hallucination nodes before `beautify` so any newly orphaned neighbor is reconnected automatically, skips `runBeautify` whenever `globalDeg0Count === 0` (unless `--force-view-links` is passed), releases its temporary lock cleanly in `finally` before verification, and returns exit `0` (`status: "maintained"`) only when `--verify-json --strict` passes.

### Rail B — Guided Semantic Merge & Typed Linking (Deep Review)
1. **Extract noise-filtered candidates (0 LLM tokens)**:
   ```bash
   node "$SCRIPT" --suggest-merges --clusters-only --quiet --json
   node "$SCRIPT" --suggest-links --pair-mode --quiet --json
   ```
   - Disjoint filenames (`ChatFeature.java` vs `InboxFeature.java`), `function`/`file`/`library` plurals (`plistlib.load` vs `plistlib.loads`), and attached numeric versions (`v0.9.36` vs `v0.9.37`) are filtered/un-auto-safed by default (`--include-noisy` opts back in for inspection).
2. **Draft ID-only JSON payloads**:
   - `merges.json`: `[{ "keep": "<winner_id>", "merge": ["<alias_id>"], "canonicalName": "..." }]` using exact IDs from `clusters` / `candidates`.
   - `links.json`: `[{ "source": "<existing_id_or_name>", "target": "<existing_id_or_name>", "type": "uses|implements|depends_on|fixes|configures|...", "weight": 0.9 }]` referencing existing graph endpoints (`trulyIsolated` + `hubLeafGroups` leaf pairs).
3. **One-shot apply + verify**:
   ```bash
   node "$SCRIPT" --apply-and-compact --merges merges.json --links links.json --auto-safe --target-reads 3750 --limit 500
   node "$SCRIPT" --verify-json --strict
   ```
- Pass `--dry-run` on `--apply-and-compact` to preview first. Release manual `--lock` via `--unlock` only if you invoked `--lock` directly.
- Additional manual maintenance tools when needed: `--reclaim-dead [--dry-run]`, `--compact-edges --global [--apply]`, `--graveyard-compact [--days N] [--dry-run]`.

### Verification Exit Contract & Zero-Token Fallback
- **`--verify-json [--strict]`**: Exit `0` (`status: "verified"`) iff `trulyIsolatedViewCount === 0 && globalDeg0Count === 0 && selfLoopCount === 0 && incompleteRecords === 0 && inventoryCountMatch !== false && auditReducible === 0 && (!strict || !budgetExhausted)` (`viewOnlyUnlinked` nodes with `globalDegree >= 1` and `pageTruncated` pagination do not false-fail `strict`); exit `1` otherwise.
- **`--beautify [--force-view-links]` / `--auto`**: `runBeautify` defaults to linking ONLY genuinely isolated nodes (`globalDeg === 0`) via shared observation -> domain token overlap -> curated domain anchor using lightweight `related_to` (`w=0.35–0.4`), never fabricating `uses` `w=0.9` edges on `viewOnlyUnlinked` nodes unless `--force-view-links` is explicitly passed.

## Quick start (CLI reference)

```bash
SCRIPT=~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs

# 1. Inspect view status, unlinked count, lock state & verification gate
node "$SCRIPT" --status
node "$SCRIPT" --verify-json [--strict] [--days 14]

# 2. Maintenance Lock (freezes background LLM extraction in Smart Router & worker at 0ms, 0 tokens)
node "$SCRIPT" --lock "Manual refactoring"
node "$SCRIPT" --unlock

# 3. Zero-token candidate extraction & read-budget simulation (clean JSON stdout)
node "$SCRIPT" --audit [--days 14]
node "$SCRIPT" --simulate-budget [--limit N] [--target-reads N] [--query-limit N] [--global]
node "$SCRIPT" --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--include-noisy] [--full] [--minify]
node "$SCRIPT" --suggest-links [--limit N] [--pair-mode] [--full] [--minify]

# 4. Closed-loop maintenance & guarded symbolic execution (5-layer KV + Cold Graveyard)
node "$SCRIPT" --maintain [--target-reads N] [--limit N] [--compact-graveyard] [--graveyard-days N] [--no-auto-safe] [--no-strict] [--force-view-links] [--full] [--dry-run] [--quiet] [--minify]
node "$SCRIPT" --dedup [--auto-safe]
node "$SCRIPT" --clean-self-loops [--dry-run] [--quiet] [--json]
node "$SCRIPT" --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run]
node "$SCRIPT" --prune [--days 14] [--include-stale] [--include-hallucinations] [--no-hallucinations]
node "$SCRIPT" --apply-temporal '<json_or_file>' [--allow-new-nodes] [--dry-run]
node "$SCRIPT" --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--query-limit N] [--full]
node "$SCRIPT" --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--force] [--allow-new-nodes] [--target-reads N] [--limit N] [--dry-run] [--strict]

# 5. In-place rename, lossless Cold Graveyard compact/restore, dead KV reclamation & explicit delete
node "$SCRIPT" --rename "Old Node Name or gn_id" "Clean New Name" [--type <new_type>]
node "$SCRIPT" --restore --list [--from-archive]
node "$SCRIPT" --restore --last [--from-archive]
node "$SCRIPT" --restore "Node Name or gn_id or ge_id" [--from-archive]
node "$SCRIPT" --graveyard-compact [--days 14] [--dry-run]
node "$SCRIPT" --reclaim-dead [--dry-run]
node "$SCRIPT" --rebuild-snapshot [--force-kv] [--quiet] [--json]
node "$SCRIPT" --delete "Node Name 1" "gn_node_id_2"

# 6. Zero-token linking fallbacks, RAM optimization & log/health recovery
node "$SCRIPT" --beautify [--force-view-links] [--quiet] [--json]
node "$SCRIPT" --auto
node "$SCRIPT" --dump
node "$SCRIPT" --apply /path/to/links.json
node "$SCRIPT" --optimize-ram
node "$SCRIPT" --heal          # alias: --drain
node "$SCRIPT" --logs [--reset-cursor]
node "$SCRIPT" --help          # or -h
```

## Architecture & Hardening Highlights (v4.7.1 — Break of Dawn)

1. **Read-Budget Simulator & Safe Page/Global Edge Compaction (`edge-compactor.mjs`)**:
   - Models the exact `GraphIndexReader` `maxReads: 4096` (`8MB`) read cost across inventory `pageNodes` (passing `overview: false` on `0.9.39+` so snapshot-served top-500 hubs are never misclassified as `GraphIndexReader` budget overflow), clears `snapshotStale` after snapshot rebuilds, and automatically falls back to out-of-process `rebuildSnapshotFromKv` (`--rebuild-snapshot`) whenever daemon `mem::graph-snapshot-rebuild` hits its `6000ms` timeout or `25k`-node ceiling. Safely compacts redundant `related_to` (`weight <= 0.45`) hub edges (`page` or `--global` scope) while enforcing `minDegree >= 2` and preserving strong semantic edges (`fixes`, `depends_on`, `imports`, `modifies`, `uses`, `weight >= 0.8`).
2. **Helium-Safe Semantic Guardrails & Bi-Temporal Edges (`semantic-planner.mjs`)**:
   - `evaluateMergeSafetyGuard` blocks disjoint file basenames (`ChatFeature.java` vs `InboxFeature.java`, `querylog.json` vs `querylog.json.1`, `ITU-2020.icc` vs `ITU-709.icc`, `NSScrubber.h` vs `NSScrubberItemView.h`), conflicting path/URL roots (`conflicting_path_roots_blocked`: `/Users/.../Fonts` vs `/Library/Fonts`, `/System/Library/Fonts` vs `/Library/Fonts`, `~/a/config.json` vs `~/b/config.json`, `https://.../main/Modding/README.md` vs `https://.../main/README.md`, URL vs local path, and distinct multi-segment relative parent dirs such as `$(getconf ...)/ext/file.kbdx` vs `$(getconf ...)/file.kbdx`), and attached numeric/version mismatches (`v0.9.36` vs `v0.9.37`, `Python2` vs `Python3`) in both `--suggest-merges` pre-filtering (`--include-noisy` opts back in) and `--merge-plan` execution unless `--force` is set, while still merging equivalent home-path variants (`~/.../graph-linker.mjs` vs `/Users/.../graph-linker.mjs`, `/data/adb/agh/` vs `/data/adb/agh`).
   - Excludes `function`, `file`, and `library` nodes from `plural_singular_safe` (protecting `plistlib.load` vs `plistlib.loads`), enforces `existingOnly: true` in `applyTemporalLinks` unless `--allow-new-nodes` is passed, bounds `aliases <= 10` / `sourceObservationIds <= 24`, cleans composite `mem:graph:membership` keys, and tracks bi-temporal versioning (`tvalid`, `tvalidEnd`, `isLatest: false`, `supersededBy`).
3. **Closed-Loop `--maintain`, Zero-Fabrication `runBeautify`, Compact 64-Shard Schema 5 (`0.9.35–0.9.40`) & Self-Patches (`graph-linker.mjs`)**:
   - `runMaintainCycle` (`--maintain`) orchestrates lock -> `waitForGraphIndexQuiescence` (3 stable clean `retrieval-control` polls + `nodes`/`edges` inventory-count drift preflight) -> `--dedup` -> `--clean-self-loops` (`removeSelfLoopEdges`) -> `--auto-safe` merges -> built-in scratch/hallucination `--prune` (`includeStale: false`, including `brain/<uuid>/scratch` while preserving `~/.gemini/antigravity/scratch/`) -> selective `runBeautify` (only if `globalDeg0Count > 0` or `--force-view-links`) -> read-budget compaction (`--target-reads 3750` default) -> `--reclaim-dead` (including orphaned `mem:graph:index-manifest` pages whenever `migrationJob.state === "ready"`) -> optional `--compact-graveyard --graveyard-days N` -> lock release in `finally` -> `--verify-json --strict`.
   - **Transient-Pending Read Resilience (`fetchGraphIndexWithRetry` & `queryGraph`)**: Retries brief `0.9.40` live-write `state: "paused"` / `"Graph index is unavailable"` blips across `--status`, `--verify-json`, `--heal`, and `--logs` so active daemon commits never trigger false `"paused"` alerts or premature `POST /graph/index/resume` calls.
   - **Optimistic Concurrency Guard (`assertControlUnchanged`)**: `createApplyRetrievalRecord` verifies `mem:graph:retrieval-control/current` (`status === "ready"`, no `pending`/`batchPending`, matching `buildId` & `revision`) before every write and commit, failing fast with `GraphIndexConflictError` (`concurrent_graph_index_mutation`) instead of clobbering concurrent daemon writes or drifting `root.count !== ctrl.nodes`.
   - `pickAnchorForIsolatedNode` matches isolated nodes via shared observations (`related_to`, `w=0.4`), same-domain token overlap (`related_to`, `w=0.35`), or domain anchor fallback (`related_to`, `w=0.35`), leaving `viewOnlyUnlinked` nodes untouched by default so `0.9` semantic links are never fabricated.
   - Supports `@agentmemory/agentmemory@0.9.35–0.9.41` `schema: 5` (`22`-char `base64url` digests, `10`-char build prefix `:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`, `INLINE_POSTING_IDS = 32` / `INLINE_POSTING_BYTES = 4096` inline root arrays with linked-list overflow, `storedRecord` omitting `.postings` with on-demand `storedPostings` derivation, and `SHORT_DIGEST_ALPHABET` modulo-64 routing across `mem:graph:retrieval-data:shard:00..3f`, plus `mem:graph:coverage` and `0.9.41` `mem:graph:sources` in `isGraphScope`), plus full backward compatibility with `schema: 4`, `schema: 3`, and `schema: 2`.
   - `resolveRetrievalDataBinPaths` scans all shard `.bin` snapshots (`mem%3Agraph%3Aretrieval-data%3Ashard%3A00..3f.bin`) with optional `:generation:<uuid>` suffixes; `--verify-json` and `--status` expose `indexSchema`, `singleScopeBytes`, `fromSnapshot`, and `snapshotStale`.
   - `applySystemAndRamPatches` patches all 11 runtime anchors across `0.9.35–0.9.41`: `maxReads: 4096` (covering inline `state`/`kv` readers, `const budget`, and `0.9.41` `GRAPH_OVERVIEW_BYTES`), `parseAttrs` (recognizing `0.9.41` native `decodeXmlText`) & `parseTemporalGraphXml`/`parseTemporalBlock` XML decoding, `extractGraphHeuristics` noise/brain-scratch/orphan guards, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, `extractBatch` `llmPass` orphan filtering, `mem::graph-extract` `obsIds.slice(-32)` audit cap, dual-path `maintenance.lock` guards (`AGENTMEMORY_DATA_DIR` + `~/.agentmemory`) in `mem::graph-extract` and `event::session::stopped` (honoring `0.9.41` `isGraphAutoExtractEnabled()` and preserving `await nameSession(...)`), and mid-flight `extractBatch` (pre-`persistGraphDelta`) & `extractAll` batch-loop `maintenance.lock` guards.
   - `createApplyRetrievalRecord` uses `kvDelete` instead of `{ row: null, postings: [] }` tombstones and prunes empty non-inventory roots; `--reclaim-dead` sweeps historical tombstones, empty roots, orphaned `node-degree`/`name-index`/`edge-key` keys, and completed `mem:graph:index-manifest` pages safely without triggering 64 MiB `state::list_keys` overflows.
4. **Smart Router v4.5 & Unicode Hyphen `‑` Hygiene (`smart-router.mjs`)**:
   - **Smart Router v4.5 (`smart-router.mjs`)**: Promotes Groq `qwen/qwen3.8-27b` ahead of 503-prone Gemma 4 pools in `FAST_MODEL_ORDER`, tunes `gemma-4-31b-it`, `gemma-4-26b-a4b-it`, and `gemini-3.1-flash-lite-preview` timeouts to `14s`, applies consecutive-failure exponential backoff (`1m -> 3m -> 5m`) on HTTP `503` and `AbortError` timeouts (`status === 0`), strips self-loop `<relationship>` edges at the router boundary, blocks Antigravity `brain/<uuid>/scratch` paths (preserving `~/.gemini/antigravity/scratch/`), emits compact single-line error logs, caps Groq payloads at `8,500` chars (`413` prevention), supports `<temporal_graph>` + `<relationships/>`, and honors dual-path `maintenance.lock`.
   - **Unicode hyphen `‑` normalization**: `normalizeSoftHyphens` / `normalizeUnicodeGraphKey` fold `\u2010-\u2015\u2212\u00ad` and zero-width characters to ASCII `-`.
5. **Maintenance Lock, Cold Graveyard Gzip Rotation & 0-Token Log Cursor**:
   - `--lock` / `--unlock` freezes background LLM extraction in both Smart Router and `@agentmemory/agentmemory` (`0ms`, `0` tokens).
   - Immunity Whitelist protects critical nodes; evicted/merged/compacted items are backed up to `~/.agentmemory/graveyard.jsonl` (rotated to `.jsonl.gz` via `--graveyard-compact`) for lossless `--restore [--from-archive]`.
   - `--logs` / `--heal` tracks `{ ino, offset, mtimeMs }` in `~/.agentmemory/.log-heal-cursor.json`, includes `agentmemory-watcher.error.log`, filters `engine.log` OTel spam, and detects `payload_too_large`, `404`, `413`, `router_upstream_503`, `router_timeout_storm`, and `router_extractive_fallback_storm`.

## See also

- [REFERENCE.md](REFERENCE.md) for the `4096` read-budget simulator & compactor math, 5-layer KV engine (`MAX_POSTINGS=192`, compacted 64-shard schema 5 + schema 2/3/4), semantic safety guardrails & bi-temporal schema, Task-Aware Smart Router v4.5 tiers, and v4.7.1 ("Break of Dawn") changelog.
- [scripts/graph-linker.mjs](scripts/graph-linker.mjs) for the CLI entrypoint and verification gate (`--verify-json`).
- [scripts/edge-compactor.mjs](scripts/edge-compactor.mjs) for read-budget simulation and redundant edge compaction.
- [scripts/semantic-planner.mjs](scripts/semantic-planner.mjs) for synonym candidate scoring, alias merging, link batching, and bi-temporal application.
