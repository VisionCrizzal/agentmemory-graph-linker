# AgentMemory Knowledge Graph Linker Reference (v4.5.3)

## 1. The `maxReads: 4096` KV Budget Architecture

In `@agentmemory/agentmemory` (`dist/index.mjs`, `queryGraphIndex`), every call to `POST /agentmemory/graph/query` with `{"limit": 500}` creates a bounded `GraphIndexReader`:

```js
const reader = await createGraphIndexReader(state, {
  maxReads: 4096, // Upgraded from 2048 to allow 1000+ edges
  maxBytes: 8 * 1024 * 1024
});
```

### Read Budget Breakdown

| Operation | KV Reads Consumed | Remaining Reads |
| :--- | :--- | :--- |
| Read index status & generation | `2` | `4094` |
| Read 500 node IDs from `"nodes"` LIFO posting list | `501` | `3593` |
| Fetch 500 node records via `reader.getNode(id)` | `500` | `3093` |
| Scan `"adjacency"` lists for `pageNodes[0..k]` | `1 + 2 * degree` per node | Bounded by `3093` |
| Final consistency check in `reader.finish()` | `2` | Complete if total `<= 4096` |

### Why `truncated: true` Still Happens
Even with `maxReads: 4096`, `GraphIndexReader` scans the **global** adjacency list (`1 + 2 * globalDeg` KV reads) for each node in the top-500 page. When high-visibility hubs inside `pageNodes` accumulate dozens of legacy heuristic `related_to` (`weight <= 0.45`) edges to older nodes outside the current 500-node slice, total reads exceed `4096`, triggering `truncated: true` and dropping tail adjacencies.

---

## 2. Read-Budget Simulator & Redundant Edge Compaction (`edge-compactor.mjs`)

`skill/agentmemory-graph-linker/scripts/edge-compactor.mjs` models the exact read budget and safely compacts redundant low-weight edges without side effects on import.

### Read-Cost Model (`estimateSubgraphReadCost`)
```text
estimatedReads = 2 + pageNodes.length + 1 + pageNodes.length + sum(1 + 2 * globalDeg)
```
`estimateSubgraphReadCost(pageNodes, allEdges, options)` returns:
- `{ estimatedReads, maxReads: 4096, wouldTruncate, headroomReads, pageNodeCount, totalGlobalDegree, adjacencyReads, hotHubs }`
- `hotHubs`: top read-heavy nodes in `pageNodes` with `{ id, name, type, globalDeg, estimatedReads, relatedToCount, lowWeightHeuristicCount, strongEdgeCount }`.

### Live Simulation (`runBudgetSimulation` / `--simulate-budget`)
- Queries `POST /agentmemory/graph/query` (`{ limit: queryLimit }`, default `500`), falling back to `mem:graph:nodes` LIFO sorting if the HTTP endpoint is unavailable.
- Compares live `truncated` status against `estimateSubgraphReadCost` and enumerates safe-to-compact candidate edges sorted by read savings, returning `estimatedReadsBefore` vs `estimatedReadsAfterCompaction` and `reason` per edge.

### Safe Edge Compaction (`compactRedundantEdges` / `--compact-edges`)
- **Dry-run by default**: `--compact-edges` runs with `dryRun: true` and mutates neither KV nor disk unless `--apply` is passed.
- **Target filter**: Only selects active edges where `type === "related_to"`, `Number(edge.weight ?? 0.4) <= 0.45` (`MAX_HEURISTIC_WEIGHT`), `!edge.stale && edge.isLatest !== false`, and at least one endpoint is in `pageNodes`.
- **Safety invariants**:
  1. **Degree floor (`MIN_SAFE_DEGREE = 2`)**: Removing an edge must NEVER drop either endpoint below `degree >= 2` (zero risk of creating unlinked degree-0 nodes).
  2. **Semantic strength or hub redundancy**: At least one endpoint must already have a stronger semantic edge (`fixes`, `depends_on`, `imports`, `modifies`, `uses` in `STRONG_SEMANTIC_EDGE_TYPES`, or `weight >= 0.8`) OR have `degree >= 6`.
  3. **Budget target & cap**: Stops as soon as `estimatedReads <= targetMaxReads` (default `3800`) or `limit` (default `250`) is reached.
- **5-Layer Execution (`--apply`)**:
  1. Appends each compacted edge (`reason: "edge_compacted_budget"`, `kind: "edge"`, `edge`, `sourceNode`, `targetNode`, `readSavings`, `compactionReason`) to `~/.agentmemory/graveyard.jsonl`.
  2. Calls `engine.applyRetrievalRecord(control, "edge", edge.id, null)` sequentially to unlink retrieval postings.
  3. Deletes records from `mem:graph:edges`, `mem:graph:edge-key`, and `mem:graph:edge-history`.
  4. Recomputes affected `mem:graph:node-degree` counts, updates `mem:graph:retrieval-control` (`"current"`), and triggers `mem::graph-snapshot-rebuild`.

---

## 3. Full 5-Layer KV Engine (`projectRecord` & `applyRetrievalRecord`)

