---
name: agentmemory-graph-linker
description: Hybrid neuro-symbolic companion skill for AgentMemory (v4.5, Gemini 4 Hydrogen, @agentmemory/agentmemory@0.9.35 compacted 64-shard schema 5 + schema 2/3/4 compatibility). Runs zero-token graph audits (--audit), page/global read-budget simulation (--simulate-budget [--global]), safe redundant edge compaction (--compact-edges [--global]), tombstone/empty-root/orphan reclamation (--reclaim-dead), Cold Graveyard gzip rotation & restore (--graveyard-compact / --restore --from-archive), compact clustered synonym/link batching (--suggest-merges / --suggest-links --pair-mode), zero-risk auto-safe merging (--auto-safe), one-shot apply-and-compact cycles (--apply-and-compact / --cycle), 5-layer atomic alias merges (--merge-plan), bi-temporal relation linking (--apply-temporal), maintenance locking (--lock / --unlock), RAM/log healing (--optimize-ram / --heal / --logs), zero-token linking fallback (--beautify / --auto), clean JSON stdout (--quiet / --json / --minify), and mandatory verification (--verify-json [--strict]).
user-invocable: true
---

# AgentMemory Knowledge Graph Linker, Semantic Planner, Edge Compactor & RAM Optimizer (v4.5)