In AgentMemory, every node and edge lives across **5 synchronized KV layers** inside the Rust `iii-engine` (scoped by active `generation` in `mem:graph:control`):

1. **Retrieval Index Data (`mem:graph:retrieval-data` in schema 2 / `mem:graph:retrieval-data:shard:00`..`3f` in schema 3/4/5)**:
   - Under **schema 2 & 3**: stores projections under `${buildId}:record:${kind}:${sha256_hex(id)}` and doubly-linked LIFO posting lists (`${buildId}:root:${posting}`, `${buildId}:entry:${posting}:${memberId}`). Under **schema 3** (`control.schema === 3`), `retrievalDataScope(control, key)` routes keys across `RETRIEVAL_DATA_SHARD_COUNT = 64` scopes via `parseInt(last2Hex, 16) % 64`.
   - Under **schema 4 & 5 (`@agentmemory/agentmemory@0.9.35`)**: uses 22-char `base64url` digests and `SHORT_DIGEST_ALPHABET` modulo-64 sharding across `mem:graph:retrieval-data:shard:00..3f`, stores up to `INLINE_POSTING_IDS = 32` (`<= 4096` bytes) directly inside `root.ids` before overflowing into linked `entry` items, and deletes roots whenever `count === 0`. Under **schema 5**, `keyPrefix` shrinks keys to `${hash5(buildId).slice(0, 10)}:r{n|e|h}:${idHash}`, `:o:${posting}`, `:e:${posting}:${memberId}`, and `storedRecord` omits `.postings` (derived on demand by `storedPostings` / `postingsOf`).
   - Under **schema 2** (or mock controls omitting `schema`), `retrievalDataScope` falls back cleanly to `"mem:graph:retrieval-data"`.
   - Enforces **`MAX_POSTINGS = 192`** postings per record.
2. **Retrieval Index Control (`mem:graph:retrieval-control`, key `"current"`)**:
   - Tracks `nodes`, `edges` (counting active edges where `isLatest !== false`), `nodesByType` (validated against the 13 canonical `CONTROL_NODE_TYPES` plus `otherTypes`), `edgesByType`, `incompleteRecords`, and `revision`.