> **Companion Skill for [AgentMemory (`rohitg00/agentmemory`)](https://github.com/rohitg00/agentmemory)**  
> Requires [`@agentmemory/agentmemory`](https://github.com/rohitg00/agentmemory) daemon (`0.9.35` / `0.9.34` / `0.9.33` / `iii 0.25.1`) and engine running locally. Distributed under the [MIT License](./LICENSE).

Hybrid Neuro-Symbolic skill upgraded for **v4.5 Compact 64-Shard Schema 5 & `@agentmemory/agentmemory@0.9.35` Compatibility** (while remaining backward compatible with schema 4, schema 3, and schema 2): supports 22-char `base64url` digests, 10-char build prefixes (`rn`/`re`/`rh`/`o`/`e`), inline posting arrays (`<= 32` IDs / `<= 4096` bytes on roots with linked-list overflow), derived record postings (omitting stored `.postings` on `schema: 5` records), and modulo-64 `SHORT_DIGEST_ALPHABET` sharding across `mem:graph:retrieval-data:shard:00..3f` — alongside `--reclaim-dead`, gzipped Cold Graveyard archival & edge/archive restore, `--compact-edges --global`, `413`-chunked `listScopeWithFallback`, real `budgetExhausted` verification gating in `--verify-json --strict`, `--suggest-merges --auto-safe`, `--suggest-links --pair-mode`, and single-pass `--apply-and-compact`.

## Gemini 4 Hydrogen Workflow (Token-Efficient v4.5 Loop)

### Phase 1 — Observe & Extract Compact Candidates (0 LLM tokens)
1. **Baseline health & invariants**: Run `--status` and `--verify-json` (clean JSON stdout with OTel disabled by default; add `--minify` for single-line output).
2. **Read-budget pressure check**: Run `--simulate-budget` (or `--simulate-budget --global` for store-wide weak edge discovery) to inspect `estimatedReads` vs `maxReads: 4096`, `headroomReads`, `hotHubs`, and candidate compactions.
3. **Auto-safe pre-clean & compact synonym clusters**:
   - `--dedup --auto-safe` (or `--merge-plan --auto-safe`): executes deterministic structural dedup PLUS zero-risk semantic merges (`compact_match_safe`, `plural_singular_safe`, `corroborated_high_sim` with numeric version guards) at 0 LLM tokens.
   - `--suggest-merges [--limit N] [--min-score 0.60] [--clusters-only] [--full]`: defaults to **compact** output (`compact: true`) and groups connected duplicate pairs into `clusters` + `autoSafePlan` + `reviewClusterCount` so N-node synonyms resolve in one round.
4. **Budget-aware link & pair discovery**:
   - `--suggest-links [--limit N] [--pair-mode] [--full]`: deduplicates hubs into a single root `hubCatalog` (referencing `candidateHubIds` per item), distinguishes `trulyIsolatedCount` (`globalDegree === 0`) from `viewOnlyUnlinkedCount`, includes `budget` telemetry, and surfaces **`hubLeafGroups`** (pairs of `globalDeg === 2` leaves attached via `w <= 0.45` `related_to` edges to hot hubs — linking two such leaves lets `--compact-edges` delete both weak hub edges for `-4` net KV reads!).
   - Pass `--pair-mode` when headroom near `4096` is tight to inspect only `trulyIsolated` (`globalDegree === 0`) nodes + `hubLeafGroups`.
5. **Optional Maintenance Lock**: Run `--lock "<reason>"` before multi-step manual edits.

### Phase 2 — Hydrogen Semantic Review (Reasoning Layer)
- Review the compact `clusters` (only `!allAutoSafe`) and `items` / `hubLeafGroups` directly:
  - Merge true multi-node synonym clusters into `mergePlan` entries (`[{ "keep": "<winner_id>", "merge": ["<alias_id_1>", "<alias_id_2>"], "canonicalName": "..." }]`).
  - Synthesize typed triples (`links`) prioritizing `trulyIsolated` nodes and `hubLeafGroups` leaf pairs (`leafA --(uses|implements|depends_on)--> leafB`) using typed relations (`implements`, `configures`, `replaces`, `caused_by`, `optimizes`, `fixes`, `depends_on`, `uses`, `imports`, `modifies`, `causes`).

### Phase 3 — One-Shot Symbolic Execution (`--apply-and-compact`) & Store Reclamation
Run merges, temporal links, edge compaction, ONE snapshot rebuild, budget diff, and verification in a **single command**:
```bash
node "$SCRIPT" --apply-and-compact --merges merges.json --links links.json --auto-safe --target-reads 3800 --limit 500
# or single bundle file { mergePlan, links, autoSafeMerges } (add --dry-run to preview):
node "$SCRIPT" --apply-and-compact bundle.json --dry-run
```
For deep RAM/disk hygiene after bulk deletes or upgrades:
- `--reclaim-dead [--dry-run]`: purges `{ row: null, postings: [] }` retrieval tombstones, empty non-inventory roots, and orphaned `node-degree`/`name-index`/`edge-key` entries without overflowing `state::list_keys`.
- `--compact-edges --global [--apply]`: compacts redundant `related_to` (`w <= 0.45`) edges across historical hubs outside the top-500 page while preserving `minDegree >= 2`.
- `--graveyard-compact [--days 14] [--dry-run]`: gzips older `~/.agentmemory/graveyard.jsonl` rows into monthly `graveyard-archive-YYYY-MM.jsonl.gz` archives.
Release manual lock with `--unlock` if you called `--lock`.

### Phase 4 — Mandatory Verification Gate
Always finish graph changes with `--verify-json` (or `--verify-json --strict` to enforce `budgetExhausted === false` under `maxReads: 4096`):
```bash
node ~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs --verify-json --strict
```
- **Exit `0` (`status: "verified"`)** iff `unlinkedCount === 0 && globalDeg0Count === 0 && incompleteRecords === 0 && auditReducible === 0 && (!strict || !budgetExhausted)` (`pageTruncated` from top-500 cursor pagination is reported cleanly without false-failing `strict`).
- **Exit `1` (`status: "failed"`)** if any invariant or read-budget check fails—inspect `invariants` and `checks` before declaring completion.

### Zero-Token Fallback Compatibility (`--auto` / `--beautify`)
When operating purely deterministically with 0 LLM tokens, `--beautify` (6 balanced thematic constellations + auto-lock + multi-pass sweep) and `--auto` (fast anchor linking) remain fully supported alongside `--dump` / `--apply`.

## Quick start (CLI reference)

```bash
SCRIPT=~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs

# 1. Inspect view status, unlinked count, lock state & verification gate
node "$SCRIPT" --status
node "$SCRIPT" --verify-json [--strict] [--days 14]

# 2. Maintenance Lock (freezes background LLM extraction in Smart Router & 0.9.33/0.9.34 worker at 0ms, 0 tokens)
node "$SCRIPT" --lock "Manual refactoring"
node "$SCRIPT" --unlock

# 3. Zero-token candidate extraction & read-budget simulation (clean JSON stdout)
node "$SCRIPT" --audit [--days 14]
node "$SCRIPT" --simulate-budget [--limit N] [--target-reads N] [--query-limit N] [--global]
node "$SCRIPT" --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--full] [--minify]
node "$SCRIPT" --suggest-links [--limit N] [--pair-mode] [--full] [--minify]

# 4. Safe symbolic execution & one-shot cycle (5-layer KV + Cold Graveyard)
node "$SCRIPT" --dedup [--auto-safe]
node "$SCRIPT" --merge-plan '<json_or_file>' [--auto-safe] [--dry-run]
node "$SCRIPT" --prune [--days 14] [--include-stale] [--include-hallucinations] [--no-hallucinations]
node "$SCRIPT" --apply-temporal '<json_or_file>' [--dry-run]
node "$SCRIPT" --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--query-limit N] [--full]
node "$SCRIPT" --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--target-reads N] [--limit N] [--dry-run] [--strict]

# 5. In-place rename, lossless Cold Graveyard compact/restore, dead KV reclamation & explicit delete
node "$SCRIPT" --rename "Old Node Name or gn_id" "Clean New Name" [--type <new_type>]
node "$SCRIPT" --restore --list [--from-archive]
node "$SCRIPT" --restore --last [--from-archive]
node "$SCRIPT" --restore "Node Name or gn_id or ge_id" [--from-archive]
node "$SCRIPT" --graveyard-compact [--days 14] [--dry-run]
node "$SCRIPT" --reclaim-dead [--dry-run]
node "$SCRIPT" --delete "Node Name 1" "gn_node_id_2"

# 6. Zero-token linking fallbacks, RAM optimization & log/health recovery
node "$SCRIPT" --beautify
node "$SCRIPT" --auto
node "$SCRIPT" --dump
node "$SCRIPT" --apply /path/to/links.json
node "$SCRIPT" --optimize-ram
node "$SCRIPT" --heal          # alias: --drain
node "$SCRIPT" --logs [--reset-cursor]
node "$SCRIPT" --help          # or -h
```

## Architecture & Hardening Highlights (v4.5)

1. **Read-Budget Simulator & Safe Page/Global Edge Compaction (`edge-compactor.mjs`)**:
   - Models the exact `GraphIndexReader` `maxReads: 4096` (`8MB`) read cost across 500 `pageNodes`. Safely compacts redundant `related_to` (`weight <= 0.45`) hub edges (`page` or `--global` scope) while enforcing `minDegree >= 2` and preserving strong semantic edges (`fixes`, `depends_on`, `imports`, `modifies`, `uses`, `weight >= 0.8`).
2. **Semantic Synonym Planning & Bi-Temporal Edges (`semantic-planner.mjs`)**:
   - Combines 0-token structural/lexical similarity (`scoreSynonymPair`) with bounded 5-layer alias merging (`aliases <= 10`, `sourceObservationIds <= 24` under `MAX_POSTINGS=192`), cleans composite `mem:graph:membership` keys, and tracks bi-temporal versioning (`tvalid`, `tvalidEnd`, `supersedes`/`replaces`, `isLatest: false`, `supersededBy`).
3. **Compact 64-Shard Schema 5 (`0.9.35`), Schema 2/3/4 Compatibility, Self-Patches & Tombstone-Free KV (`graph-linker.mjs`)**:
   - Supports `@agentmemory/agentmemory@0.9.35` `schema: 5` (`22`-char `base64url` digests, `10`-char build prefix `:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`, `INLINE_POSTING_IDS = 32` / `INLINE_POSTING_BYTES = 4096` inline root arrays with linked-list overflow, `storedRecord` omitting `.postings` with on-demand `storedPostings` derivation, and `SHORT_DIGEST_ALPHABET` modulo-64 routing across `mem:graph:retrieval-data:shard:00..3f`), plus full backward compatibility with `schema: 4`, `schema: 3`, and `schema: 2`.
   - `resolveRetrievalDataBinPaths` scans all shard `.bin` snapshots (`mem%3Agraph%3Aretrieval-data%3Ashard%3A00..3f.bin`) with optional `:generation:<uuid>` suffixes; `--verify-json` and `--status` expose `indexSchema` and `singleScopeBytes`.
   - `applySystemAndRamPatches` patches all 10 `0.9.33`/`0.9.34`/`0.9.35` anchors: `maxReads: 4096`, `parseAttrs` & `parseTemporalGraphXml` XML decoding, `extractGraphHeuristics` noise/orphan guards, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, `mem::graph-extract` `obsIds.slice(-32)` audit cap, and dual-path `maintenance.lock` guards (`AGENTMEMORY_DATA_DIR` + `~/.agentmemory`) in both `mem::graph-extract` and `event::session::stopped`.
   - `createApplyRetrievalRecord` uses `kvDelete` instead of `{ row: null, postings: [] }` tombstones and prunes empty non-inventory roots; `--reclaim-dead` sweeps historical tombstones/empty roots safely without triggering 64 MiB `state::list_keys` overflows.
4. **Heuristic, Router v4.3 & Unicode Hyphen `‑` Hygiene (`smart-router.mjs`)**:
   - **Smart Router v4.4 (`smart-router.mjs`)**: Caps Groq payloads at `8,500` chars per target (`413` prevention), smartly sets cooldowns (`413 -> 0ms`, `404 -> 30m`, `400 tool_use_failed -> 15s`, `429 PerDay / 400 -> 10m`, `499 -> 15s`, default `45s`), adds `<temporal_graph>` and `<relationships/>` detection/cleaning/fallback, and honors dual-path `maintenance.lock`.
   - **Unicode hyphen `‑` normalization**: `normalizeSoftHyphens` / `normalizeUnicodeGraphKey` fold `\u2010-\u2015\u2212\u00ad` and zero-width characters to ASCII `-`.
5. **Maintenance Lock, Cold Graveyard Gzip Rotation & 0-Token Log Cursor**:
   - `--lock` / `--unlock` freezes background LLM extraction in both Smart Router and `@agentmemory/agentmemory` (`0ms`, `0` tokens).
   - Immunity Whitelist protects critical nodes; evicted/merged/compacted items are backed up to `~/.agentmemory/graveyard.jsonl` (rotated to `.jsonl.gz` via `--graveyard-compact`) for lossless `--restore [--from-archive]`.
   - `--logs` / `--heal` tracks `{ ino, offset, mtimeMs }` in `~/.agentmemory/.log-heal-cursor.json`, filters `engine.log` OTel spam, and detects `payload_too_large` / `404` / `413`.

## See also

- [REFERENCE.md](REFERENCE.md) for the `4096` read-budget simulator & compactor math, 5-layer KV engine (`MAX_POSTINGS=192`, compacted 64-shard schema 5 + schema 2/3/4), semantic dedup & bi-temporal schema, Task-Aware Smart Router tiers, and v4.5 changelog.
- [scripts/graph-linker.mjs](scripts/graph-linker.mjs) for the CLI entrypoint and verification gate (`--verify-json`).
- [scripts/edge-compactor.mjs](scripts/edge-compactor.mjs) for read-budget simulation and redundant edge compaction.
- [scripts/semantic-planner.mjs](scripts/semantic-planner.mjs) for synonym candidate scoring, alias merging, link batching, and bi-temporal application.