3. **Canonical Scopes (`mem:graph:nodes`, `mem:graph:edges`, `mem:graph:node-degree`, `mem:graph:membership`, `mem:graph:edge-history`)**.
4. **Lookup Indexes & Snapshot (`mem:graph:name-index`, `mem:graph:edge-key`, `mem:graph:snapshot`)**.
5. **Facets (`mem:facets`, #1642)**.

`createGraphKvEngine()` implements full parity with AgentMemory's internal `project()` and `planRecord()` functions:
- Passing `input = null` unlinks all postings and deletes the record.
- Passing `input = updatedNodeOrEdge` diffs `oldPostings` vs `newPostings`, unlinking removed tokens/adjacencies and linking new tokens/adjacencies at `root.head` without breaking inventory counts.

---

## 4. Semantic Deduplication, Bounded Alias Merging & Bi-Temporal Graph (`semantic-planner.mjs`)

`skill/agentmemory-graph-linker/scripts/semantic-planner.mjs` supplies the Neuro-Symbolic bridge for **Gemini 4 Hydrogen**:

### Structural Synonym Scoring & Safety Guardrails (`--suggest-merges`, `--merge-plan`)
- `scoreSynonymPair(nodeA, nodeB, neighborsById)` computes structural + lexical similarity using NFKC + Unicode dash normalization, normalized token Jaccard, containment/abbreviation match, shared neighbor Jaccard, and shared `sourceObservationIds` Jaccard (`extractFileBasename` + `hasDisjointFileBasenames` compare normalized basenames and `extractNumericTokens` captures attached versions like `v0.9.36` vs `v0.9.37` / `Python2` vs `Python3`).
- `findSemanticDuplicateCandidates(deps, { limit: 50, minScore: 0.45, includeCrossType: true, includeNoisy: false })` skips exact duplicates, pre-filters disjoint file basenames & numeric version mismatches by default (`filteredNoisy`, opt out via `--include-noisy`), excludes `function`/`file`/`library` from `plural_singular_safe`, and surfaces top clusters/pairs for review.
- `evaluateMergeSafetyGuard(keepNode, mergeNode, { force })` rejects `disjoint_file_basenames_blocked`, `conflicting_path_roots_blocked` (home-vs-system paths like `/Users/<user>/Library/Fonts` vs `/Library/Fonts`, distinct system roots, or divergent home paths), and `numeric_version_mismatch_blocked` inside `applySemanticMergePlan` unless `--force` / `{ force: true }` is explicitly supplied.

### Bounded 5-Layer Alias Merging (`--merge-plan`)
`applySemanticMergePlan(deps, planItems, options)` executes `[{ keep, merge, canonicalName?, force?, dryRun? }]`:
- Resolves IDs, exact/normalized/case-insensitive names, and chained prior-step merges.
- **Posting-budget bounds**:
  - `node.aliases` is merged and capped at **`MAX_NODE_ALIASES = 10`**.
  - `node.sourceObservationIds` is merged and capped at **`MAX_NODE_SOURCE_OBS = 24`** so `projectRecord()` always stays strictly below **`MAX_POSTINGS = 192`** when indexing name tokens, character trigrams, and observation postings.
- Archives each merged node (`reason: "semantic_merged"`, `mergedIntoId`, `mergedIntoName`, `node`, `incidentEdges`, `facets`) to `graveyard.jsonl`, deletes its `mem:facets`, repoints non-duplicate edges without self-loops or active-key collisions, updates all 5 KV layers, and rebuilds the snapshot.

### Contextual Link Batching & Bi-Temporal Edges (`--suggest-links` & `--apply-temporal`)
- `buildSemanticLinkBatch(deps, { limit: 40, maxObsPerNode: 3, maxExcerptChars: 240, hubLimit: 18 })` collects view `unlinked` and low-degree (`<= 1`) `related_to`-only nodes, pairs them with `mem:obs:*` observation excerpts (via `sourceObservationIds`) and top candidate domain hubs, and lists the 21 canonical `SEMANTIC_RELATIONS` (`uses`, `imports`, `modifies`, `causes`, `fixes`, `depends_on`, `related_to`, `implements`, `configures`, `replaces`, `caused_by`, `optimizes`, `optimizes_for`, `works_at`, `prefers`, `blocked_by`, `rejected`, `avoids`, `located_in`, `succeeded_by`, `supersedes`).
- `applyTemporalLinks(deps, triples, { dryRun, allowCreateNodes })` validates triples (`{ source, target, type, weight?, tvalid?, tvalidEnd?, supersedes?, replaces?, reasoning?, sentiment?, confidence?, sourceObservationIds? }`), rejecting missing source/target endpoints by default (`existingOnly: true` -> `unknown_source_endpoint:*` / `unknown_target_endpoint:*`) unless `--allow-new-nodes` (`allowCreateNodes: true`) is passed:
  1. Creates/updates links through `applyDirectXmlLinks(secret, [], rels, { preserveRelationType: true })` so non-collapsed relation types are preserved.
  2. Persists bi-temporal metadata (`tvalid`, `tvalidEnd`, `version`, `isLatest: true`) directly across `mem:graph:edges`, `mem:graph:edge-key`, and `applyRetrievalRecord(..., "edge", ...)`.
  3. When `supersedes` / `replaces` matches an older edge (by edge ID or node/type target), marks the superseded edge `isLatest: false` with `tvalidEnd` and `supersededBy` across `mem:graph:edges`, `mem:graph:edge-history`, `mem:graph:edge-key` (removing stale lookup key), and `applyRetrievalRecord(..., "edge" | "history")`, while incrementing `version` on the active edge.

---

## 5. Sentry-Style Error Deduplication, Unicode Normalization & `parseAttrs` Self-Patch (`--dedup` & `--rename`)

### Why Phantom `&amp;quot;` & Unicode Hyphen `‑` Nodes Happened
1. In `@agentmemory/agentmemory` v0.9.32, `parseAttrs(raw)` extracted XML attributes without decoding XML entities (`&quot;`, `&lt;`, `&gt;`, `&apos;`, `&amp;`), creating recursive `&amp;quot;` node clones.
2. LLM outputs sometimes emit non-breaking hyphens `‑` (`\u2011`), figure dashes, or zero-width characters (`\u200b-\u200d\ufeff`), splitting identical entities into separate graph nodes.

### Fixes
1. `applySystemAndRamPatches()` patches `parseAttrs(raw)` in `dist/*.mjs` to iteratively decode XML entities, and `smart-router.mjs` sanitizes nested XML entities at the router boundary.
2. `normalizeSoftHyphens` and `normalizeUnicodeGraphKey` normalize NFKC + `[\u2010-\u2015\u2212\u00ad]` to ASCII `-` and strip zero-width characters.
3. `node graph-linker.mjs --dedup` groups XML-escaped clones, Unicode-dash variants (preferring ASCII `-` winners and queuing `singleNodeRenames` for isolated `\u2011` nodes), case-insensitive duplicates (`Flutter` vs `flutter`), and Sentry-style error fingerprints into a single Canonical Node, re-pointing edges across all 5 KV layers, incrementing `properties.occurrences`, and archiving merged duplicates into `~/.agentmemory/graveyard.jsonl`.
4. `node graph-linker.mjs --rename "<old>" "<new>" [--type <type>]` renames any node in-place across all 5 KV layers (or atomically merges if the target name exists).

---

## 6. Zero-Token Audit, Cold Graveyard, Immunity Whitelist & Verification Gate (`--audit`, `--prune`, `--restore`, `--verify-json`)

### Zero-Token Provenance Verification (`--audit`)
`performGraphAudit()` loads `mem:obs:*`, `mem:memories`, and `mem:summaries` in `<400ms` over WebSocket and flags:
1. **Off-Domain Hallucinations** (`HALLUCINATION_REGEX`) and unmapped CJK characters (`CJK_REGEX` outside `CJK_CANONICAL_MAP`).
2. **Zero Corpus Overlap**: Low-degree non-immune nodes with zero token overlap across recorded observations/memories/summaries and zero match in `TECH_LEXICON`.
3. **Duplicate Groups, XML Corruption, Unicode-Dash Renames & Transient Scratch**.

### Immunity Whitelist & Cold Graveyard (`~/.agentmemory/graveyard.jsonl`)
- **Immune Nodes**: `decision`, `preference`, `pattern`, `person`, `project`, `milestone`, `song`, any `error` node with a `fixes` edge, thematic domain anchors, and any hub with `degree >= 4` are immune from `--prune`.
- **Cold Graveyard & Gzip Rotation**: Before `--prune`, `--dedup`, `--delete`, `--merge-plan`, or `--compact-edges --apply` removes any node or edge from KV, it writes `{ archivedAt, kind, reason, ... }` to `~/.agentmemory/graveyard.jsonl`. Running `--graveyard-compact [--days 14]` compresses older entries into monthly `~/.agentmemory/graveyard-archive-YYYY-MM.jsonl.gz` archives while keeping recent rows hot.
- **Lossless Recovery (`--restore`)**: `node graph-linker.mjs --restore "<name_or_id|--last|--list>" [--from-archive]` restores archived nodes (`kind: "node"`) and compacted edges (`kind: "edge"`), incident edges, and facets back into all 5 KV layers without silently dropping unrecognized entries.

### Verification Gate (`--verify-json [--strict]`)
`runVerifyJson` & `evaluateVerifyInvariants` run a non-destructive read-only sweep combining `POST /agentmemory/graph/query` (`limit: 500`), `GET /agentmemory/graph/index`, `GET /agentmemory/graph/stats`, `performGraphAudit`, `estimateSubgraphReadCost`, and `maintenance.lock` status:
- Counts non-self-loop global degrees separately from `selfLoopCount` and splits `unlinkedCount` into `trulyIsolatedViewCount` (`nonSelfDeg === 0`) and `viewOnlyUnlinkedCount` (`nonSelfDeg >= 1`).
- Returns `{ status: "verified" | "failed", version: "4.5.3", strict, invariants: { unlinkedCount, trulyIsolatedViewCount, viewOnlyUnlinkedCount, globalDeg0Count, selfLoopCount, incompleteRecords, auditReducible, truncated, pageTruncated, budgetExhausted, estimatedReads, maxReads, headroomReads, maintenanceLockActive, coverage, indexState, indexReady, indexSchema, singleScopeBytes, viewNodes, viewEdges, totalStoreNodes, totalStoreEdges, ... }, checks: { viewLinked, noTrulyIsolatedInView, globalConnected, noSelfLoops, indexComplete, auditClean, untruncated, budgetWithinLimit, strictBudgetOk, indexReady, maintenanceUnlocked } }`.
- Exits `0` iff `trulyIsolatedViewCount === 0 && globalDeg0Count === 0 && selfLoopCount === 0 && incompleteRecords === 0 && auditReducible === 0 && (!strict || !budgetExhausted)` (keeps legacy `viewLinked` fallback when `trulyIsolatedViewCount` is omitted); otherwise exits `1`.
- Note on `@agentmemory/agentmemory` pagination vs. read budget: `POST /agentmemory/graph/query { limit: 500 }` sets `truncated: true` whenever `totalStoreNodes > 500` (non-null cursor) OR `reader.exhausted` exceeds `maxReads: 4096`. v4.3 computes `budgetExhausted` directly via `estimateSubgraphReadCost(viewNodes, allEdges)` (`estimatedReads > 4096`), keeping `pageTruncated` informational so healthy stores with `> 500` nodes pass `--verify-json --strict` whenever `estimatedReads <= 4096`.

---

## 7. Real `iii-engine` RAM, `0.9.33`–`0.9.37` Compatibility & Extraction Optimization (`--optimize-ram`, `--reclaim-dead`, `--heal`)

Why AgentMemory grows in RAM/disk and drops frames on `@agentmemory/agentmemory@0.9.33`–`0.9.37` (`iii 0.25.1`):
- `state_store.db` is loaded completely into `state-0.22.22` worker RAM (~4x JSON-to-Rust expansion). Deleting nodes/edges historically overwrote `record:*` with tombstones and retained empty posting roots.
- `worker-compose.yaml` sets `AGENTMEMORY_DATA_DIR=~/Library/Application Support/agentmemory`, while `graph-linker` / `smart-router` write `~/.agentmemory/maintenance.lock`.
- `state::list_keys` on unsharded schema 2 `mem:graph:retrieval-data` exceeds the 64 MiB (`67108864` byte) `iii` WebSocket limit (`0.9.34` schema 3 shards retrieval data across 64 scopes; `0.9.35` schema 5 further compacts digests, inline postings, and derived record postings).

`node graph-linker.mjs --optimize-ram` / `--heal` / `--reclaim-dead`:
1. Tunes `~/.agentmemory/.env` with **`MAX_OBS_PER_SESSION=0`** (unlimited observations per session, preventing dead-letter drops) and `AGENTMEMORY_CAPTURE_OUTPUT_MAX=3500`.
2. Patches `dist/*.mjs` across all 10 `0.9.33`–`0.9.37` anchors via `applyDistContentPatches`:
   - `maxReads: 4096` (`8MB`), `parseAttrs` XML decoding, AND `parseTemporalGraphXml` XML attribute/property decoding.
   - **`MAX_HEURISTIC_EDGES_PER_OBS = 4`** (reduced from `12`) and **`mem::graph-extract` `obsIds.slice(-32)`** audit target cap.
   - **Dual-path `maintenance.lock` guards** checking both `AGENTMEMORY_DATA_DIR/maintenance.lock` and `~/.agentmemory/maintenance.lock` in `mem::graph-extract` and `event::session::stopped` (`graph_wm:<sessionId>`).
   - **`extractGraphHeuristics` & `mem::graph-extract` noise/orphan guard**: Normalizes NFKC + Unicode hyphens, drops scratch paths & unmapped CJK, and filters degree-0 orphan nodes unless `isDirectXml || allowIsolated === true`.
3. `createApplyRetrievalRecord` uses `kvDelete` on deleted records (`input === null`) and prunes empty roots (`compact` schema 4/5 deletes any root at `count === 0`, while schema <= 3 preserves empty inventory roots), routing via `retrievalDataScope(control, key)` across schema 2 or 64-shard schema 3/4/5. `--reclaim-dead` uses `resolveRetrievalDataBinPaths` to discover schema 2 `.bin` or schema 3/4/5 `mem%3Agraph%3Aretrieval-data%3Ashard%3A00..3f.bin` snapshots (including `:generation:<uuid>` suffixes), verifies every candidate live via `kvGet(scopeFor(key), key)` (`{ row: null }` tombstones with or without `.postings`), and sweeps orphaned `node-degree`/`name-index`/`edge-key` keys without calling `kvList` on retrieval data. `listScopeWithFallback` chunks `state::get` by key whenever `payload_too_large` occurs.

---

## 8. Task-Aware Smart AI Router Architecture (`smart-router.mjs` v4.4)

`router/smart-router.mjs` runs at `:3118` (loaded from `~/.agentmemory/.env`) with **12-Tier Task-Aware Model Tiering** via `selectTargetsForFormat(expectedFormat, targets)`:

| Task Format | Tier Order | Primary Goal |
| :--- | :--- | :--- |
| **`observation` / `any`** (`FAST_MODEL_ORDER`) | `gemini-3.1-flash-lite-preview` -> `gemini-flash-lite-latest` -> `openai/gpt-oss-20b` -> `gemma-4-26b-a4b-it` -> `gemma-4-31b-it` -> `qwen/qwen3.8-27b` -> `gemini-flash-latest` -> `gemini-3.8-flash` -> `gemini-3-flash-preview` -> `gemini-4-hydrogen` -> `openai/gpt-oss-120b` -> Local Extractive Fallback | Low latency, high quota for frequent per-tool `<observation>` calls (protects 20-RPD tiers) |
| **`summary` / `entities` / `graph` / `temporal_graph`** (`ACCURACY_MODEL_ORDER`) | `gemini-4-hydrogen` -> `gemini-3-flash-preview` -> `gemini-3.8-flash` -> `gemini-flash-latest` -> `openai/gpt-oss-120b` -> `gemma-4-31b-it` -> `gemma-4-26b-a4b-it` -> `gemini-3.1-flash-lite-preview` -> `gemini-flash-lite-latest` -> `openai/gpt-oss-20b` -> `qwen/qwen3.8-27b` -> Local Extractive Fallback | Higher reasoning accuracy for `<summary>` & graph/temporal extraction |

Additional v4.4 router hardening:
- **Per-target prompt caps & timeouts**: Groq tiers (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`) enforce `maxChars: 8500` via per-target `sanitizeForTarget(parsed, target.maxChars || 12000)` to prevent `413` payload rejections while keeping `12000` on Gemini tiers; tuned timeouts (`gemini-4-hydrogen`: `24000`, `gemini-3.1-flash-lite-preview`: `18000`, `gemini-flash-lite-latest`: `16000`).
- **Status-aware cooldowns (`computeCooldownMs`)**: `413 -> 0ms` (fail over immediately without poisoning other tiers), `404 -> 30m`, `400` (`tool_use_failed` `15s`, else `10m`), `429 PerDay -> 10m`, `499 -> 15s`, default `45s`.
- **`<temporal_graph>` & self-closing `<relationships/>` support**: `detectExpectedFormat` classifies `<temporal_graph>` / `Temporal Knowledge Extraction`; `inspectAndCleanResponse`, `buildLocalExtractiveFallback`, and maintenance lock freeze handle `<temporal_graph>...</temporal_graph>` and `<relationships/>`.
- **Dual-path maintenance lock & `GET /` status JSON**: Checks both `MAINTENANCE_LOCK_PATH` and `~/.agentmemory/maintenance.lock`; reports `version: "4.4"`, `features`, `chains: { fast, accuracy }`, and `chain`.

---

## 9. Changelog

### v4.5.3 (2026-12-19) — Zero-Fabrication `runBeautify`, Self-Loop Cleanup & `viewOnlyUnlinked` Verification Separation
- **Zero-Fabrication `runBeautify` & `pickAnchorForIsolatedNode` (`graph-linker.mjs`)**: Stopped `runBeautify` from force-linking `viewOnlyUnlinked` (`globalDeg >= 1`) nodes via round-robin `uses` `w=0.9` edges by default (`forceViewLinks = false`, opt-in via `--force-view-links`). Links ONLY genuinely isolated nodes (`globalDeg === 0`) via 3-priority `pickAnchorForIsolatedNode`: shared observation (`related_to`, `w=0.4`) -> same-domain token overlap (`related_to`, `w=0.35`) -> domain anchor fallback (`related_to`, `w=0.35`), avoiding redundant `rebuildSnapshot` calls when zero edits occur.
- **Built-In Self-Loop Cleaner (`--clean-self-loops` / `removeSelfLoopEdges`)**: Audits `mem:graph:edges` for `sourceNodeId === targetNodeId`, archives to Cold Graveyard (`reason: "self_loop_removed"`), deletes across all 5 KV layers, recomputes `node-degree`, and rebuilds the snapshot (wired automatically into `--maintain` right after `--dedup`).
- **`--verify-json [--strict]` & `--maintain` Overhaul**: Separated `trulyIsolatedViewCount` from `viewOnlyUnlinkedCount` and added `selfLoopCount` / `checks.noSelfLoops` / `checks.noTrulyIsolatedInView` in `evaluateVerifyInvariants` & `runVerifyJson`; updated `runMaintainCycle` to skip `beautifyPass1` when `globalDeg0Count === 0` (unless `--force-view-links`) and omit `beautifySweep` unless `--force-view-links`; bumped `VERSION` / `PLANNER_VERSION` to `"4.5.3"` (`48/48` unit tests passing).

### v4.5.2 (2026-12-19) — Helium-Proof Closed-Loop `--maintain` & Symbolic Safety Guardrails (`0.9.35`–`0.9.37`)
- **Closed-Loop `--maintain` Pipeline (`runMaintainCycle` in `graph-linker.mjs`)**: Added a single-command maintenance workflow (supports `--dry-run`, `--target-reads N` defaulting to `3750`, `--compact-graveyard`, `--graveyard-days N`, `--no-auto-safe`, `--no-strict`, `--full`) that runs `applySystemAndRamPatches` -> temporary lock -> `dedup` -> `autoSafe` merges -> `runBeautify` (`skipLock: true`) -> conditional `compactRedundantEdges` + automatic post-compaction boundary `beautifySweep` -> `reclaimDeadRetrievalAndOrphanKeys` -> optional `compactGraveyardFile` -> guaranteed `finally` lock release -> `runVerifyJson --strict`. Keeps compaction JSON compact by default (omitting `compactedEdges` and `hotHubsAfter` unless `--full` is passed).
- **Hard Semantic Safety Guardrails (`semantic-planner.mjs`)**:
  - Exported `evaluateMergeSafetyGuard` and enforced it inside `applySemanticMergePlan` (`disjoint_file_basenames_blocked`, `conflicting_path_roots_blocked`, `numeric_version_mismatch_blocked` unless `--force`), backed by `extractFileBasename` + `hasDisjointFileBasenames`, `classifyPathRoot` + `hasConflictingPathRoots`, and attached version regex `extractNumericTokens`.
  - Pre-filtered disjoint file basenames, conflicting path roots, and numeric mismatches in `findSemanticDuplicateCandidates` by default (`includeNoisy: false`, override with `--include-noisy`) and in `classifyAutoSafeMerge`, plus excluded `function`, `file`, and `library` nodes from `plural_singular_safe` (protecting e.g. `plistlib.load` vs `plistlib.loads`).
  - Made `applyTemporalLinks` default to `existingOnly: true` (rejecting unknown endpoints unless `--allow-new-nodes` / `{ allowCreateNodes: true }` is passed).
- **2-Rail Helium-Proof Workflow (`SKILL.md`) & Verified Compatibility**: Streamlined `SKILL.md` for Gemini Helium alongside Hydrogen, confirmed `@agentmemory/agentmemory@0.9.35`–`0.9.37` compatibility, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5.2"` (46/46 unit tests passing).

### v4.5 (2026-12-07) — `@agentmemory/agentmemory@0.9.35` Compact 64-Shard Schema 5 & Schema 2/3/4 Compatibility
- **Compact `schema: 5` & `schema: 4` Retrieval Index Engine**: Implemented `22`-char `base64url` hashing, `SHORT_DIGEST_ALPHABET` modulo-64 sharding in `retrievalDataScope(control, key)`, `10`-char `keyPrefix` (`:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`), inline posting arrays (`INLINE_POSTING_IDS = 32`, `INLINE_POSTING_BYTES = 4096`) with doubly-linked list overflow, empty root cleanup at `count === 0`, and derived postings (`postingsOf`, `storedRecord`, `storedPostings`) that omit redundant `.postings` arrays from `schema: 5` records — while keeping 100% backward compatibility with `schema: 2` and `schema: 3`.
- **Schema 5 `.bin` Reclamation & Installer Flag**: Extended `resolveRetrievalDataBinPaths` (`schema >= 3`) and `reclaimDeadRetrievalAndOrphanKeys` to match compacted `:rn:`/`:re:`/`:rh:`/`:o:` prefixes and posting-less tombstones, added `--no-restart` offline patch mode to `install.sh`, and bumped `VERSION` / `PLANNER_VERSION` to `"4.5"`.

### v4.4 (2026-11-29) — `@agentmemory/agentmemory@0.9.34` 64-Shard Schema 3, Schema 2 Compatibility & Smart Router v4.4
- **64-Shard Graph Retrieval Index Routing (#1840)**: Added `RETRIEVAL_DATA_SHARD_COUNT = 64`, `isGraphScope`, `retrievalDataShardScope`, and `retrievalDataScope(control, key)` matching `@agentmemory/agentmemory@0.9.34` 1-to-1; routes `createApplyRetrievalRecord` and `createGraphKvEngine` (`resolveScope` generation suffixing) across `mem:graph:retrieval-data:shard:00..3f` under `schema: 3` while preserving full `schema: 2` (`mem:graph:retrieval-data`) backward compatibility.
- **Multi-Shard `.bin` Reclamation (`--reclaim-dead`)**: Added `resolveRetrievalDataBinPaths(control, options)` to scan all existing shard `.bin` files (`mem%3Agraph%3Aretrieval-data%3Ashard%3A00..3f.bin`, with optional `:generation:<uuid>` suffix) or legacy `.bin`, live-verifying and deleting every tombstone/empty root against its exact shard (`indexSchema`, `shardFilesScanned`).
- **Index Telemetry in `--verify-json` & `--status`**: Exposed `indexSchema` and `singleScopeBytes` in `--verify-json` `invariants`, and `indexState` and `singleScopeBytes` in `--status`; bumped `VERSION` and `PLANNER_VERSION` to `"4.4"`.
- **Smart AI Router v4.4 (12-Tier)**: Removed the low-performance Z Fold 3 local LLM targets (`127.0.0.1:8080`, `192.168.1.231:8080`, `qwen2.5-3b-instruct`) and their `:8080` cooldown rule from `router/smart-router.mjs`, keeping the 11 cloud/Gemma LLM tiers plus Local Extractive Fallback.

### v4.3 (2026-11-24) — `@agentmemory/agentmemory@0.9.33` Compatibility, Zero-Tombstone Reclamation & Router v4.3
- **Full `0.9.33` Dist Patch Suite (`applyDistContentPatches`)**: Added `parseTemporalGraphXml` XML decoding, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, `mem::graph-extract` `obsIds.slice(-32)` audit cap, and dual-path `maintenance.lock` upgrades (checking both `AGENTMEMORY_DATA_DIR` and `~/.agentmemory`) in `mem::graph-extract` and `event::session::stopped`.
- **Zero-Tombstone KV Lifecycle & Dead Key Reclamation (`--reclaim-dead`)**: Replaced `{ row: null, postings: [] }` tombstones and empty non-inventory roots in `createApplyRetrievalRecord` with `kvDelete`, added `listScopeWithFallback` chunked `64 MiB` fallback, fixed composite `["adjacency", id]` / `["mem:graph:name-index", ...]` membership deletion across `semantic-planner.mjs` & `graph-linker.mjs`, and added `--reclaim-dead` (live `kvGet` verification of graveyard + `.bin` candidates).
- **Global Edge Compaction, Cold Graveyard Gzip Rotation & Strict Budget Separation**: Added `--global` support to `--simulate-budget` and `--compact-edges` (`estimatedKvRecordsFreed`), added `--graveyard-compact [--days N]` (monthly `.jsonl.gz`) + edge & `--from-archive` support in `--restore`, stripped OTel noise + added `404`/`413`/`payload_too_large` detection in `inspectAndHealLogs`, and separated informational `pageTruncated` from `budgetExhausted` in `--verify-json --strict`.
- **Smart AI Router v4.3**: Added per-target `8,500`-char Groq prompt cap, status-aware `computeCooldownMs`, tuned target timeouts, `<temporal_graph>` + `<relationships/>` handling, and dual-path `maintenance.lock` detection.

### v4.1 (2026-11-16) — Token-Efficient Consolidation & One-Shot Compaction Cycle
- **Compact Candidate Serialization & Clean JSON Stdout (`--quiet` / `--json` / `--minify`)**:
  - `findSemanticDuplicateCandidates` and `buildSemanticLinkBatch` default to `compact: true` (`--full` opts back into verbose fields): strips redundant 24-ID `sourceObservationIds` dumps from candidate summaries and replaces per-item duplicated `candidateHubs` objects with a single root `hubCatalog` + per-item `candidateHubIds`.
  - Disables noisy `[OTel]` SDK emission by default (`otel: { enabled: false }`) and filters `[iii]`/`[OTel]` stdout debug chatter across JSON modes (`installSdkLogGuard`), enabling direct `JSON.parse` / `jq` consumption.
- **Connected-Component Synonym Clustering & `--auto-safe` Classification (`semantic-planner.mjs`)**:
  - Groups duplicate pairs into multi-node `clusters` with a single `canonicalWinner`, `mergeNodes`, and ready-to-run `planItems` to avoid multi-round pairwise merge drift.
  - Adds `classifyAutoSafeMerge` (`compact_match_safe`, `plural_singular_safe`, `corroborated_high_sim` with numeric/version token mismatch and disjoint-basename guards) exposed via `--suggest-merges --auto-safe`, `--merge-plan --auto-safe`, `--dedup --auto-safe`, and `--apply-and-compact --auto-safe`.
- **Global Connectivity Distinction & `hubLeafGroups` (`--suggest-links --pair-mode`)**:
  - Separates `trulyIsolatedCount` (`globalDegree === 0`) from `viewOnlyUnlinkedCount` (`alreadyConnectedGlobally: true`), attaches `budget` telemetry, and discovers compactable `deg=2` leaf clusters attached to `w <= 0.45` hot-hub edges (`expectedNetReadDeltaPerPair: -4` when `hubDeg >= 4` & in-page, or `-2`).
- **One-Shot Pipeline (`--apply-and-compact` / `--cycle` / `runApplyAndCompactCycle`)**:
  - Runs optional `--auto-safe` merges, explicit `--merge-plan`, temporal `--links`, `compactRedundantEdges`, **one** deferred `triggerSnapshotRebuild`, and post-budget/verification reporting inside a single worker session (`skipSnapshot: true` on intermediate steps).

### v4.0 (2026-11-13) — Gemini 4 Hydrogen Hybrid Neuro-Symbolic Upgrade
- **Read-Budget Simulator & Safe Edge Compaction (`edge-compactor.mjs`)**: Added `--simulate-budget` and `--compact-edges [--apply]` to keep `POST /agentmemory/graph/query` under `maxReads: 4096` without ever dropping endpoints below `minDegree >= 2`.
- **Semantic Planner & Bi-Temporal Graph (`semantic-planner.mjs`)**: Added `--suggest-merges`, `--merge-plan` (bounded `aliases <= 10`, `sourceObservationIds <= 24` under `MAX_POSTINGS=192`), `--suggest-links` (with `mem:obs:*` excerpts + hubs), and `--apply-temporal` (`tvalid`, `tvalidEnd`, `supersedes`/`replaces`, `isLatest: false`, `supersededBy`, and `preserveRelationType: true`).
- **Mandatory Verification Gate (`--verify-json [--strict]`)**: Added deterministic JSON invariant check + exit codes (`0` verified / `1` failed).
- **Task-Aware Smart AI Router v4.0 (`smart-router.mjs`)**: Added `FAST_MODEL_ORDER` vs `ACCURACY_MODEL_ORDER` (`selectTargetsForFormat`), added `gemini-flash-latest`, fixed `<observation>` `buildLocalExtractiveFallback` hygiene (removed fake `.env` fallback edges), expanded `sanitizeGraphXmlOutput` for body XML tags, and exported pure helpers behind an entrypoint guard.
- **Modular Entrypoint Guards & Automated `node:test` Suite**: Guarded `main()` in `graph-linker.mjs`, exported core helpers, updated `install.sh` v4.0 (`chmod +x` across all `scripts/*.mjs`), and added zero-side-effect `tests/*.test.mjs`.

### v3.2 (2026-11-09) — Session Stability, Heuristic Hygiene & Audio Constellation
- **Unlimited Session Observations (`MAX_OBS_PER_SESSION=0`)**: Replaced the `800` cap with `0` (unlimited) in `--optimize-ram` / `--heal` to prevent dead-letter rejections in long sessions.
- **Music & Audio Constellation Preservation**: Added `song` to `IMMUNE_NODE_TYPES` and linked Hi-Res audio/music entities into `macOS Hardware & Hi-Res Audio`.
- **`event::session::stopped` Watermark & `extractGraphHeuristics` Guards**: Added `graph_wm:<sessionId>` incremental watermarking, heuristic/LLM scratch+CJK+orphan filtering, Unicode hyphen `‑` normalization (`normalizeSoftHyphens` / `normalizeUnicodeGraphKey`), `sanitizeObservationOrSummaryXml`, and swapped dead `gemini-2.5-flash` for `gemini-3.1-flash-lite-preview`.

### v3.1 (2026-11-08)
- **Maintenance Lock Mode (`--lock` & `--unlock`)**, **CJK Foreign Language & Hallucination Gate**, and **Audit CJK Candidate Reporting**.

### v3.0 (2026-11-07)
- **Zero-Token Provenance & Hallucination Audit (`--audit`)**, **Sentry-Style Error Fingerprinting & 5-Layer Atomic Deduplication (`--dedup`)**, **5-Layer Atomic Rename (`--rename`)**, **Cold Graveyard (`~/.agentmemory/graveyard.jsonl`) & `--restore`**, and **Real `iii-engine` RAM Optimization (`--optimize-ram`) & `parseAttrs` XML Self-Patch**.

### v2.2 (2026-11-05)
- **Zero-Token Incremental Log Inspector (`--logs` & `--heal`, #1662 / #1674)**, **Smart AI Router v2.2 Truncated Reply Failover (#1495) & Surrogate-Safe Slicing (#1598)**, and **5-Layer `--delete` with Facet Cleanup (#1642)**.
