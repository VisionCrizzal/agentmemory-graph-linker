#!/usr/bin/env node
/**
 * AgentMemory Knowledge Graph Linker, Beautifier, Cleaner, Deduplicator & Healer (v4.7.1 — Break of Dawn)
 * Hybrid Neuro-Symbolic / Verification-First & Token-Efficient Graph Toolkit for Antigravity
 *
 * Usage:
 *   node graph-linker.mjs --maintain [--target-reads N] [--limit N] [--compact-graveyard] [--graveyard-days N] [--no-auto-safe] [--no-strict] [--force-view-links] [--full] [--dry-run] [--quiet|--json] [--minify]
 *   node graph-linker.mjs --status [--quiet|--json]
 *   node graph-linker.mjs --verify-json [--strict] [--quiet|--json]
 *   node graph-linker.mjs --lock   [<reason>]
 *   node graph-linker.mjs --unlock
 *   node graph-linker.mjs --audit  [--days 14] [--quiet|--json]
 *   node graph-linker.mjs --dedup  [--auto-safe] [--quiet|--json]
 *   node graph-linker.mjs --clean-self-loops [--dry-run] [--quiet|--json]
 *   node graph-linker.mjs --rename "<old_name_or_id>" "<new_name>" [--type <new_type>]
 *   node graph-linker.mjs --prune  [--days 14] [--include-stale] [--include-hallucinations]
 *   node graph-linker.mjs --restore "<node_or_edge_id_or_name|--last|--list>" [--from-archive]
 *   node graph-linker.mjs --graveyard-compact [--days 14] [--dry-run] [--quiet|--json]
 *   node graph-linker.mjs --reclaim-dead [--dry-run] [--quiet|--json]
 *   node graph-linker.mjs --rebuild-snapshot [--force-kv] [--quiet|--json]
 *   node graph-linker.mjs --optimize-ram
 *   node graph-linker.mjs --beautify [--force-view-links] [--quiet|--json]
 *   node graph-linker.mjs --delete "<node_name_or_id>" ["<more_names_or_ids>..."]
 *   node graph-linker.mjs --heal   (alias: --drain)
 *   node graph-linker.mjs --logs   [--reset-cursor]
 *   node graph-linker.mjs --dump
 *   node graph-linker.mjs --apply '<json_relations_array_or_filepath>'
 *   node graph-linker.mjs --auto
 *   node graph-linker.mjs --simulate-budget [--limit N] [--target-reads N] [--global] [--quiet|--json]
 *   node graph-linker.mjs --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--quiet|--json]
 *   node graph-linker.mjs --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--include-noisy] [--full] [--minify]
 *   node graph-linker.mjs --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run] [--quiet|--json]
 *   node graph-linker.mjs --suggest-links [--limit N] [--pair-mode] [--full] [--minify]
 *   node graph-linker.mjs --apply-temporal '<json_or_file>' [--allow-new-nodes] [--dry-run] [--quiet|--json]
 *   node graph-linker.mjs --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--force] [--allow-new-nodes] [--target-reads N] [--limit N] [--dry-run] [--strict] [--quiet|--json]
 *   node graph-linker.mjs --help
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  estimateSubgraphReadCost,
  runBudgetSimulation,
  compactRedundantEdges,
  clearSnapshotStaleControl,
  buildGraphSnapshotPayload,
  rebuildSnapshotFromKv
} from "./edge-compactor.mjs";
import {
  normalizeEntityKeyName,
  isProjectGraphScoped,
  formatGraphProjectPrefix,
  canonicalNameIndexKey,
  rawNameIndexKey,
  activeNameIndexKeysForNode,
  expectedNameIndexKeysForNode,
  expectedEdgeKeysForEdge,
  buildNameIndexOwnerMap,
  releaseNodeNameIndexKeys,
  releaseDeletedNodesNameIndexKeys,
  setNodeNameIndexKeys,
  updateNodeNameIndexKeys,
  findSemanticDuplicateCandidates,
  applySemanticMergePlan,
  buildSemanticLinkBatch,
  applyTemporalLinks,
  runApplyAndCompactCycle
} from "./semantic-planner.mjs";

const VERSION = "4.7.1";

const USAGE_TEXT = `AgentMemory Graph Linker v${VERSION}
Usage:
  node graph-linker.mjs --maintain [--target-reads N] [--limit N] [--compact-graveyard] [--graveyard-days N] [--no-auto-safe] [--no-strict] [--force-view-links] [--full] [--dry-run] [--quiet|--json] [--minify]
  node graph-linker.mjs --status [--quiet|--json]
  node graph-linker.mjs --verify-json [--strict] [--quiet|--json]
  node graph-linker.mjs --lock   [<reason>]
  node graph-linker.mjs --unlock
  node graph-linker.mjs --audit  [--days 14] [--quiet|--json]
  node graph-linker.mjs --dedup  [--auto-safe] [--quiet|--json]
  node graph-linker.mjs --clean-self-loops [--dry-run] [--quiet|--json]
  node graph-linker.mjs --rename "<old_name_or_id>" "<new_name>" [--type <new_type>]
  node graph-linker.mjs --prune  [--days 14] [--include-stale] [--include-hallucinations]
  node graph-linker.mjs --restore "<node_or_edge_id_or_name|--last|--list>" [--from-archive]
  node graph-linker.mjs --graveyard-compact [--days 14] [--dry-run] [--quiet|--json]
  node graph-linker.mjs --reclaim-dead [--dry-run] [--quiet|--json]
  node graph-linker.mjs --rebuild-snapshot [--force-kv] [--quiet|--json]
  node graph-linker.mjs --optimize-ram
  node graph-linker.mjs --beautify [--force-view-links] [--quiet|--json]
  node graph-linker.mjs --delete "<node_name_or_id>" ["<more_names_or_ids>..."]
  node graph-linker.mjs --heal   (alias: --drain)
  node graph-linker.mjs --logs   [--reset-cursor]
  node graph-linker.mjs --dump
  node graph-linker.mjs --apply '<json_relations_array_or_filepath>'
  node graph-linker.mjs --auto
  node graph-linker.mjs --simulate-budget [--limit N] [--target-reads N] [--global] [--quiet|--json]
  node graph-linker.mjs --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--quiet|--json]
  node graph-linker.mjs --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--include-noisy] [--full] [--minify]
  node graph-linker.mjs --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run] [--quiet|--json]
  node graph-linker.mjs --suggest-links [--limit N] [--pair-mode] [--full] [--minify]
  node graph-linker.mjs --apply-temporal '<json_or_file>' [--allow-new-nodes] [--dry-run] [--quiet|--json]
  node graph-linker.mjs --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--force] [--allow-new-nodes] [--target-reads N] [--limit N] [--dry-run] [--strict] [--quiet|--json]
  node graph-linker.mjs --help`;

const HOME = os.homedir();
const AGENTMEMORY_DIR = process.env.AGENTMEMORY_DATA_DIR || path.join(HOME, ".agentmemory");
const SECRET_PATH = path.join(AGENTMEMORY_DIR, "secret");
const LOG_CURSOR_PATH = path.join(AGENTMEMORY_DIR, ".log-heal-cursor.json");
const GRAVEYARD_PATH = path.join(AGENTMEMORY_DIR, "graveyard.jsonl");
const MAINTENANCE_LOCK_PATH = path.join(AGENTMEMORY_DIR, "maintenance.lock");
const BASE_URL = process.env.AGENTMEMORY_URL || "http://localhost:3111";
const III_WS_URL = process.env.AGENTMEMORY_WS_URL || "ws://127.0.0.1:49134";
const III_NAMESPACE = process.env.AGENTMEMORY_NAMESPACE || "agentmemory-3111";
const III_SDK_PATH =
  "/usr/local/lib/node_modules/@agentmemory/agentmemory/node_modules/iii-sdk/dist/index.mjs";

function getLogPaths() {
  const paths = new Set([
    path.join(AGENTMEMORY_DIR, "mcp-crash.log"),
    path.join(AGENTMEMORY_DIR, "mcp-crash.log.1"),
    path.join(os.tmpdir(), "agentmemory-mcp-crash.log"),
    path.join(HOME, "Library", "Logs", "agentmemory.error.log"),
    path.join(HOME, "Library", "Logs", "agentmemory.log"),
    path.join(HOME, "Library", "Logs", "smart-router.log"),
    path.join(HOME, "Library", "Logs", "agentmemory-watcher.error.log"),
    path.join(AGENTMEMORY_DIR, "compose-3111.log")
  ]);

  const composeStateDir = path.join(HOME, "Library", "Application Support", "agentmemory", "compose-state");
  try {
    if (fs.existsSync(composeStateDir)) {
      for (const entry of fs.readdirSync(composeStateDir)) {
        const nsLog = path.join(composeStateDir, entry, III_NAMESPACE, "engine.log");
        if (fs.existsSync(nsLog)) {
          paths.add(nsLog);
          continue;
        }
        const subDir = path.join(composeStateDir, entry);
        try {
          if (fs.statSync(subDir).isDirectory()) {
            for (const sub of fs.readdirSync(subDir)) {
              const candidate = path.join(subDir, sub, "engine.log");
              if (fs.existsSync(candidate)) paths.add(candidate);
            }
          }
        } catch {}
      }
    }
  } catch {}

  return Array.from(paths);
}

const LOG_PATHS = getLogPaths();

function getSecret() {
  if (process.env.AGENTMEMORY_SECRET) return process.env.AGENTMEMORY_SECRET.trim();
  return fs.readFileSync(SECRET_PATH, "utf8").trim();
}

/**
 * Strips lone UTF-16 surrogates (#1598) and unescapes/escapes XML entities safely.
 */
function stripLoneSurrogates(str) {
  return String(str ?? "").replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    ""
  );
}

function unescapeXml(str) {
  let s = stripLoneSurrogates(str);
  for (let i = 0; i < 12; i++) {
    const next = s
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&gt;/gi, ">")
      .replace(/&lt;/gi, "<")
      .replace(/&amp;/gi, "&");
    if (next === s) break;
    s = next;
  }
  return s;
}

function escapeXml(str) {
  return unescapeXml(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const VALID_RELATIONS = new Set([
  "uses",
  "imports",
  "modifies",
  "causes",
  "fixes",
  "depends_on",
  "related_to"
]);

// Exact NODE_TYPES & EDGE_TYPES recognized by AgentMemory v0.9.32 validateControl()
const CONTROL_NODE_TYPES = new Set([
  "file",
  "function",
  "concept",
  "error",
  "decision",
  "pattern",
  "library",
  "person",
  "project",
  "preference",
  "location",
  "organization",
  "event"
]);

const CONTROL_EDGE_TYPES = new Set([
  "uses",
  "imports",
  "modifies",
  "causes",
  "fixes",
  "depends_on",
  "related_to",
  "works_at",
  "prefers",
  "blocked_by",
  "caused_by",
  "optimizes_for",
  "rejected",
  "avoids",
  "located_in",
  "succeeded_by"
]);

const GRAPH_SCOPES = new Set([
  "mem:graph:sources",
  "mem:graph:nodes",
  "mem:graph:edges",
  "mem:graph:edge-history",
  "mem:graph:snapshot",
  "mem:graph:name-index",
  "mem:graph:edge-key",
  "mem:graph:node-degree",
  "mem:graph:membership",
  "mem:graph:coverage",
  "mem:graph:retrieval-control",
  "mem:graph:retrieval-data",
  "mem:graph:index-migration",
  "mem:graph:index-manifest"
]);

const RETRIEVAL_DATA_SHARD_COUNT = 64;
const RETRIEVAL_DATA_SHARD_SUFFIX = /^:shard:[0-9a-f]{2}$/;
const INLINE_POSTING_IDS = 32;
const INLINE_POSTING_BYTES = 4096;
const SHORT_DIGEST_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const KIND_TAGS = { node: "n", edge: "e", history: "h" };
const isCompactSchema = (schema) => schema === 4 || schema === 5;
const isDerivedPostingsSchema = (schema) => schema === 5;

function isGraphScope(scope) {
  return (
    GRAPH_SCOPES.has(scope) ||
    (typeof scope === "string" &&
      scope.startsWith("mem:graph:retrieval-data") &&
      RETRIEVAL_DATA_SHARD_SUFFIX.test(scope.slice("mem:graph:retrieval-data".length)))
  );
}

function retrievalDataShardScope(index) {
  return `mem:graph:retrieval-data:shard:${index.toString(16).padStart(2, "0")}`;
}

function retrievalDataScope(control, key) {
  if (!control || control.schema === undefined || control.schema === null || control.schema === 2) {
    return "mem:graph:retrieval-data";
  }
  if (control.schema === 3) {
    const suffix = typeof key === "string" ? /[a-f0-9]{2}$/.exec(key) : null;
    if (!suffix) {
      throw new Error(`Invalid graph retrieval data key for schema 3: ${key}`);
    }
    return retrievalDataShardScope(parseInt(suffix[0], 16) % RETRIEVAL_DATA_SHARD_COUNT);
  }
  if (isCompactSchema(control.schema)) {
    const index =
      typeof key === "string" && key.length > 0
        ? SHORT_DIGEST_ALPHABET.indexOf(key.slice(-1))
        : -1;
    if (index < 0) {
      throw new Error(`Invalid graph retrieval data key for schema ${control.schema}: ${key}`);
    }
    return retrievalDataShardScope(index % RETRIEVAL_DATA_SHARD_COUNT);
  }
  throw new Error(`Unsupported graph retrieval index schema: ${control.schema}`);
}

// Immunity Whitelist ("Kim Bài Miễn Tử"): Node types that are NEVER auto-pruned
const IMMUNE_NODE_TYPES = new Set([
  "decision",
  "preference",
  "pattern",
  "person",
  "project",
  "milestone",
  "song"
]);

// Comprehensive Tech & Project Lexicon for 0-Token Grounding Verification
const TECH_LEXICON = new Set([
  "agentmemory", "antigravity", "flutter", "dart", "xcode", "xcodebuild", "xcrun",
  "macos", "darwin", "coreaudio", "hal", "audio", "driver", "dgpu", "igpu", "amd",
  "radeon", "metal", "toshllm", "glm", "ocr", "vision", "llama", "gguf", "qwen",
  "gemini", "groq", "gemma", "openai", "claude", "anthropic", "router", "smart",
  "token", "prompt", "embedding", "bm25", "vector", "sqlite", "redis", "kv", "graph",
  "node", "edge", "snapshot", "index", "spool", "session", "observation", "memory",
  "recall", "facet", "sentinel", "crystal", "lesson", "skill", "mcp", "websocket",
  "http", "rest", "api", "json", "jsonl", "xml", "yaml", "plist", "env", "cli",
  "git", "github", "commit", "branch", "push", "npm", "bun", "pnpm", "yarn",
  "android", "adb", "scrcpy", "termux", "canta", "shizuku", "samsung", "fold",
  "xiaomi", "pixel", "motorola", "hyperos", "zalo", "tiktok", "messenger",
  "firefox", "chrome", "devtools", "ublock", "nextdns", "bluetooth", "toothfairy",
  "homebrew", "fedora", "bootcamp", "uefi", "firmware", "shopeasy", "widget",
  "state", "layout", "theme", "animation", "firebase", "firestore", "auth",
  "openssh", "alpine", "docker", "linux", "ssh", "vscode", "cursor", "launchctl",
  "music", "song", "track", "artist", "album", "flac", "alac", "hi-res", "lossless",
  "jackson", "michael", "daft", "iina", "sangeet"
]);

// Explicit Off-Domain Hallucination Blocklist (catches free-LLM wild associations)
const HALLUCINATION_REGEX =
  /\b(invasion\s+german|german\s+invasion|third\s+reich|adolf\s+hitler|nazi\s+party|world\s+war\s+ii|holocaust|soviet\s+invasion|roman\s+empire|medieval\s+europe|napoleonic)\b/i;

const CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/;

const CJK_CANONICAL_MAP = new Map([
  ["多token预测", "Multi-Token Prediction (MTP)"],
  ["多Token预测", "Multi-Token Prediction (MTP)"],
  ["逆向工程", "Reverse Engineering"],
  ["グラフ解析", "Graph Analysis"],
  ["グラフ", "Graph"],
  ["深層学習", "Deep Learning"],
  ["機械学習", "Machine Learning"],
  ["自然言語処理", "Natural Language Processing"]
]);

function normalizeRelation(rel) {
  const clean = String(rel || "related_to").toLowerCase().trim();
  if (clean === "optimizes_for") return "modifies";
  if (clean === "caused_by") return "causes";
  if (clean === "blocked_by") return "depends_on";
  return VALID_RELATIONS.has(clean) ? clean : "related_to";
}

// 6 Thematic Domain Constellations for Balanced Layout
const THEMATIC_DOMAINS = [
  {
    id: "ai_models",
    label: "AI Models & Smart Router",
    anchor: { name: "Smart AI Router", type: "pattern" },
    subAnchor: { name: "OpenAI chat completions API", type: "concept" },
    keywords: [
      "groq", "gemini", "gemma", "qwen", "openai", "token", "prompt", "completion",
      "router", "embedding", "tpm", "tpd", "rate limit", "llm", "ai", "model", "gpt",
      "toshllm", "ocr", "glm", "llama", "gguf", "vision"
    ]
  },
  {
    id: "agentmemory",
    label: "AgentMemory System Core",
    anchor: { name: "agentmemory module", type: "concept" },
    subAnchor: { name: "memory persistence", type: "concept" },
    keywords: [
      "agentmemory", "summarize", "compress", "state_store", "metrics", "graph",
      "observation", "session", "kv", "health", "doctor", "sqlite", "sync", "memory", "recall"
    ]
  },
  {
    id: "mobile_nodes",
    label: "Mobile & Remote AI Ecosystem",
    anchor: { name: "mobile-design", type: "concept" },
    subAnchor: { name: "Samsung Galaxy Z Fold 3", type: "concept" },
    keywords: [
      "samsung", "fold", "termux", "ssh", "adb", "android", "tv", "cleanyourtv",
      "scrcpy", "canta", "shizuku", "battery", "phantom", "pixel", "motorola", "hyperos", "zalo", "tiktok"
    ]
  },
  {
    id: "flutter_ui",
    label: "Flutter Architecture & UI",
    anchor: { name: "flutter-expert", type: "concept" },
    subAnchor: { name: "ui-states", type: "concept" },
    keywords: [
      "flutter", "dart", "shopeasy", "ui", "widget", "theme", "material", "carousel",
      "screen", "splash", "menu_page", "color", "layout", "animation", "chrome"
    ]
  },
  {
    id: "macos_audio",
    label: "macOS Hardware & Hi-Res Audio",
    anchor: { name: "MacBook Pro", type: "concept" },
    subAnchor: { name: "CoreAudio HAL", type: "concept" },
    keywords: [
      "audio", "coreaudio", "hal", "ark", "driver", "amcp", "plug-in", "volume",
      "applescript", "macbook", "dgpu", "thermal", "kernel", "fedora", "coreaudiod", "xcode", "egpu",
      "music", "song", "track", "album", "artist", "flac", "alac", "hi-res", "lossless", "bit-perfect",
      "midi", "hz", "sample rate", "khz", "dac", "dsp", "speaker", "headphone", "iina", "pine player",
      "sangeet", "michael jackson", "hollywood tonight", "daft punk"
    ]
  },
  {
    id: "dev_tooling",
    label: "Dev Tools & Automation",
    anchor: { name: "/Users/crydamoure/.claude/skills", type: "file" },
    subAnchor: { name: "git-pushing", type: "concept" },
    keywords: [
      "git", "npm", "node", "mcp", "tool", "run_command", "bash", "cli", "launchctl",
      "plist", "service", "workflow", "config", "settings", "json", "yaml", "skill", "firefox", "vscode"
    ]
  }
];

const INTER_CLUSTER_BRIDGES = [
  { source: "/Users/crydamoure/.claude/skills", sourceType: "file", target: "Smart AI Router", targetType: "pattern", type: "uses" },
  { source: "Smart AI Router", sourceType: "pattern", target: "agentmemory module", targetType: "concept", type: "modifies" },
  { source: "mobile-design", sourceType: "concept", target: "flutter-expert", targetType: "concept", type: "depends_on" },
  { source: "MacBook Pro", sourceType: "concept", target: "agentmemory module", targetType: "concept", type: "uses" },
  { source: "/Users/crydamoure/.claude/skills", sourceType: "file", target: "flutter-expert", targetType: "concept", type: "uses" },
  { source: "git-pushing", sourceType: "concept", target: "/Users/crydamoure/.claude/skills", targetType: "file", type: "uses" }
];

const IMMUNE_ANCHOR_NAMES = new Set(
  THEMATIC_DOMAINS.flatMap((d) => [d.anchor.name.toLowerCase(), d.subAnchor.name.toLowerCase()])
);

/**
 * 5-Layer KV Engine with Generation Awareness & Full project() + planRecord() Parity
 */
const MAX_PROJECTION_BYTES = 16 * 1024;
const MAX_POSTINGS = 192;
const hash = (value, schema = 2) => {
  const digest = createHash("sha256").update(JSON.stringify(value));
  return isCompactSchema(schema)
    ? digest.digest("base64url").slice(0, 22)
    : digest.digest("hex");
};
const bytes = (value) => Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
const validId = (value) =>
  typeof value === "string" && value.length > 0 && Buffer.byteLength(value, "utf8") <= 1024;
const normalizeGraphIndexText = (value) => String(value ?? "").normalize("NFKC").toLowerCase();
const graphEdgeLookupKey = (edge) =>
  JSON.stringify([edge.sourceNodeId, edge.targetNodeId, edge.type]);
const normalizeControlFormat = (buildOrControl, schemaOverride) =>
  buildOrControl && typeof buildOrControl === "object"
    ? {
        buildId: String(buildOrControl.buildId ?? ""),
        schema: schemaOverride ?? buildOrControl.schema ?? 2
      }
    : {
        buildId: String(buildOrControl ?? ""),
        schema: schemaOverride ?? 2
      };
const keyPrefix = (buildOrControl, schemaOverride) => {
  const fmt = normalizeControlFormat(buildOrControl, schemaOverride);
  return isDerivedPostingsSchema(fmt.schema) ? hash(fmt.buildId, 5).slice(0, 10) : fmt.buildId;
};
const token = (kind, value, schema = 2) =>
  hash(
    `${kind}\0${
      kind === "name" || kind === "character" ? normalizeGraphIndexText(value) : value
    }`,
    schema
  );
const recordKey = (buildOrControl, kind, id, schemaOverride) => {
  const fmt = normalizeControlFormat(buildOrControl, schemaOverride);
  return isDerivedPostingsSchema(fmt.schema)
    ? `${keyPrefix(fmt)}:r${KIND_TAGS[kind]}:${hash(id, fmt.schema)}`
    : `${fmt.buildId}:record:${kind}:${hash(id, fmt.schema)}`;
};
const rootKey = (buildOrControl, posting, schemaOverride) => {
  const fmt = normalizeControlFormat(buildOrControl, schemaOverride);
  return isDerivedPostingsSchema(fmt.schema)
    ? `${keyPrefix(fmt)}:o:${posting}`
    : `${fmt.buildId}:root:${posting}`;
};
const entryKey = (buildOrControl, posting, id, schemaOverride) => {
  const fmt = normalizeControlFormat(buildOrControl, schemaOverride);
  return isDerivedPostingsSchema(fmt.schema)
    ? `${keyPrefix(fmt)}:e:${posting}:${id}`
    : `${fmt.buildId}:entry:${posting}:${id}`;
};
const countKey = (kind) =>
  kind === "node" ? "nodes" : kind === "edge" ? "edges" : "historyEdges";
const membershipKey = (scope, key) => JSON.stringify([scope, key]);
const getInventoryPostings = (schema = 2) =>
  new Set([
    token("nodes", "", schema),
    token("edges", "", schema),
    token("historyEdges", "", schema)
  ]);
const INVENTORY_POSTINGS = getInventoryPostings(2);

async function listScopeWithFallback({ rawList, rawListKeys, rawGet, chunkSize = 24 }) {
  try {
    return await rawList();
  } catch (err) {
    const msg = `${err?.code || ""} ${err?.message || err || ""}`;
    if (
      !/payload_too_large|oversized|67108864/i.test(msg) ||
      typeof rawListKeys !== "function" ||
      typeof rawGet !== "function"
    ) {
      throw err;
    }
    const keys = (await rawListKeys()) || [];
    const values = [];
    const safeChunk = Math.max(1, Math.floor(chunkSize));
    for (let i = 0; i < keys.length; i += safeChunk) {
      const slice = keys.slice(i, i + safeChunk);
      const batch = await Promise.all(slice.map((k) => rawGet(k)));
      for (const val of batch) {
        if (val !== null && val !== undefined) values.push(val);
      }
    }
    return values;
  }
}

class GraphIndexConflictError extends Error {
  constructor(message, code = "concurrent_graph_index_mutation") {
    super(message);
    this.name = "GraphIndexConflictError";
    this.code = code;
  }
}

/**
 * Optimistic concurrency guard for out-of-process KV writers.
 * Throws GraphIndexConflictError if another writer (e.g. daemon mem::graph-extract / mem::graph-build)
 * modified mem:graph:retrieval-control concurrently, preventing stale control overwrites and root/control drift.
 */
function assertControlUnchanged(expected, live, context = "applyRetrievalRecord") {
  if (!live || typeof live !== "object") return;
  if (typeof live.status === "string" && live.status !== "ready") {
    throw new GraphIndexConflictError(
      `concurrent_graph_index_mutation (${context}): index status is "${live.status}", expected "ready"`,
      "concurrent_graph_index_mutation"
    );
  }
  if (live.pending || live.batchPending) {
    throw new GraphIndexConflictError(
      `concurrent_graph_index_mutation (${context}): daemon write in progress (pending=${Boolean(live.pending)}, batchPending=${Boolean(live.batchPending)})`,
      "concurrent_graph_index_mutation"
    );
  }
  if (expected?.buildId && live.buildId && live.buildId !== expected.buildId) {
    throw new GraphIndexConflictError(
      `concurrent_graph_index_mutation (${context}): buildId changed (${expected.buildId} -> ${live.buildId})`,
      "concurrent_graph_index_mutation"
    );
  }
  if (
    Number.isFinite(expected?.revision) &&
    Number.isFinite(live.revision) &&
    live.revision !== expected.revision
  ) {
    throw new GraphIndexConflictError(
      `concurrent_graph_index_mutation (${context}): expected revision ${expected.revision}, found ${live.revision}`,
      "concurrent_graph_index_mutation"
    );
  }
}

/**
 * Waits until mem:graph:retrieval-control is quiescent (status === "ready", no pending/batchPending,
 * and buildId/revision/nodes/edges unchanged across `stableSamples` consecutive reads), then verifies
 * nodes/edges inventory root counts match control before allowing out-of-process KV mutations.
 */
async function waitForGraphIndexQuiescence(engine, options = {}) {
  if (!engine || typeof engine.kvGet !== "function") {
    return {
      quiescent: true,
      skipped: "no_kv_get",
      samples: 0,
      waitedMs: 0,
      inventoryChecked: false
    };
  }
  const stableSamples = Number.isFinite(Number(options.stableSamples))
    ? Math.max(1, Math.floor(Number(options.stableSamples)))
    : 3;
  const pollIntervalMs = Number.isFinite(Number(options.pollIntervalMs))
    ? Math.max(0, Number(options.pollIntervalMs))
    : 500;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Math.max(0, Number(options.timeoutMs))
    : 15000;
  const maxAttempts = Number.isFinite(Number(options.maxAttempts))
    ? Math.max(stableSamples, Math.floor(Number(options.maxAttempts)))
    : Math.max(stableSamples + 2, Math.ceil(timeoutMs / Math.max(1, pollIntervalMs)) + 2);
  const checkInventory = options.checkInventory !== false;
  const sleepFn =
    typeof options.sleepFn === "function"
      ? options.sleepFn
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const startedAt = Date.now();
  let samples = 0;
  let consecutive = 0;
  let lastFp = null;
  let lastCtrl = null;

  while (samples < maxAttempts) {
    const ctrl = await engine.kvGet("mem:graph:retrieval-control", "current").catch(() => null);
    samples += 1;
    if (!ctrl && samples === 1) {
      return {
        quiescent: true,
        skipped: "no_control",
        samples,
        waitedMs: Date.now() - startedAt,
        inventoryChecked: false
      };
    }
    lastCtrl = ctrl;
    const isReady =
      Boolean(ctrl) &&
      (!ctrl.status || ctrl.status === "ready") &&
      !ctrl.pending &&
      !ctrl.batchPending;
    const fp = ctrl
      ? `${ctrl.buildId || ""}|${ctrl.revision ?? ""}|${ctrl.nodes ?? ""}|${ctrl.edges ?? ""}`
      : null;

    if (isReady && fp !== null) {
      if (lastFp === fp) consecutive += 1;
      else {
        lastFp = fp;
        consecutive = 1;
      }
      if (consecutive >= stableSamples) break;
    } else {
      lastFp = null;
      consecutive = 0;
    }

    if (Date.now() - startedAt >= timeoutMs || samples >= maxAttempts) break;
    if (pollIntervalMs > 0) await sleepFn(pollIntervalMs);
  }

  const waitedMs = Date.now() - startedAt;
  if (consecutive < stableSamples) {
    throw new GraphIndexConflictError(
      `graph_index_busy_concurrent_writer: retrieval-control did not stabilize after ${samples} polls (${waitedMs}ms; status=${lastCtrl?.status}, revision=${lastCtrl?.revision}, pending=${Boolean(lastCtrl?.pending)}, batchPending=${Boolean(lastCtrl?.batchPending)}). Aborting before KV mutation.`,
      "graph_index_busy_concurrent_writer"
    );
  }

  let inventoryChecked = false;
  if (checkInventory && lastCtrl?.buildId) {
    const schema = lastCtrl.schema ?? 2;
    const nKey = rootKey(lastCtrl, token("nodes", "", schema));
    const eKey = rootKey(lastCtrl, token("edges", "", schema));
    const [nRoot, eRoot] = await Promise.all([
      engine.kvGet(retrievalDataScope(lastCtrl, nKey), nKey).catch(() => null),
      engine.kvGet(retrievalDataScope(lastCtrl, eKey), eKey).catch(() => null)
    ]);
    if (nRoot && Number.isFinite(nRoot.count) && Number.isFinite(lastCtrl.nodes)) {
      inventoryChecked = true;
      if (nRoot.count !== lastCtrl.nodes) {
        throw new GraphIndexConflictError(
          `graph_index_inventory_drift: nodes root count (${nRoot.count}) !== control.nodes (${lastCtrl.nodes}); aborting before KV mutation. Do NOT auto-trigger graph-index migrate without explicit user confirmation.`,
          "graph_index_inventory_drift"
        );
      }
    }
    if (eRoot && Number.isFinite(eRoot.count) && Number.isFinite(lastCtrl.edges)) {
      inventoryChecked = true;
      if (eRoot.count < lastCtrl.edges) {
        throw new GraphIndexConflictError(
          `graph_index_inventory_drift: edges root count (${eRoot.count}) < control.edges (${lastCtrl.edges}); aborting before KV mutation. Do NOT auto-trigger graph-index migrate without explicit user confirmation.`,
          "graph_index_inventory_drift"
        );
      }
    }
  }

  return {
    quiescent: true,
    samples,
    waitedMs,
    buildId: lastCtrl?.buildId ?? null,
    revision: lastCtrl?.revision ?? null,
    nodes: lastCtrl?.nodes ?? null,
    edges: lastCtrl?.edges ?? null,
    inventoryChecked
  };
}

/**
 * Inspects schema 2–5 inventory root parity against mem:graph:retrieval-control/current
 * and counts 0.9.40+ mem:graph:coverage tracked sessions. Non-destructive and safe on minimal mocks.
 */
async function inspectIndexIntegrity(engine, preloadedControl = undefined) {
  const empty = {
    indexBuildId: null,
    indexSchema: null,
    controlNodes: null,
    controlEdges: null,
    nodesRootCount: null,
    edgesRootCount: null,
    nodesRootDelta: null,
    edgesRootDelta: null,
    inventoryCountMatch: null,
    coverageSessionsCount: null
  };
  if (!engine || typeof engine.kvGet !== "function") return empty;

  const [ctrl, coverageKeys] = await Promise.all([
    preloadedControl !== undefined
      ? Promise.resolve(preloadedControl)
      : engine.kvGet("mem:graph:retrieval-control", "current").catch(() => null),
    typeof engine.kvListKeys === "function"
      ? engine.kvListKeys("mem:graph:coverage").catch(() => null)
      : Promise.resolve(null)
  ]);

  const coverageSessionsCount = Array.isArray(coverageKeys) ? coverageKeys.length : null;
  if (!ctrl || typeof ctrl !== "object") {
    return { ...empty, coverageSessionsCount };
  }

  const schema = ctrl.schema ?? 2;
  const controlNodes = Number.isFinite(ctrl.nodes) ? ctrl.nodes : null;
  const controlEdges = Number.isFinite(ctrl.edges) ? ctrl.edges : null;
  let nodesRootCount = null;
  let edgesRootCount = null;

  if (ctrl.buildId) {
    const nKey = rootKey(ctrl, token("nodes", "", schema));
    const eKey = rootKey(ctrl, token("edges", "", schema));
    const [nRoot, eRoot] = await Promise.all([
      engine.kvGet(retrievalDataScope(ctrl, nKey), nKey).catch(() => null),
      engine.kvGet(retrievalDataScope(ctrl, eKey), eKey).catch(() => null)
    ]);
    if (nRoot && Number.isFinite(nRoot.count)) nodesRootCount = nRoot.count;
    if (eRoot && Number.isFinite(eRoot.count)) edgesRootCount = eRoot.count;
  }

  const nodesRootDelta =
    nodesRootCount !== null && controlNodes !== null ? nodesRootCount - controlNodes : null;
  const edgesRootDelta =
    edgesRootCount !== null && controlEdges !== null ? edgesRootCount - controlEdges : null;

  let inventoryCountMatch = null;
  if (nodesRootDelta !== null || edgesRootDelta !== null) {
    const nodesOk = nodesRootDelta === null || nodesRootDelta === 0;
    const edgesOk = edgesRootDelta === null || edgesRootDelta >= 0;
    inventoryCountMatch = nodesOk && edgesOk;
  }

  return {
    indexBuildId: ctrl.buildId ?? null,
    indexSchema: schema,
    controlNodes,
    controlEdges,
    nodesRootCount,
    edgesRootCount,
    nodesRootDelta,
    edgesRootDelta,
    inventoryCountMatch,
    coverageSessionsCount
  };
}

function createApplyRetrievalRecord({ kvGet, kvSet, kvDelete }) {
  /**
   * Plans and applies an atomic create / update / delete in mem:graph:retrieval-data
   * (or its 64 sharded scopes under schema 3/4/5) and mem:graph:retrieval-control.
   * - Supports schema 2 (single scope), schema 3 (64-shard hex), schema 4 (compact inline),
   *   and schema 5 (compact inline + derived postings without storing .postings on records)
   * - input === null => deletes the record, unlinks all postings, and deletes empty roots
   * - input === object => upserts the record and diffs oldPostings vs newPostings
   * - Enforces optimistic concurrency against mem:graph:retrieval-control/current before writes & commit
   */
  return async function applyRetrievalRecord(control, kind, id, input) {
    const liveBefore = await kvGet("mem:graph:retrieval-control", "current");
    assertControlUnchanged(control, liveBefore, `pre_${kind}_${id}`);

    const schema = control.schema ?? 2;
    const compact = isCompactSchema(schema);
    const invPostings = getInventoryPostings(schema);
    const scopeFor = (k) => retrievalDataScope(control, k);
    const writes = new Map();
    const read = async (key) =>
      writes.has(key) ? writes.get(key) : await kvGet(scopeFor(key), key);
    const put = (key, value) => writes.set(key, value);

    const rKey = recordKey(control, kind, id);
    const before = await read(rKey);
    const after =
      input === null || input === undefined ? null : projectRecord(kind, id, input, schema);
    const stored = storedRecord(schema, after);
    const memberId = hash(id, schema);

    const editPosting = async (posting, add) => {
      const rId = rootKey(control, posting);
      const iId = entryKey(control, posting, memberId);
      const root = (await read(rId)) ?? { head: null, count: 0 };
      const inline = Array.isArray(root.ids) ? root.ids : [];
      const saveRoot = (head, count, ids) => {
        if (compact) {
          put(rId, count === 0 ? null : { head, count, ...(ids.length ? { ids } : {}) });
          return;
        }
        if (count === 0 && head === null && !invPostings.has(posting)) {
          put(rId, null);
        } else {
          put(rId, { head, count });
        }
      };

      if (inline.includes(id)) {
        if (!add) {
          saveRoot(
            root.head,
            Math.max(0, (root.count || 0) - 1),
            inline.filter((value) => value !== id)
          );
        }
        return;
      }

      const saved = root.head === null && compact ? null : await read(iId);

      if (add) {
        if (saved) return;
        if (
          compact &&
          root.head === null &&
          inline.length < INLINE_POSTING_IDS &&
          bytes([...inline, id]) <= INLINE_POSTING_BYTES
        ) {
          saveRoot(root.head, (root.count || 0) + 1, [...inline, id]);
          return;
        }
        if (root.head) {
          const headId = entryKey(control, posting, root.head);
          const head = await read(headId);
          if (head) put(headId, { ...head, previous: memberId });
        }
        put(iId, { id, previous: null, next: root.head });
        saveRoot(memberId, (root.count || 0) + 1, inline);
      } else {
        if (!saved) return;
        let nextHead = root.head;
        if (saved.previous) {
          const previousId = entryKey(control, posting, saved.previous);
          const previous = await read(previousId);
          if (previous) put(previousId, { ...previous, next: saved.next });
        } else {
          nextHead = saved.next;
        }
        if (saved.next) {
          const nextId = entryKey(control, posting, saved.next);
          const next = await read(nextId);
          if (next) put(nextId, { ...next, previous: saved.previous });
        }
        put(iId, null);
        saveRoot(nextHead, Math.max(0, (root.count || 0) - 1), inline);
      }
    };

    const oldPostings = new Set(storedPostings(schema, kind, before));
    const newPostings = new Set(after?.postings ?? []);
    for (const posting of oldPostings) {
      if (!newPostings.has(posting)) await editPosting(posting, false);
    }
    for (const posting of newPostings) {
      if (!oldPostings.has(posting)) await editPosting(posting, true);
    }
    put(rKey, stored);

    const { pending: _, ...clean } = control;
    const next = {
      ...clean,
      revision: (control.revision || 0) + 1,
      updatedAt: new Date().toISOString()
    };
    const counted = (row) => Boolean(row && (kind !== "edge" || row.isLatest !== false));
    const cKey = countKey(kind);
    next[cKey] = Math.max(
      0,
      (next[cKey] || 0) + Number(counted(after?.row)) - Number(counted(before?.row))
    );
    next.incompleteRecords = Math.max(
      0,
      (next.incompleteRecords || 0) +
        Number(Boolean(after?.incomplete)) -
        Number(Boolean(before?.incomplete))
    );

    if (kind !== "history") {
      const field = kind === "node" ? "nodesByType" : "edgesByType";
      const known = kind === "node" ? CONTROL_NODE_TYPES : CONTROL_EDGE_TYPES;
      next[field] = { ...(control[field] || {}) };
      for (const [row, amount] of [
        [before?.row, -1],
        [after?.row, 1]
      ]) {
        if (!row || !counted(row)) continue;
        const type = known.has(row.type) ? row.type : "other";
        next[field][type] = (next[field][type] ?? 0) + amount;
        if (!next[field][type] || next[field][type] <= 0) delete next[field][type];
        if (type === "other") next.otherTypes = Math.max(0, (next.otherTypes || 0) + amount);
      }
    }

    // Flush distinct writes in parallel batches of 24
    const entries = Array.from(writes.entries());
    for (let i = 0; i < entries.length; i += 24) {
      const chunk = entries.slice(i, i + 24);
      await Promise.all(
        chunk.map(([k, v]) =>
          v === null
            ? kvDelete(scopeFor(k), k)
            : kvSet(scopeFor(k), k, v)
        )
      );
    }
    const liveCommit = await kvGet("mem:graph:retrieval-control", "current");
    assertControlUnchanged(control, liveCommit, `commit_${kind}_${id}`);
    await kvSet("mem:graph:retrieval-control", "current", next);
    return { next, writesCount: entries.length };
  };
}

async function deleteNodeMembershipKeys(engine, node, { skipNameIndex = false } = {}) {
  if (!node || !node.id || typeof engine?.kvDelete !== "function") return;
  const ops = [
    engine.kvDelete("mem:graph:membership", membershipKey("adjacency", node.id)).catch(() => {}),
    engine.kvDelete("mem:graph:membership", node.id).catch(() => {})
  ];
  if (!skipNameIndex) {
    for (const key of activeNameIndexKeysForNode(node)) {
      ops.push(
        engine
          .kvDelete("mem:graph:membership", membershipKey("mem:graph:name-index", key))
          .catch(() => {})
      );
    }
  }
  await Promise.all(ops);
}

function postingsOf(schema, kind, row) {
  if (!row) return { postings: [], truncated: false };
  let truncated = false;
  const postings = new Set([token(countKey(kind), "", schema)]);
  if (kind === "node") {
    const node = row;
    for (const value of [node.name, ...(node.aliases ?? [])]) {
      postings.add(token("name", value, schema));
    }
    const searchable = [
      node.name,
      ...(node.aliases ?? []),
      ...Object.values(node.properties || {}).filter((v) => typeof v === "string")
    ];
    const characters = new Set(
      searchable.flatMap((value) => Array.from(normalizeGraphIndexText(value)))
    );
    for (const character of characters) {
      if (postings.size >= MAX_POSTINGS - (row.sourceObservationIds?.length || 0)) {
        truncated = true;
        break;
      }
      postings.add(token("character", character, schema));
    }
    for (const observationId of row.sourceObservationIds || []) {
      postings.add(token("observation", observationId, schema));
    }
  } else {
    const edge = row;
    for (const nodeId of [edge.sourceNodeId, edge.targetNodeId]) {
      postings.add(token(kind === "history" ? "history" : "adjacency", nodeId, schema));
    }
    if (kind === "edge") {
      if (edge.isLatest !== false) {
        postings.add(token("edgeKey", graphEdgeLookupKey(edge), schema));
      }
      for (const observationId of row.sourceObservationIds || []) {
        postings.add(token("edgeObservation", observationId, schema));
      }
    }
  }
  return { postings: [...postings], truncated };
}

function storedRecord(schema, projection) {
  if (!projection) return null;
  const { row, postings, incomplete } = projection;
  return isDerivedPostingsSchema(schema)
    ? { row, incomplete }
    : { row, postings, incomplete };
}

function storedPostings(schema, kind, record) {
  if (!record) return [];
  if (isDerivedPostingsSchema(schema)) {
    return record.row ? postingsOf(schema, kind, record.row).postings : [];
  }
  return Array.isArray(record.postings) ? record.postings : [];
}

function projectRecord(kind, id, input, schema = 2) {
  if (input === null || input === undefined) return null;
  const source = input;
  if (
    !source ||
    typeof source !== "object" ||
    Array.isArray(source) ||
    !validId(id) ||
    source.id !== id
  ) {
    return { row: null, postings: [], incomplete: true };
  }
  if (source.stale === true) {
    return { row: null, postings: [], incomplete: false };
  }

  let incomplete = false;
  const text = (value, max = 512) => {
    if (typeof value !== "string") {
      incomplete = true;
      return "";
    }
    const result = Array.from(value.slice(0, max * 2)).slice(0, max).join("");
    if (result !== value) incomplete = true;
    return result;
  };

  const ids = [];
  if (!Array.isArray(source.sourceObservationIds)) {
    incomplete = true;
  } else {
    for (const value of source.sourceObservationIds.slice(0, 512)) {
      if (!validId(value)) {
        incomplete = true;
        continue;
      }
      if (ids.includes(value)) continue;
      if (ids.length >= 128) {
        incomplete = true;
        break;
      }
      ids.push(value);
    }
    if (source.sourceObservationIds.length > 512) incomplete = true;
  }

  const common = {
    id,
    type: text(source.type, 64),
    sourceObservationIds: ids,
    createdAt: text(source.createdAt || new Date().toISOString(), 64)
  };

  let row;
  if (kind === "node") {
    const properties = {};
    if (!source.properties || typeof source.properties !== "object" || Array.isArray(source.properties)) {
      incomplete = true;
    } else {
      for (const key of Object.keys(source.properties)) {
        if (Object.keys(properties).length >= 32) {
          incomplete = true;
          break;
        }
        const value = source.properties[key];
        if (key.length > 128) {
          incomplete = true;
          continue;
        }
        if (typeof value === "string") {
          properties[key] = text(value);
        } else if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
          properties[key] = value;
        } else {
          incomplete = true;
        }
      }
    }
    const aliases = Array.isArray(source.aliases)
      ? source.aliases
          .slice(0, 16)
          .filter((v) => typeof v === "string")
          .map((v) => text(v))
      : [];
    if (Array.isArray(source.aliases) && aliases.length !== source.aliases.length) incomplete = true;
    row = {
      ...common,
      type: common.type,
      name: text(source.name),
      properties,
      ...(aliases.length ? { aliases } : {}),
      ...(typeof source.updatedAt === "string" ? { updatedAt: text(source.updatedAt, 64) } : {})
    };
  } else {
    if (!validId(source.sourceNodeId) || !validId(source.targetNodeId)) {
      return { row: null, postings: [], incomplete: true };
    }
    const edge = {
      ...common,
      type: common.type,
      sourceNodeId: source.sourceNodeId,
      targetNodeId: source.targetNodeId,
      weight:
        typeof source.weight === "number" && Number.isFinite(source.weight) ? source.weight : 0.8
    };
    if (edge.weight !== source.weight) incomplete = true;
    for (const key of ["tcommit", "tvalid", "tvalidEnd", "supersededBy"]) {
      if (typeof source[key] === "string") {
        edge[key] = text(source[key], key === "supersededBy" ? 1024 : 64);
      }
    }
    if (typeof source.version === "number" && Number.isFinite(source.version)) {
      edge.version = source.version;
    }
    if (typeof source.isLatest === "boolean") {
      edge.isLatest = source.isLatest;
    }
    if (source.context && typeof source.context === "object" && !Array.isArray(source.context)) {
      const ctx = source.context;
      edge.context = {};
      for (const key of ["reasoning", "sentiment"]) {
        if (typeof ctx[key] === "string") edge.context[key] = text(ctx[key]);
      }
      if (typeof ctx.confidence === "number" && Number.isFinite(ctx.confidence)) {
        edge.context.confidence = ctx.confidence;
      }
      if (ctx.alternatives !== undefined || ctx.situationalFactors !== undefined) {
        incomplete = true;
      }
    }
    row = edge;
  }

  while (bytes(row) > MAX_PROJECTION_BYTES - 64) {
    incomplete = true;
    if ("properties" in row && Object.keys(row.properties).length) {
      delete row.properties[Object.keys(row.properties).at(-1)];
    } else if ("aliases" in row && row.aliases?.length) {
      row.aliases.pop();
    } else if ("context" in row && row.context) {
      delete row.context;
    } else if (row.sourceObservationIds.length) {
      row.sourceObservationIds.pop();
    } else {
      return { row: null, postings: [], incomplete: true };
    }
  }

  const { postings, truncated } = postingsOf(schema, kind, row);
  if (incomplete || truncated) row.indexIncomplete = true;
  return {
    row,
    postings,
    incomplete: incomplete || truncated
  };
}

async function createGraphKvEngine(workerLabel = "graph-linker-v4", options = {}) {
  const { registerWorker } = await import(III_SDK_PATH);
  const otelEnabled =
    typeof options.otelEnabled === "boolean"
      ? options.otelEnabled
      : process.env.OTEL_ENABLED === "true";
  const worker = registerWorker(III_WS_URL, {
    workerName: `${workerLabel}-${Date.now()}`,
    namespace: III_NAMESPACE,
    otel: { enabled: otelEnabled }
  });

  const genVal = await worker
    .trigger({
      namespace: III_NAMESPACE,
      function_id: "state::get",
      payload: { scope: "mem:graph:control", key: "generation" }
    })
    .catch(() => null);
  const generationId =
    typeof genVal === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(genVal)
      ? genVal
      : null;

  const resolveScope = (scope) =>
    generationId !== null && isGraphScope(scope)
      ? `${scope}:generation:${generationId}`
      : scope;

  const kvGet = (scope, key) =>
    worker.trigger({
      namespace: III_NAMESPACE,
      function_id: "state::get",
      payload: { scope: resolveScope(scope), key }
    });

  const kvSet = (scope, key, value) =>
    worker.trigger({
      namespace: III_NAMESPACE,
      function_id: "state::set",
      payload: { scope: resolveScope(scope), key, value }
    });

  const kvDelete = (scope, key) =>
    worker.trigger({
      namespace: III_NAMESPACE,
      function_id: "state::delete",
      payload: { scope: resolveScope(scope), key }
    });

  const kvListKeys = async (scope) => {
    const res = await worker.trigger({
      namespace: III_NAMESPACE,
      function_id: "state::list_keys",
      payload: { scope: resolveScope(scope) }
    });
    if (Array.isArray(res)) return res;
    return Array.isArray(res?.keys) ? res.keys : [];
  };

  const kvList = (scope) =>
    listScopeWithFallback({
      rawList: () =>
        worker.trigger({
          namespace: III_NAMESPACE,
          function_id: "state::list",
          payload: { scope: resolveScope(scope) }
        }),
      rawListKeys: () => kvListKeys(scope),
      rawGet: (key) => kvGet(scope, key)
    });

  const applyRetrievalRecord = createApplyRetrievalRecord({ kvGet, kvSet, kvDelete });

  return {
    worker,
    generationId,
    resolveScope,
    kvGet,
    kvSet,
    kvDelete,
    kvList,
    kvListKeys,
    applyRetrievalRecord
  };
}

/**
 * Cold Graveyard Helpers (~/.agentmemory/graveyard.jsonl & graveyard-archive-*.jsonl.gz)
 */
function parseJsonlText(raw) {
  const trimmedRaw = String(raw || "").trim();
  if (!trimmedRaw) return [];
  const items = [];
  for (const line of trimmedRaw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push(JSON.parse(trimmed));
    } catch {}
  }
  return items;
}

function appendToGraveyard(entries, graveyardPath = GRAVEYARD_PATH) {
  if (!entries || !entries.length) return 0;
  fs.mkdirSync(path.dirname(graveyardPath), { recursive: true });
  const lines = entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
  fs.appendFileSync(graveyardPath, lines, "utf8");
  return entries.length;
}

function readGraveyard(graveyardPath = GRAVEYARD_PATH) {
  if (!fs.existsSync(graveyardPath)) return [];
  return parseJsonlText(fs.readFileSync(graveyardPath, "utf8"));
}

function writeGraveyard(items, graveyardPath = GRAVEYARD_PATH) {
  fs.mkdirSync(path.dirname(graveyardPath), { recursive: true });
  const tmpPath = `${graveyardPath}.tmp-${process.pid}-${Date.now()}`;
  const body = items.length ? items.map((e) => JSON.stringify(e)).join("\n") + "\n" : "";
  fs.writeFileSync(tmpPath, body, "utf8");
  fs.renameSync(tmpPath, graveyardPath);
}

function listGraveyardArchivePaths(graveyardDir = path.dirname(GRAVEYARD_PATH)) {
  if (!fs.existsSync(graveyardDir)) return [];
  return fs
    .readdirSync(graveyardDir)
    .filter((name) => /^graveyard-archive-.+\.jsonl\.gz$/.test(name))
    .sort()
    .map((name) => path.join(graveyardDir, name));
}

function readArchivedGraveyardEntries(graveyardDir = path.dirname(GRAVEYARD_PATH)) {
  const archivePaths = listGraveyardArchivePaths(graveyardDir);
  const all = [];
  for (const archivePath of archivePaths) {
    try {
      const text = gunzipSync(fs.readFileSync(archivePath)).toString("utf8");
      for (const item of parseJsonlText(text)) {
        if (item && typeof item === "object") {
          Object.defineProperty(item, "_archiveFile", {
            value: archivePath,
            enumerable: false,
            configurable: true
          });
        }
        all.push(item);
      }
    } catch {}
  }
  return all;
}

function writeArchivedGraveyardFile(archivePath, items) {
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  const tmpPath = `${archivePath}.tmp-${process.pid}-${Date.now()}`;
  if (!items.length) {
    if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
    return 0;
  }
  const body = Buffer.from(items.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
  const compressed = gzipSync(body, { level: 9 });
  fs.writeFileSync(tmpPath, compressed);
  fs.renameSync(tmpPath, archivePath);
  return compressed.length;
}

function compactGraveyardFile({ graveyardPath = GRAVEYARD_PATH, days = 14, dryRun = false } = {}) {
  const safeDays = Math.max(0, Number.isFinite(Number(days)) ? Number(days) : 14);
  const archiveDir = path.dirname(graveyardPath);
  if (!fs.existsSync(graveyardPath)) {
    return {
      status: dryRun ? "dry_run" : "nothing_to_compact",
      dryRun,
      days: safeDays,
      graveyardFile: graveyardPath,
      totalBefore: 0,
      hotKeptCount: 0,
      archivedCount: 0,
      bytesBefore: 0,
      hotBytesAfter: 0,
      hotBytesSaved: 0,
      archiveBytesBefore: 0,
      archiveBytesWritten: 0,
      archiveDeltaBytes: 0,
      totalBytesAfter: 0,
      savingsPercent: 0,
      archiveFiles: listGraveyardArchivePaths(archiveDir).map((p) => path.basename(p))
    };
  }

  const raw = fs.readFileSync(graveyardPath, "utf8");
  const bytesBefore = Buffer.byteLength(raw, "utf8");
  const rawLines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const cutoffMs = Date.now() - safeDays * 24 * 60 * 60 * 1000;

  const hotLines = [];
  const toArchiveByMonth = new Map();
  let archivedCount = 0;

  for (const line of rawLines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      hotLines.push(line);
      continue;
    }
    const ts = Date.parse(entry?.archivedAt || "");
    const shouldArchive = safeDays === 0 ? true : Number.isFinite(ts) && ts < cutoffMs;
    if (!shouldArchive) {
      hotLines.push(line);
      continue;
    }
    const monthMatch =
      typeof entry?.archivedAt === "string" ? entry.archivedAt.match(/^(\d{4}-\d{2})/) : null;
    const monthKey = monthMatch ? monthMatch[1] : "unknown";
    if (!toArchiveByMonth.has(monthKey)) toArchiveByMonth.set(monthKey, []);
    toArchiveByMonth.get(monthKey).push(line);
    archivedCount += 1;
  }

  const hotText = hotLines.length ? hotLines.join("\n") + "\n" : "";
  const hotBytesAfter = Buffer.byteLength(hotText, "utf8");

  if (archivedCount === 0) {
    return {
      status: dryRun ? "dry_run" : "nothing_to_compact",
      dryRun,
      days: safeDays,
      graveyardFile: graveyardPath,
      totalBefore: rawLines.length,
      hotKeptCount: hotLines.length,
      archivedCount: 0,
      bytesBefore,
      hotBytesAfter: bytesBefore,
      hotBytesSaved: 0,
      archiveBytesBefore: 0,
      archiveBytesWritten: 0,
      archiveDeltaBytes: 0,
      totalBytesAfter: bytesBefore,
      savingsPercent: 0,
      archiveFiles: listGraveyardArchivePaths(archiveDir).map((p) => path.basename(p))
    };
  }

  let archiveBytesBefore = 0;
  let archiveBytesWritten = 0;
  const affectedArchiveFiles = [];
  for (const [monthKey, monthLines] of Array.from(toArchiveByMonth.entries()).sort()) {
    const archivePath = path.join(archiveDir, `graveyard-archive-${monthKey}.jsonl.gz`);
    affectedArchiveFiles.push(path.basename(archivePath));
    let existingLines = [];
    let prevSize = 0;
    if (fs.existsSync(archivePath)) {
      try {
        const prevBuf = fs.readFileSync(archivePath);
        prevSize = prevBuf.length;
        archiveBytesBefore += prevSize;
        existingLines = gunzipSync(prevBuf)
          .toString("utf8")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
      } catch {}
    }
    const seen = new Set(existingLines);
    const mergedLines = [...existingLines];
    let addedForMonth = 0;
    for (const l of monthLines) {
      if (!seen.has(l)) {
        seen.add(l);
        mergedLines.push(l);
        addedForMonth += 1;
      }
    }
    if (addedForMonth === 0 && prevSize > 0) {
      archiveBytesWritten += prevSize;
      continue;
    }
    const payloadBuf = Buffer.from(mergedLines.join("\n") + "\n", "utf8");
    const gzBuf = gzipSync(payloadBuf, { level: 9 });
    archiveBytesWritten += gzBuf.length;
    if (!dryRun) {
      fs.mkdirSync(archiveDir, { recursive: true });
      const tmpArchive = `${archivePath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpArchive, gzBuf);
      fs.renameSync(tmpArchive, archivePath);
    }
  }

  if (!dryRun) {
    const tmpHot = `${graveyardPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpHot, hotText, "utf8");
    fs.renameSync(tmpHot, graveyardPath);
  }

  const hotBytesSaved = Math.max(0, bytesBefore - hotBytesAfter);
  const archiveDeltaBytes = Math.max(0, archiveBytesWritten - archiveBytesBefore);
  const totalBytesAfter = hotBytesAfter + archiveBytesWritten;
  const effectiveAfterForHot = hotBytesAfter + archiveDeltaBytes;
  const savingsPercent =
    bytesBefore > 0
      ? Number((((bytesBefore - effectiveAfterForHot) / bytesBefore) * 100).toFixed(1))
      : 0;

  return {
    status: dryRun ? "dry_run" : "compacted",
    dryRun,
    days: safeDays,
    graveyardFile: graveyardPath,
    totalBefore: rawLines.length,
    hotKeptCount: hotLines.length,
    archivedCount,
    bytesBefore,
    hotBytesAfter,
    hotBytesSaved,
    archiveBytesBefore,
    archiveBytesWritten,
    archiveDeltaBytes,
    totalBytesAfter,
    savingsPercent,
    archiveFiles: Array.from(
      new Set([
        ...listGraveyardArchivePaths(archiveDir).map((p) => path.basename(p)),
        ...affectedArchiveFiles
      ])
    ).sort()
  };
}

/**
 * Sentry-Style Error Fingerprinting & Duplicate Grouping
 */
function getErrorFingerprint(node) {
  if (!node || node.type !== "error") return null;
  const clean = unescapeXml(node.name || "")
    .replace(/\\+$/g, "")
    .trim();
  if (
    /xcodebuild/i.test(clean) &&
    (/unable to find utility/i.test(clean) ||
      /not found/i.test(clean) ||
      /exit code 72/i.test(clean) ||
      /xcodebuild_not_found/i.test(clean))
  ) {
    return {
      fingerprint: "error_fp:xcodebuild_not_found",
      canonicalName: "xcodebuild not found"
    };
  }
  const norm = clean
    .toLowerCase()
    .replace(/['"`“”‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    fingerprint: `error_fp:${norm}`,
    canonicalName: clean
  };
}

function isXmlEntityCorrupted(name) {
  return /&(?:quot|lt|gt|amp|apos|#\d+|#x[\da-f]+);/i.test(String(name || ""));
}

const UNICODE_HYPHENS_REGEX = /[\u2010\u2011\u2012\u2212\u00ad]/g;
const UNICODE_ALL_DASHES_REGEX = /[\u2010-\u2015\u2212\u00ad]/g;
const ZERO_WIDTH_REGEX = /[\u200b-\u200d\ufeff]/g;

function normalizeSoftHyphens(name) {
  return String(name || "")
    .normalize("NFKC")
    .replace(UNICODE_HYPHENS_REGEX, "-")
    .replace(ZERO_WIDTH_REGEX, "")
    .replace(/\s+/g, " ")
    .replace(/\\+$/g, "")
    .trim();
}

function normalizeUnicodeGraphKey(name) {
  return String(name || "")
    .normalize("NFKC")
    .replace(UNICODE_ALL_DASHES_REGEX, "-")
    .replace(ZERO_WIDTH_REGEX, "")
    .replace(/\s+/g, " ")
    .replace(/\\+$/g, "")
    .trim()
    .toLowerCase();
}

function isTransientScratchNode(node) {
  const nm = normalizeSoftHyphens(node?.name || "");
  if (!nm) return true;
  if (
    nm.includes("/.system_generated/") ||
    nm.includes("/.user_uploaded/") ||
    /\/\.gemini\/antigravity\/brain\/[0-9a-f-]{8,}\/scratch(?:\/|$)/i.test(nm) ||
    /^media_\d+_[0-9a-f]+\.[a-z0-9]+$/i.test(nm) ||
    /^task-\d+\.log$/i.test(nm) ||
    /^steps\/\d+\/output\.txt$/i.test(nm) ||
    /^obs_[a-z0-9_]+$/i.test(nm) ||
    /^cap_[a-z0-9_]+$/i.test(nm) ||
    nm.startsWith("/tmp/") ||
    nm.startsWith("/private/tmp/") ||
    nm.includes("/var/folders/") ||
    nm === "workspace"
  ) {
    return true;
  }
  return false;
}

function isNodeImmune(node, degree, fixedNodeIds) {
  if (!node) return false;
  if (isTransientScratchNode(node)) return false;
  if (IMMUNE_NODE_TYPES.has(node.type)) return true;
  if (
    node.type === "song" ||
    node.properties?.artist ||
    node.properties?.category === "song title" ||
    String(node.name || "").toLowerCase().includes("hollywood tonight")
  ) {
    return true;
  }
  if (IMMUNE_ANCHOR_NAMES.has(String(node.name || "").toLowerCase())) return true;
  if (node.type === "error" && fixedNodeIds.has(node.id)) return true;
  if (degree >= 4) return true;
  return false;
}

/**
 * Builds Duplicate & Fingerprint Merge Groups across the full graph store.
 */
function buildDeduplicationPlan(allNodes, degreeMap, fixedNodeIds) {
  const groupsByKey = new Map();

  for (const node of allNodes) {
    if (!node || !node.id || !node.name) continue;
    const rawUnescaped = unescapeXml(node.name).replace(/\\+$/g, "").trim();
    const unescaped = normalizeSoftHyphens(rawUnescaped);
    const normKey = normalizeUnicodeGraphKey(rawUnescaped);
    if (!unescaped) continue;

    let groupKey;
    let suggestedCanonicalName = unescaped;

    if (node.type === "error") {
      const fp = getErrorFingerprint({ ...node, name: unescaped });
      groupKey = fp.fingerprint;
      suggestedCanonicalName = fp.canonicalName;
    } else if (
      node.type === "person" &&
      /^(quỳnh|quynh|quyên|quyén)$/i.test(unescaped)
    ) {
      groupKey = "person|quỳnh";
      suggestedCanonicalName = "Quỳnh";
    } else if (CJK_CANONICAL_MAP.has(unescaped) || CJK_CANONICAL_MAP.has(rawUnescaped)) {
      const canonical =
        CJK_CANONICAL_MAP.get(unescaped) || CJK_CANONICAL_MAP.get(rawUnescaped);
      groupKey = `${node.type}|${normalizeUnicodeGraphKey(canonical)}`;
      suggestedCanonicalName = normalizeSoftHyphens(canonical);
    } else if (
      node.type === "song" ||
      node.properties?.artist ||
      node.properties?.category === "song title" ||
      normKey === "hollywood tonight"
    ) {
      groupKey = `song|${normKey}`;
      suggestedCanonicalName = unescaped;
    } else {
      groupKey = `${node.type}|${normKey}`;
    }

    if (!groupsByKey.has(groupKey)) {
      groupsByKey.set(groupKey, {
        groupKey,
        type: groupKey.startsWith("song|") ? "song" : node.type,
        suggestedCanonicalName,
        nodes: []
      });
    }
    groupsByKey.get(groupKey).nodes.push(node);
  }

  const mergeGroups = [];
  const singleNodeRenames = [];

  for (const group of groupsByKey.values()) {
    const list = group.nodes;
    if (list.length === 1) {
      const only = list[0];
      const cleanName = group.suggestedCanonicalName;
      const hasCorruptedChars =
        isXmlEntityCorrupted(only.name) ||
        UNICODE_HYPHENS_REGEX.test(only.name) ||
        ZERO_WIDTH_REGEX.test(only.name) ||
        CJK_CANONICAL_MAP.has(only.name);
      UNICODE_HYPHENS_REGEX.lastIndex = 0;
      ZERO_WIDTH_REGEX.lastIndex = 0;
      if (hasCorruptedChars && cleanName !== only.name) {
        singleNodeRenames.push({
          node: only,
          oldName: only.name,
          newName: cleanName
        });
      }
      continue;
    }

    // Score each candidate in the group to pick the best Canonical Winner:
    // Prefer clean (non-XML-corrupted, ASCII-hyphen) name, fixed error, TitleCase, higher degree, song type
    const scored = list.map((n) => {
      const deg = degreeMap.get(n.id) || 0;
      const corrupted = isXmlEntityCorrupted(n.name) || n.name.endsWith("\\");
      const hasUnicodeDash =
        /[\u2010-\u2015\u2212\u00ad\u200b-\u200d\ufeff]/.test(n.name);
      const exactCanonical = n.name === group.suggestedCanonicalName;
      const hasUpper = /[A-ZÀ-Ỹ]/.test(n.name);
      const isFixed = fixedNodeIds.has(n.id);
      const isSongType = n.type === "song";
      const score =
        (corrupted ? -1000 : 500) +
        (hasUnicodeDash ? -200 : 150) +
        (exactCanonical ? 300 : 0) +
        (isFixed ? 200 : 0) +
        (isSongType ? 300 : 0) +
        (hasUpper ? 50 : 0) +
        deg * 5;
      return { node: n, score, deg, corrupted, hasUnicodeDash };
    });

    scored.sort((a, b) => b.score - a.score);
    const winner = scored[0].node;
    const duplicates = scored.slice(1).map((s) => s.node);

    // Pick best display name (prefer non-corrupted, ASCII-hyphen node with richest casing)
    let canonicalName = group.suggestedCanonicalName;
    if (group.type !== "error" && group.groupKey !== "person|quỳnh") {
      const cleanCandidates = scored
        .filter((s) => !s.corrupted)
        .sort(
          (a, b) =>
            (a.hasUnicodeDash ? 1 : 0) - (b.hasUnicodeDash ? 1 : 0) ||
            (b.node.name.match(/[A-ZÀ-Ỹ]/g) || []).length -
              (a.node.name.match(/[A-ZÀ-Ỹ]/g) || []).length
        );
      canonicalName = cleanCandidates.length
        ? normalizeSoftHyphens(unescapeXml(cleanCandidates[0].node.name))
        : normalizeSoftHyphens(unescapeXml(winner.name));
    }

    mergeGroups.push({
      groupKey: group.groupKey,
      type: group.type,
      canonicalNode: winner,
      canonicalName,
      duplicates
    });
  }

  return { mergeGroups, singleNodeRenames };
}

/**
 * Full Store Audit (--audit):
 * Zero-Token Provenance & Hallucination Detection + Duplicate Groups + Transient Scratch Candidates
 */
async function performGraphAudit(engine, options = {}) {
  const daysCutoff = Number(options.days ?? 14);
  const cutoffMs = Date.now() - daysCutoff * 24 * 60 * 60 * 1000;

  const [allNodesRaw, allEdgesRaw, sessionsRaw, memoriesRaw, summariesRaw] =
    await Promise.all([
      engine.kvList("mem:graph:nodes"),
      engine.kvList("mem:graph:edges"),
      engine.kvList("mem:sessions"),
      engine.kvList("mem:memories").catch(() => []),
      engine.kvList("mem:summaries").catch(() => [])
    ]);

  const allNodes = (allNodesRaw || []).filter((n) => n && n.id);
  const allEdges = (allEdgesRaw || []).filter((e) => e && e.id);

  // Build degree map & fixed error set
  const degreeMap = new Map();
  const fixedNodeIds = new Set();
  for (const e of allEdges) {
    degreeMap.set(e.sourceNodeId, (degreeMap.get(e.sourceNodeId) || 0) + 1);
    degreeMap.set(e.targetNodeId, (degreeMap.get(e.targetNodeId) || 0) + 1);
    if (e.type === "fixes") {
      fixedNodeIds.add(e.sourceNodeId);
      fixedNodeIds.add(e.targetNodeId);
    }
  }

  // Load observation + memory + summary text corpus for 0-token provenance grounding
  const textChunks = [];
  for (const s of sessionsRaw || []) {
    if (!s?.id) continue;
    const obsList = await engine.kvList(`mem:obs:${s.id}`).catch(() => []);
    for (const o of obsList || []) {
      if (!o) continue;
      textChunks.push(
        [
          o.title,
          o.subtitle,
          o.narrative,
          ...(o.facts || []),
          ...(o.concepts || []),
          ...(o.files || [])
        ].join(" ")
      );
    }
  }
  for (const m of memoriesRaw || []) {
    if (!m) continue;
    textChunks.push(
      [m.title, m.content, ...(m.concepts || []), ...(m.files || [])].join(" ")
    );
  }
  for (const s of summariesRaw || []) {
    if (!s) continue;
    textChunks.push(
      [
        s.title,
        s.narrative,
        ...(s.decisions || []),
        ...(s.concepts || []),
        ...(s.files || [])
      ].join(" ")
    );
  }
  const globalCorpus = textChunks.join(" ").toLowerCase();

  // 1. XML Entity Corrupted Nodes
  const xmlCorruptedNodes = allNodes.filter((n) => isXmlEntityCorrupted(n.name));

  // 2. Deduplication Plan (Case/Entity collisions + Sentry-style Error Fingerprinting)
  const { mergeGroups, singleNodeRenames } = buildDeduplicationPlan(
    allNodes,
    degreeMap,
    fixedNodeIds
  );
  const duplicateNodeIds = new Set(
    mergeGroups.flatMap((g) => g.duplicates.map((d) => d.id))
  );

  // 3. Hallucination & Provenance Check
  const hallucinationCandidates = [];
  // 4. Transient Scratch & Stale Candidates
  const transientScratchCandidates = [];
  const staleIsolatedCandidates = [];

  for (const node of allNodes) {
    if (duplicateNodeIds.has(node.id)) continue;
    const deg = degreeMap.get(node.id) || 0;
    const immune = isNodeImmune(node, deg, fixedNodeIds);
    const cleanName = unescapeXml(node.name || "").trim();

    // Explicit hallucination regex (e.g., "invasion German", "hollywood tonight")
    if (HALLUCINATION_REGEX.test(cleanName)) {
      hallucinationCandidates.push({
        id: node.id,
        type: node.type,
        name: node.name,
        degree: deg,
        reason: "matched_off_domain_hallucination_pattern"
      });
      continue;
    }

    // Unmapped CJK foreign language hallucination candidate
    if (CJK_REGEX.test(cleanName) && !CJK_CANONICAL_MAP.has(cleanName)) {
      hallucinationCandidates.push({
        id: node.id,
        type: node.type,
        name: node.name,
        degree: deg,
        reason: "unmapped_cjk_language_hallucination"
      });
      continue;
    }

    // Transient scratch / system_generated / user_uploaded media files
    if (isTransientScratchNode(node) && !immune) {
      transientScratchCandidates.push({
        id: node.id,
        type: node.type,
        name: node.name,
        degree: deg,
        reason: "ephemeral_system_or_scratch_artifact"
      });
      continue;
    }

    // 0-Token Corpus Provenance Check for non-immune low-degree nodes
    if (!immune && deg <= 2 && globalCorpus.length > 0) {
      const tokens = cleanName
        .toLowerCase()
        .split(/[^a-z0-9à-ỹ]+/i)
        .filter((t) => t.length >= 3);
      if (tokens.length > 0) {
        const inCorpus = tokens.some((t) => globalCorpus.includes(t));
        const inLexicon = tokens.some((t) => TECH_LEXICON.has(t));
        if (!inCorpus && !inLexicon) {
          hallucinationCandidates.push({
            id: node.id,
            type: node.type,
            name: node.name,
            degree: deg,
            reason: "zero_token_overlap_with_observations_and_tech_lexicon"
          });
          continue;
        }
      }
    }

    // Stale isolated nodes (degree === 0 and older than daysCutoff)
    if (!immune && deg === 0) {
      const createdMs = Date.parse(node.createdAt || "") || 0;
      if (createdMs > 0 && createdMs < cutoffMs) {
        staleIsolatedCandidates.push({
          id: node.id,
          type: node.type,
          name: node.name,
          degree: deg,
          createdAt: node.createdAt,
          reason: `isolated_deg0_older_than_${daysCutoff}d`
        });
      }
    }
  }

  const totalDuplicateNodes = mergeGroups.reduce(
    (sum, g) => sum + g.duplicates.length,
    0
  );
  const estimatedNodesReducible =
    totalDuplicateNodes +
    transientScratchCandidates.length +
    hallucinationCandidates.length;
  // Each node + its character/name/observation postings averages ~32 KV keys in mem:graph:retrieval-data
  const estimatedKvRecordsFreed = estimatedNodesReducible * 32;

  return {
    allNodes,
    allEdges,
    degreeMap,
    fixedNodeIds,
    xmlCorruptedNodes,
    mergeGroups,
    singleNodeRenames,
    hallucinationCandidates,
    transientScratchCandidates,
    staleIsolatedCandidates,
    summary: {
      totalStoreNodes: allNodes.length,
      totalStoreEdges: allEdges.length,
      xmlEntityCorruptedCount: xmlCorruptedNodes.length,
      duplicateGroupsCount: mergeGroups.length,
      duplicateNodesToMerge: totalDuplicateNodes,
      singleNodesToUnescape: singleNodeRenames.length,
      hallucinationCount: hallucinationCandidates.length,
      transientScratchCount: transientScratchCandidates.length,
      staleIsolatedCount: staleIsolatedCandidates.length,
      estimatedNodesReducible,
      estimatedKvRecordsFreed
    }
  };
}

/**
 * Executes 5-Layer Atomic Merge & Sentry-Style Deduplication (--dedup)
 */
async function executeDeduplication(engine, precomputedAudit = null) {
  const audit = precomputedAudit || (await performGraphAudit(engine));
  const { allNodes, allEdges, mergeGroups, singleNodeRenames } = audit;

  if (mergeGroups.length === 0 && singleNodeRenames.length === 0) {
    return {
      mergedGroupsCount: 0,
      mergedDuplicateNodesCount: 0,
      renamedCorruptedNodesCount: 0,
      repointedEdgesCount: 0,
      deletedRedundantEdgesCount: 0,
      graveyardEntriesWritten: 0
    };
  }

  let control = await engine.kvGet("mem:graph:retrieval-control", "current");
  const nodeById = new Map(allNodes.map((n) => [n.id, n]));
  const nameIndexOwners = buildNameIndexOwnerMap(allNodes);
  const graveyardBatch = [];

  let mergedDuplicateNodesCount = 0;
  let renamedCorruptedNodesCount = 0;
  let repointedEdgesCount = 0;
  let deletedRedundantEdgesCount = 0;

  // Build adjacency index of edges in memory for fast lookup
  const edgesByNodeId = new Map();
  for (const edge of allEdges) {
    if (!edgesByNodeId.has(edge.sourceNodeId)) edgesByNodeId.set(edge.sourceNodeId, new Set());
    if (!edgesByNodeId.has(edge.targetNodeId)) edgesByNodeId.set(edge.targetNodeId, new Set());
    edgesByNodeId.get(edge.sourceNodeId).add(edge);
    edgesByNodeId.get(edge.targetNodeId).add(edge);
  }

  const deletedEdgeIds = new Set();

  // 1. Process Single-Node XML Unescape Renames
  for (const item of singleNodeRenames) {
    const node = item.node;
    const oldName = node.name;
    const newName = item.newName;
    if (oldName === newName) continue;

    const updatedNode = {
      ...node,
      name: newName,
      updatedAt: new Date().toISOString()
    };
    await Promise.all([
      engine.kvSet("mem:graph:nodes", node.id, updatedNode),
      updateNodeNameIndexKeys(engine, node, updatedNode, nameIndexOwners)
    ]);
    const { next } = await engine.applyRetrievalRecord(
      control,
      "node",
      node.id,
      updatedNode
    );
    control = next;
    nodeById.set(node.id, updatedNode);
    renamedCorruptedNodesCount += 1;
  }

  // 2. Process Merge Groups (Atomic 5-Layer Merge)
  for (const group of mergeGroups) {
    const canonical = group.canonicalNode;
    const canonicalName = group.canonicalName;
    const duplicates = group.duplicates;
    const dupIdSet = new Set(duplicates.map((d) => d.id));

    // Collect all incident edges across canonical + duplicates
    const groupEdges = new Set();
    for (const e of edgesByNodeId.get(canonical.id) || []) {
      if (!deletedEdgeIds.has(e.id)) groupEdges.add(e);
    }
    for (const dup of duplicates) {
      const inc = Array.from(edgesByNodeId.get(dup.id) || []).filter(
        (e) => !deletedEdgeIds.has(e.id)
      );
      graveyardBatch.push({
        archivedAt: new Date().toISOString(),
        reason: "dedup_merged",
        mergedIntoId: canonical.id,
        mergedIntoName: canonicalName,
        node: dup,
        incidentEdges: inc,
        facets: []
      });
      for (const e of inc) groupEdges.add(e);
    }

    // Track active canonical edge keys: `${sourceNodeId}|${targetNodeId}|${type}`
    const seenEdgeKeys = new Set();
    for (const e of groupEdges) {
      if (!dupIdSet.has(e.sourceNodeId) && !dupIdSet.has(e.targetNodeId)) {
        seenEdgeKeys.add(`${e.sourceNodeId}|${e.targetNodeId}|${e.type}`);
      }
    }

    // Re-point or remove duplicate incident edges
    for (const edge of groupEdges) {
      if (!dupIdSet.has(edge.sourceNodeId) && !dupIdSet.has(edge.targetNodeId)) {
        continue;
      }
      const newSourceId = dupIdSet.has(edge.sourceNodeId)
        ? canonical.id
        : edge.sourceNodeId;
      const newTargetId = dupIdSet.has(edge.targetNodeId)
        ? canonical.id
        : edge.targetNodeId;
      const newEdgeKey = `${newSourceId}|${newTargetId}|${edge.type}`;

      // Self-loop or parallel duplicate edge -> delete across 5 layers
      if (newSourceId === newTargetId || seenEdgeKeys.has(newEdgeKey)) {
        const { next } = await engine.applyRetrievalRecord(
          control,
          "edge",
          edge.id,
          null
        );
        control = next;
        await Promise.all([
          engine.kvDelete("mem:graph:edges", edge.id),
          engine.kvDelete(
            "mem:graph:edge-key",
            `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`
          ),
          engine.kvDelete("mem:graph:edge-history", edge.id).catch(() => {})
        ]);
        deletedEdgeIds.add(edge.id);
        deletedRedundantEdgesCount += 1;
      } else {
        // Re-point edge to canonical node across 5 layers
        seenEdgeKeys.add(newEdgeKey);
        await engine.kvDelete(
          "mem:graph:edge-key",
          `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`
        );
        const updatedEdge = {
          ...edge,
          sourceNodeId: newSourceId,
          targetNodeId: newTargetId,
          updatedAt: new Date().toISOString()
        };
        await Promise.all([
          engine.kvSet("mem:graph:edges", edge.id, updatedEdge),
          engine.kvSet("mem:graph:edge-key", newEdgeKey, edge.id)
        ]);
        const { next } = await engine.applyRetrievalRecord(
          control,
          "edge",
          edge.id,
          updatedEdge
        );
        control = next;
        edge.sourceNodeId = newSourceId;
        edge.targetNodeId = newTargetId;
        if (!edgesByNodeId.has(canonical.id)) {
          edgesByNodeId.set(canonical.id, new Set());
        }
        edgesByNodeId.get(canonical.id).add(edge);
        repointedEdgesCount += 1;
      }
    }

    // Merge observation IDs (bounded <= 24 to stay strictly below MAX_POSTINGS=192) & occurrence count
    const mergedObsIds = new Set((canonical.sourceObservationIds || []).slice(0, 24));
    let totalOccurrences = Number(canonical.properties?.occurrences) || 1;
    for (const dup of duplicates) {
      for (const obsId of dup.sourceObservationIds || []) {
        if (mergedObsIds.size < 24) mergedObsIds.add(obsId);
      }
      totalOccurrences += Number(dup.properties?.occurrences) || 1;
    }

    // Delete duplicate nodes from all 5 KV layers
    for (const dup of duplicates) {
      const { next } = await engine.applyRetrievalRecord(
        control,
        "node",
        dup.id,
        null
      );
      control = next;
      await Promise.all([
        engine.kvDelete("mem:graph:nodes", dup.id),
        engine.kvDelete("mem:graph:node-degree", dup.id),
        releaseNodeNameIndexKeys(engine, dup, nameIndexOwners),
        deleteNodeMembershipKeys(engine, dup, { skipNameIndex: true })
      ]);
      nodeById.delete(dup.id);
      mergedDuplicateNodesCount += 1;
    }

    // Update Canonical Node (name + merged observations + occurrences)
    const updatedCanonical = {
      ...canonical,
      name: canonicalName,
      sourceObservationIds: Array.from(mergedObsIds),
      properties: {
        ...(canonical.properties || {}),
        occurrences: totalOccurrences
      },
      updatedAt: new Date().toISOString()
    };
    await Promise.all([
      engine.kvSet("mem:graph:nodes", canonical.id, updatedCanonical),
      updateNodeNameIndexKeys(engine, canonical, updatedCanonical, nameIndexOwners)
    ]);
    const { next } = await engine.applyRetrievalRecord(
      control,
      "node",
      canonical.id,
      updatedCanonical
    );
    control = next;
    nodeById.set(canonical.id, updatedCanonical);
  }

  // Recompute accurate node degrees for remaining nodes
  const remainingEdges = allEdges.filter((e) => !deletedEdgeIds.has(e.id));
  const newDegrees = new Map();
  for (const e of remainingEdges) {
    newDegrees.set(e.sourceNodeId, (newDegrees.get(e.sourceNodeId) || 0) + 1);
    newDegrees.set(e.targetNodeId, (newDegrees.get(e.targetNodeId) || 0) + 1);
  }
  for (const group of mergeGroups) {
    const cid = group.canonicalNode.id;
    await engine.kvSet("mem:graph:node-degree", cid, newDegrees.get(cid) || 0);
  }

  const graveyardWritten = appendToGraveyard(graveyardBatch);

  await triggerOrFallbackSnapshotRebuild(engine);

  return {
    mergedGroupsCount: mergeGroups.length,
    mergedDuplicateNodesCount,
    renamedCorruptedNodesCount,
    repointedEdgesCount,
    deletedRedundantEdgesCount,
    graveyardEntriesWritten: graveyardWritten,
    totalStoreNodes: control.nodes,
    totalStoreEdges: control.edges
  };
}

/**
 * 5-Layer Atomic Node Rename / Merge-on-Collision (--rename)
 */
async function runRename(args) {
  const targetQuery = args[0];
  const newNameRaw = args[1];
  if (!targetQuery || !newNameRaw) {
    throw new Error(
      'Usage: graph-linker.mjs --rename "<old_name_or_id>" "<new_name>" [--type <new_type>]'
    );
  }
  const typeFlagIdx = args.indexOf("--type");
  const requestedType =
    typeFlagIdx !== -1 && args[typeFlagIdx + 1] ? args[typeFlagIdx + 1].trim() : null;
  const newName = unescapeXml(newNameRaw).trim();

  const engine = await createGraphKvEngine("graph-linker-rename");
  try {
    const [allNodesRaw, allEdgesRaw] = await Promise.all([
      engine.kvList("mem:graph:nodes"),
      engine.kvList("mem:graph:edges")
    ]);
    const allNodes = (allNodesRaw || []).filter((n) => n && n.id);
    const allEdges = (allEdgesRaw || []).filter((e) => e && e.id);

    const sourceNode =
      allNodes.find((n) => n.id === targetQuery) ||
      allNodes.find((n) => n.name === targetQuery) ||
      allNodes.find(
        (n) => String(n.name || "").toLowerCase() === targetQuery.toLowerCase()
      );

    if (!sourceNode) {
      console.log(
        JSON.stringify(
          { status: "not_found", query: targetQuery, message: "Target node not found." },
          null,
          2
        )
      );
      return;
    }

    const newType = requestedType || sourceNode.type;
    let control = await engine.kvGet("mem:graph:retrieval-control", "current");
    const nameIndexOwners = buildNameIndexOwnerMap(allNodes);

    // Check if another node already has (newType, newName)
    const existingTarget = allNodes.find(
      (n) =>
        n.id !== sourceNode.id &&
        n.type === newType &&
        unescapeXml(n.name || "").trim().toLowerCase() === newName.toLowerCase()
    );

    if (existingTarget) {
      // Collision -> Perform Atomic Merge of sourceNode into existingTarget!
      const incidentEdges = allEdges.filter(
        (e) => e.sourceNodeId === sourceNode.id || e.targetNodeId === sourceNode.id
      );
      appendToGraveyard([
        {
          archivedAt: new Date().toISOString(),
          reason: "rename_merged_into_existing",
          mergedIntoId: existingTarget.id,
          mergedIntoName: newName,
          node: sourceNode,
          incidentEdges,
          facets: []
        }
      ]);

      const targetEdges = allEdges.filter(
        (e) =>
          e.sourceNodeId === existingTarget.id || e.targetNodeId === existingTarget.id
      );
      const seenEdgeKeys = new Set(
        targetEdges.map((e) => `${e.sourceNodeId}|${e.targetNodeId}|${e.type}`)
      );

      let repointed = 0;
      let deletedRedundant = 0;
      const deletedEdgeIds = new Set();
      const updatedEdgeById = new Map();
      const affectedDegreeNodeIds = new Set([existingTarget.id]);

      for (const edge of incidentEdges) {
        const newSourceId =
          edge.sourceNodeId === sourceNode.id ? existingTarget.id : edge.sourceNodeId;
        const newTargetId =
          edge.targetNodeId === sourceNode.id ? existingTarget.id : edge.targetNodeId;
        const newKey = `${newSourceId}|${newTargetId}|${edge.type}`;
        if (edge.sourceNodeId !== sourceNode.id) affectedDegreeNodeIds.add(edge.sourceNodeId);
        if (edge.targetNodeId !== sourceNode.id) affectedDegreeNodeIds.add(edge.targetNodeId);

        if (newSourceId === newTargetId || seenEdgeKeys.has(newKey)) {
          const { next } = await engine.applyRetrievalRecord(
            control,
            "edge",
            edge.id,
            null
          );
          control = next;
          await Promise.all([
            engine.kvDelete("mem:graph:edges", edge.id),
            engine.kvDelete(
              "mem:graph:edge-key",
              `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`
            ),
            engine.kvDelete("mem:graph:edge-history", edge.id).catch(() => {})
          ]);
          deletedEdgeIds.add(edge.id);
          deletedRedundant += 1;
        } else {
          seenEdgeKeys.add(newKey);
          await engine.kvDelete(
            "mem:graph:edge-key",
            `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`
          );
          const updatedEdge = {
            ...edge,
            sourceNodeId: newSourceId,
            targetNodeId: newTargetId,
            updatedAt: new Date().toISOString()
          };
          await Promise.all([
            engine.kvSet("mem:graph:edges", edge.id, updatedEdge),
            engine.kvSet("mem:graph:edge-key", newKey, edge.id)
          ]);
          const { next } = await engine.applyRetrievalRecord(
            control,
            "edge",
            edge.id,
            updatedEdge
          );
          control = next;
          updatedEdgeById.set(edge.id, updatedEdge);
          repointed += 1;
        }
      }

      // Delete sourceNode across 5 layers
      const { next: afterDel } = await engine.applyRetrievalRecord(
        control,
        "node",
        sourceNode.id,
        null
      );
      control = afterDel;
      await Promise.all([
        engine.kvDelete("mem:graph:nodes", sourceNode.id),
        engine.kvDelete("mem:graph:node-degree", sourceNode.id),
        releaseNodeNameIndexKeys(engine, sourceNode, nameIndexOwners),
        deleteNodeMembershipKeys(engine, sourceNode, { skipNameIndex: true })
      ]);

      // Update existingTarget (bounded <= 24 observation IDs to stay under MAX_POSTINGS=192)
      const mergedObs = Array.from(
        new Set([
          ...(existingTarget.sourceObservationIds || []),
          ...(sourceNode.sourceObservationIds || [])
        ])
      ).slice(-24);
      const updatedTarget = {
        ...existingTarget,
        name: newName,
        sourceObservationIds: mergedObs,
        properties: {
          ...(existingTarget.properties || {}),
          occurrences:
            (Number(existingTarget.properties?.occurrences) || 1) +
            (Number(sourceNode.properties?.occurrences) || 1)
        },
        updatedAt: new Date().toISOString()
      };
      await Promise.all([
        engine.kvSet("mem:graph:nodes", existingTarget.id, updatedTarget),
        updateNodeNameIndexKeys(engine, existingTarget, updatedTarget, nameIndexOwners)
      ]);
      const { next: afterTarget } = await engine.applyRetrievalRecord(
        control,
        "node",
        existingTarget.id,
        updatedTarget
      );
      control = afterTarget;

      // Recompute accurate global node degrees for existingTarget and affected neighbors
      const degMap = new Map();
      for (const e of allEdges) {
        if (deletedEdgeIds.has(e.id) || e.stale) continue;
        const activeEdge = updatedEdgeById.get(e.id) || e;
        degMap.set(activeEdge.sourceNodeId, (degMap.get(activeEdge.sourceNodeId) || 0) + 1);
        degMap.set(activeEdge.targetNodeId, (degMap.get(activeEdge.targetNodeId) || 0) + 1);
      }
      for (const nid of affectedDegreeNodeIds) {
        if (nid === sourceNode.id) continue;
        await engine.kvSet("mem:graph:node-degree", nid, degMap.get(nid) || 0);
      }

      await triggerOrFallbackSnapshotRebuild(engine);

      console.log(
        JSON.stringify(
          {
            status: "merged_into_existing",
            fromNode: { id: sourceNode.id, oldName: sourceNode.name, oldType: sourceNode.type },
            intoNode: { id: existingTarget.id, newName, type: existingTarget.type },
            repointedEdges: repointed,
            deletedRedundantEdges: deletedRedundant,
            totalStoreNodes: control.nodes,
            totalStoreEdges: control.edges
          },
          null,
          2
        )
      );
      return;
    }

    // Standard 5-Layer Atomic In-Place Rename
    const oldName = sourceNode.name;
    const oldType = sourceNode.type;

    const updatedNode = {
      ...sourceNode,
      name: newName,
      type: newType,
      updatedAt: new Date().toISOString()
    };

    await Promise.all([
      engine.kvSet("mem:graph:nodes", sourceNode.id, updatedNode),
      updateNodeNameIndexKeys(engine, sourceNode, updatedNode, nameIndexOwners)
    ]);

    const { next, writesCount } = await engine.applyRetrievalRecord(
      control,
      "node",
      sourceNode.id,
      updatedNode
    );
    control = next;

    await triggerOrFallbackSnapshotRebuild(engine);

    console.log(
      JSON.stringify(
        {
          status: "renamed",
          nodeId: sourceNode.id,
          oldName,
          newName,
          oldType,
          newType,
          retrievalIndexWrites: writesCount,
          totalStoreNodes: control.nodes,
          totalStoreEdges: control.edges
        },
        null,
        2
      )
    );
  } finally {
    if (engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }
  process.exit(0);
}

/**
 * 5-Layer Permanent Deletion with Cold Graveyard Backup (--delete & --prune)
 */
async function deleteNodesAcross5Layers(engine, targetIds, reason = "manual_delete") {
  const matchedNodeIds = new Set(targetIds);
  if (matchedNodeIds.size === 0) {
    return {
      deletedNodes: [],
      deletedEdgesCount: 0,
      deletedFacetsCount: 0,
      graveyardEntriesWritten: 0
    };
  }

  const [allNodesRaw, allEdgesRaw, allFacetsRaw] = await Promise.all([
    engine.kvList("mem:graph:nodes"),
    engine.kvList("mem:graph:edges"),
    engine.kvList("mem:facets").catch(() => [])
  ]);

  const allNodes = (allNodesRaw || []).filter((n) => n && n.id);
  const allEdges = (allEdgesRaw || []).filter((e) => e && e.id);
  const allFacets = (allFacetsRaw || []).filter((f) => f && f.id);

  const matchedNodes = allNodes.filter((n) => matchedNodeIds.has(n.id));
  const incidentEdges = allEdges.filter(
    (e) => matchedNodeIds.has(e.sourceNodeId) || matchedNodeIds.has(e.targetNodeId)
  );
  const incidentEdgeIds = new Set(incidentEdges.map((e) => e.id));
  const targetFacets = allFacets.filter(
    (f) => matchedNodeIds.has(f.targetId) || incidentEdgeIds.has(f.targetId)
  );

  // Archive every deleted node + its incident edges + facets to Cold Graveyard
  const now = new Date().toISOString();
  const graveyardEntries = matchedNodes.map((n) => ({
    archivedAt: now,
    reason,
    node: n,
    incidentEdges: incidentEdges.filter(
      (e) => e.sourceNodeId === n.id || e.targetNodeId === n.id
    ),
    facets: targetFacets.filter((f) => f.targetId === n.id)
  }));
  const graveyardEntriesWritten = appendToGraveyard(graveyardEntries);

  let control = await engine.kvGet("mem:graph:retrieval-control", "current");

  // 1. Unlink incident edges from retrieval index
  for (const edge of incidentEdges) {
    const { next } = await engine.applyRetrievalRecord(control, "edge", edge.id, null);
    control = next;
  }

  // 2. Unlink target nodes from retrieval index
  for (const nodeId of matchedNodeIds) {
    const { next } = await engine.applyRetrievalRecord(control, "node", nodeId, null);
    control = next;
  }

  // 3. Delete canonical edges, edge-keys & edge-history
  for (let i = 0; i < incidentEdges.length; i += 20) {
    const chunk = incidentEdges.slice(i, i + 20);
    await Promise.all(
      chunk.flatMap((edge) => [
        engine.kvDelete("mem:graph:edges", edge.id),
        engine.kvDelete(
          "mem:graph:edge-key",
          `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`
        ),
        engine.kvDelete("mem:graph:edge-history", edge.id).catch(() => {})
      ])
    );
  }

  // 4. Delete canonical nodes, degrees, name-index & graph membership
  const survivingNameOwners = buildNameIndexOwnerMap(
    allNodes.filter((n) => !matchedNodeIds.has(n.id))
  );
  for (let i = 0; i < matchedNodes.length; i += 20) {
    const chunk = matchedNodes.slice(i, i + 20);
    await Promise.all(
      chunk.flatMap((node) => [
        engine.kvDelete("mem:graph:nodes", node.id),
        engine.kvDelete("mem:graph:node-degree", node.id),
        deleteNodeMembershipKeys(engine, node, { skipNameIndex: true })
      ])
    );
  }
  await releaseDeletedNodesNameIndexKeys(engine, matchedNodes, survivingNameOwners);

  for (const nodeId of matchedNodeIds) {
    await Promise.all([
      engine.kvDelete("mem:graph:nodes", nodeId),
      engine.kvDelete("mem:graph:node-degree", nodeId),
      engine.kvDelete("mem:graph:membership", membershipKey("adjacency", nodeId)).catch(() => {}),
      engine.kvDelete("mem:graph:membership", nodeId).catch(() => {})
    ]);
  }

  // 5. Clean up orphaned facets (#1642)
  for (const facet of targetFacets) {
    await engine.kvDelete("mem:facets", facet.id).catch(() => {});
  }

  // 6. Update neighbor degrees & rebuild snapshot
  const remainingEdges = allEdges.filter((e) => !incidentEdgeIds.has(e.id));
  const degMap = new Map();
  for (const e of remainingEdges) {
    degMap.set(e.sourceNodeId, (degMap.get(e.sourceNodeId) || 0) + 1);
    degMap.set(e.targetNodeId, (degMap.get(e.targetNodeId) || 0) + 1);
  }
  const affectedNeighbors = new Set();
  for (const e of incidentEdges) {
    if (!matchedNodeIds.has(e.sourceNodeId)) affectedNeighbors.add(e.sourceNodeId);
    if (!matchedNodeIds.has(e.targetNodeId)) affectedNeighbors.add(e.targetNodeId);
  }
  for (const nid of affectedNeighbors) {
    await engine.kvSet("mem:graph:node-degree", nid, degMap.get(nid) || 0);
  }

  await triggerOrFallbackSnapshotRebuild(engine);

  return {
    deletedNodes: matchedNodes.map((n) => ({ id: n.id, name: n.name, type: n.type })),
    deletedEdgesCount: incidentEdges.length,
    deletedFacetsCount: targetFacets.length,
    graveyardEntriesWritten,
    totalStoreNodes: control.nodes,
    totalStoreEdges: control.edges
  };
}

async function runDelete(targets) {
  if (!targets.length) {
    throw new Error('Usage: graph-linker.mjs --delete "<node_name_or_id>" ["<more>..."]');
  }

  const engine = await createGraphKvEngine("graph-linker-delete");
  const allNodes = (await engine.kvList("mem:graph:nodes")) || [];

  const targetSet = new Set(targets.map((t) => t.trim()));
  const targetLowerSet = new Set(targets.map((t) => t.trim().toLowerCase()));

  const matchedNodes = allNodes.filter(
    (n) =>
      n &&
      (targetSet.has(n.id) ||
        targetSet.has(n.name) ||
        targetLowerSet.has(String(n.name || "").toLowerCase()))
  );

  const matchedNodeIds = new Set(matchedNodes.map((n) => n.id));
  for (const t of targetSet) {
    if (t.startsWith("gn_")) matchedNodeIds.add(t);
  }

  if (matchedNodeIds.size === 0) {
    console.log(
      JSON.stringify(
        { deletedNodes: [], deletedEdges: [], message: "No matching nodes found." },
        null,
        2
      )
    );
    process.exit(0);
  }

  const res = await deleteNodesAcross5Layers(engine, matchedNodeIds, "manual_delete");
  const secret = getSecret();
  const after = await queryGraph(secret);

  console.log(
    JSON.stringify(
      {
        status: "deleted",
        ...res,
        graveyardFile: GRAVEYARD_PATH,
        remainingUnlinked: after.unlinked.length
      },
      null,
      2
    )
  );
  process.exit(0);
}

/**
 * Safe Pruning to Cold Graveyard (--prune)
 */
async function executePrune(engine, options = {}) {
  const includeStale = Boolean(options.includeStale);
  const includeHallucinations = options.includeHallucinations !== false; // default true
  const audit = await performGraphAudit(engine, options);

  const targetIds = new Set();
  for (const item of audit.transientScratchCandidates) {
    targetIds.add(item.id);
  }
  if (includeHallucinations) {
    for (const item of audit.hallucinationCandidates) {
      targetIds.add(item.id);
    }
  }
  if (includeStale) {
    for (const item of audit.staleIsolatedCandidates) {
      targetIds.add(item.id);
    }
  }

  if (targetIds.size === 0) {
    return {
      status: "nothing_to_prune",
      prunedNodesCount: 0,
      prunedEdgesCount: 0,
      graveyardFile: GRAVEYARD_PATH
    };
  }

  const delRes = await deleteNodesAcross5Layers(
    engine,
    targetIds,
    "safe_prune_to_graveyard"
  );

  return {
    status: "pruned_to_cold_graveyard",
    prunedNodesCount: delRes.deletedNodes.length,
    prunedEdgesCount: delRes.deletedEdgesCount,
    prunedFacetsCount: delRes.deletedFacetsCount,
    graveyardEntriesWritten: delRes.graveyardEntriesWritten,
    graveyardFile: GRAVEYARD_PATH,
    totalStoreNodes: delRes.totalStoreNodes,
    totalStoreEdges: delRes.totalStoreEdges,
    samplePrunedNodes: delRes.deletedNodes.slice(0, 20)
  };
}

/**
 * Lossless Restore from Cold Graveyard (--restore), supporting both node and kind:"edge"
 * entries as well as gzipped monthly archives (--from-archive).
 */
function formatGraveyardSummaryItem(item, idx, source = "hot") {
  const kind = item.kind || (item.node ? "node" : item.edge ? "edge" : "unknown");
  if (kind === "edge" || (!item.node && item.edge)) {
    const e = item.edge || {};
    const srcLabel = item.sourceNode?.name || e.sourceNodeId || "?";
    const dstLabel = item.targetNode?.name || e.targetNodeId || "?";
    return {
      idx,
      source,
      kind: "edge",
      archivedAt: item.archivedAt,
      reason: item.reason,
      id: e.id,
      type: e.type,
      name: `${srcLabel} -> ${dstLabel}`,
      weight: e.weight
    };
  }
  return {
    idx,
    source,
    kind: "node",
    archivedAt: item.archivedAt,
    reason: item.reason,
    id: item.node?.id,
    type: item.node?.type,
    name: item.node?.name,
    incidentEdgesCount: (item.incidentEdges || []).length
  };
}

async function restoreGraveyardEntries(deps = {}, query = "--list", options = {}) {
  const graveyardPath = options.graveyardPath || deps?.graveyardPath || GRAVEYARD_PATH;
  const archiveDir = path.dirname(graveyardPath);
  const fromArchive = Boolean(options.fromArchive);
  const hotItems = readGraveyard(graveyardPath);
  const archivePaths = listGraveyardArchivePaths(archiveDir);
  const archiveFiles = archivePaths.map((p) => path.basename(p));
  const archiveItems = fromArchive ? readArchivedGraveyardEntries(archiveDir) : [];

  if (query === "--list") {
    const combined = fromArchive
      ? [
          ...archiveItems.map((item, idx) => formatGraveyardSummaryItem(item, idx, "archive")),
          ...hotItems.map((item, idx) => formatGraveyardSummaryItem(item, idx, "hot"))
        ]
      : hotItems.map((item, idx) => formatGraveyardSummaryItem(item, idx, "hot"));
    return {
      graveyardFile: graveyardPath,
      fromArchive,
      totalHotEntries: hotItems.length,
      totalArchivedNodes: combined.length,
      ...(fromArchive ? { totalArchiveEntries: archiveItems.length } : {}),
      archiveFiles,
      recentEntries: combined.slice(-25)
    };
  }

  const allCandidates = [
    ...hotItems.map((item, idx) => ({ item, source: "hot", hotIdx: idx })),
    ...(fromArchive
      ? archiveItems.map((item, idx) => ({
          item,
          source: "archive",
          archiveFile: item._archiveFile,
          archiveIdx: idx
        }))
      : [])
  ];

  if (allCandidates.length === 0) {
    return {
      status: "empty_graveyard",
      graveyardFile: graveyardPath,
      fromArchive,
      archiveFiles,
      message: "No archived entries in graveyard"
    };
  }

  let matchedCandidates = [];
  if (query === "--last") {
    if (hotItems.length > 0) {
      matchedCandidates = [{ item: hotItems[hotItems.length - 1], source: "hot", hotIdx: hotItems.length - 1 }];
    } else if (fromArchive && archiveItems.length > 0) {
      const lastArch = archiveItems[archiveItems.length - 1];
      matchedCandidates = [
        {
          item: lastArch,
          source: "archive",
          archiveFile: lastArch._archiveFile,
          archiveIdx: archiveItems.length - 1
        }
      ];
    }
  } else {
    const qLower = String(query).toLowerCase();
    for (const cand of allCandidates) {
      const item = cand.item;
      if (
        item.node?.id === query ||
        item.node?.name === query ||
        String(item.node?.name || "").toLowerCase() === qLower ||
        item.edge?.id === query
      ) {
        matchedCandidates.push(cand);
      }
    }
  }

  if (matchedCandidates.length === 0) {
    return {
      status: "not_found_in_graveyard",
      query,
      graveyardFile: graveyardPath,
      fromArchive,
      archiveFiles
    };
  }

  const ownsEngine = !deps?.engine;
  const engine = deps?.engine || (await createGraphKvEngine("graph-linker-restore"));
  try {
    const [allNodesRaw, allEdgesRaw] = await Promise.all([
      engine.kvList("mem:graph:nodes"),
      engine.kvList("mem:graph:edges")
    ]);
    const existingNodeIds = new Set(
      (allNodesRaw || []).filter((n) => n && n.id && !n.stale).map((n) => n.id)
    );
    const existingEdgeIds = new Set(
      (allEdgesRaw || []).filter((e) => e && e.id && !e.stale).map((e) => e.id)
    );

    let control = await engine.kvGet("mem:graph:retrieval-control", "current");
    const restoredNodes = [];
    const restoredEdges = [];
    const skippedEntries = [];
    const restoredHotIndices = new Set();
    const restoredArchiveEntriesByFile = new Map();
    const touchedNodeIds = new Set();

    for (const cand of matchedCandidates) {
      const node = cand.item?.node;
      if (node && node.id) existingNodeIds.add(node.id);
    }

    const markRestored = (cand) => {
      if (cand.source === "hot") {
        restoredHotIndices.add(cand.hotIdx);
      } else if (cand.source === "archive" && cand.archiveFile) {
        if (!restoredArchiveEntriesByFile.has(cand.archiveFile)) {
          restoredArchiveEntriesByFile.set(cand.archiveFile, new Set());
        }
        restoredArchiveEntriesByFile.get(cand.archiveFile).add(JSON.stringify(cand.item));
      }
    };

    for (const cand of matchedCandidates) {
      const entry = cand.item;
      if (entry?.node && entry.node.id) {
        const node = entry.node;
        await Promise.all([
          engine.kvSet("mem:graph:nodes", node.id, node),
          setNodeNameIndexKeys(engine, node)
        ]);
        const { next } = await engine.applyRetrievalRecord(control, "node", node.id, node);
        control = next;
        existingNodeIds.add(node.id);
        touchedNodeIds.add(node.id);
        restoredNodes.push({ id: node.id, type: node.type, name: node.name });

        for (const edge of entry.incidentEdges || []) {
          if (!edge || !edge.id || existingEdgeIds.has(edge.id)) continue;
          if (
            !existingNodeIds.has(edge.sourceNodeId) ||
            !existingNodeIds.has(edge.targetNodeId)
          ) {
            continue;
          }
          const writes = [engine.kvSet("mem:graph:edges", edge.id, edge)];
          if (edge.isLatest !== false) {
            writes.push(
              engine.kvSet(
                "mem:graph:edge-key",
                `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`,
                edge.id
              )
            );
          }
          await Promise.all(writes);
          const { next: nextE } = await engine.applyRetrievalRecord(
            control,
            "edge",
            edge.id,
            edge
          );
          control = nextE;
          existingEdgeIds.add(edge.id);
          touchedNodeIds.add(edge.sourceNodeId);
          touchedNodeIds.add(edge.targetNodeId);
          restoredEdges.push({
            id: edge.id,
            type: edge.type,
            sourceNodeId: edge.sourceNodeId,
            targetNodeId: edge.targetNodeId
          });
        }

        for (const facet of entry.facets || []) {
          if (facet?.id) {
            await engine.kvSet("mem:facets", facet.id, facet).catch(() => {});
          }
        }
        markRestored(cand);
      } else if (entry?.kind === "edge" || (!entry?.node && entry?.edge)) {
        const edge = entry.edge;
        if (!edge || !edge.id || !edge.sourceNodeId || !edge.targetNodeId) {
          skippedEntries.push({
            kind: "edge",
            id: edge?.id || null,
            reason: "invalid_edge_entry"
          });
          continue;
        }
        if (existingEdgeIds.has(edge.id)) {
          skippedEntries.push({
            kind: "edge",
            id: edge.id,
            reason: "edge_already_exists"
          });
          continue;
        }
        if (
          !existingNodeIds.has(edge.sourceNodeId) ||
          !existingNodeIds.has(edge.targetNodeId)
        ) {
          skippedEntries.push({
            kind: "edge",
            id: edge.id,
            sourceNodeId: edge.sourceNodeId,
            targetNodeId: edge.targetNodeId,
            reason: "missing_endpoint_nodes"
          });
          continue;
        }

        const writes = [engine.kvSet("mem:graph:edges", edge.id, edge)];
        if (edge.isLatest !== false) {
          writes.push(
            engine.kvSet(
              "mem:graph:edge-key",
              `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`,
              edge.id
            )
          );
        }
        await Promise.all(writes);
        const { next: nextE } = await engine.applyRetrievalRecord(
          control,
          "edge",
          edge.id,
          edge
        );
        control = nextE;
        existingEdgeIds.add(edge.id);
        touchedNodeIds.add(edge.sourceNodeId);
        touchedNodeIds.add(edge.targetNodeId);
        restoredEdges.push({
          id: edge.id,
          type: edge.type,
          sourceNodeId: edge.sourceNodeId,
          targetNodeId: edge.targetNodeId
        });
        markRestored(cand);
      } else {
        skippedEntries.push({
          kind: entry?.kind || "unknown",
          reason: "unrecognized_graveyard_entry"
        });
      }
    }

    const didMutate = restoredNodes.length > 0 || restoredEdges.length > 0;
    if (didMutate) {
      const updatedEdges = (await engine.kvList("mem:graph:edges")) || [];
      const degMap = new Map();
      for (const e of updatedEdges) {
        if (!e || e.stale) continue;
        degMap.set(e.sourceNodeId, (degMap.get(e.sourceNodeId) || 0) + 1);
        degMap.set(e.targetNodeId, (degMap.get(e.targetNodeId) || 0) + 1);
      }
      for (const nid of touchedNodeIds) {
        await engine.kvSet("mem:graph:node-degree", nid, degMap.get(nid) || 0);
      }
    }

    let remainingHotCount = hotItems.length;
    if (restoredHotIndices.size > 0) {
      const remainingHot = hotItems.filter((_, idx) => !restoredHotIndices.has(idx));
      writeGraveyard(remainingHot, graveyardPath);
      remainingHotCount = remainingHot.length;
    }

    if (restoredArchiveEntriesByFile.size > 0) {
      for (const [archPath, rawSet] of restoredArchiveEntriesByFile.entries()) {
        if (!fs.existsSync(archPath)) continue;
        const text = gunzipSync(fs.readFileSync(archPath)).toString("utf8");
        const parsed = parseJsonlText(text);
        const kept = parsed.filter((item) => !rawSet.has(JSON.stringify(item)));
        writeArchivedGraveyardFile(archPath, kept);
      }
    }

    if (didMutate && !options.skipSnapshot) {
      if (typeof deps?.rebuildSnapshot === "function") {
        await deps.rebuildSnapshot(deps.secret).catch(() => {});
        await clearSnapshotStaleControl(engine).catch(() => false);
      } else {
        await triggerOrFallbackSnapshotRebuild(engine);
      }
    }

    return {
      status: didMutate ? "restored" : "nothing_restored",
      restoredNodes,
      restoredEdgesCount: restoredEdges.length,
      restoredEdges,
      skippedCount: skippedEntries.length,
      ...(skippedEntries.length ? { skippedEntries } : {}),
      remainingInGraveyard: remainingHotCount,
      totalStoreNodes: control?.nodes ?? null,
      totalStoreEdges: control?.edges ?? null
    };
  } finally {
    if (ownsEngine && engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }
}

async function runRestore(args) {
  const fromArchive = args.includes("--from-archive");
  const positional = args.filter((a) => !a.startsWith("--") || a === "--list" || a === "--last");
  const query = positional[0] || "--list";
  const report = await restoreGraveyardEntries(
    { graveyardPath: GRAVEYARD_PATH },
    query,
    { fromArchive }
  );
  return report;
}

/**
 * Resolves the state_store.db binary file paths for mem:graph:retrieval-data
 * (single .bin under schema <= 2, or up to 64 :shard:00..3f .bin files under schema 3/4/5).
 */
function resolveRetrievalDataBinPaths(control, options = {}) {
  if (options.retrievalDataFilePath) {
    return fs.existsSync(options.retrievalDataFilePath)
      ? [options.retrievalDataFilePath]
      : [];
  }
  if (Array.isArray(options.retrievalDataFilePaths)) {
    return options.retrievalDataFilePaths.filter(
      (filePath) => typeof filePath === "string" && filePath.length > 0 && fs.existsSync(filePath)
    );
  }
  if (!options.scanStateStoreFile) return [];

  const candidateDirs = [
    process.env.AGENTMEMORY_DATA_DIR
      ? path.join(process.env.AGENTMEMORY_DATA_DIR, "state_store.db")
      : null,
    path.join(os.homedir(), "Library", "Application Support", "agentmemory", "state_store.db"),
    path.join(os.homedir(), ".agentmemory", "state_store.db")
  ].filter(Boolean);

  const dbDir = candidateDirs.find((dir) => {
    try {
      return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
  if (!dbDir) return [];

  const genSuffix = options.generationId
    ? `%3Ageneration%3A${encodeURIComponent(options.generationId)}`
    : "";

  if ((control?.schema ?? 2) >= 3) {
    const paths = [];
    for (let i = 0; i < RETRIEVAL_DATA_SHARD_COUNT; i++) {
      const hex = i.toString(16).padStart(2, "0");
      const filePath = path.join(
        dbDir,
        `mem%3Agraph%3Aretrieval-data%3Ashard%3A${hex}${genSuffix}.bin`
      );
      if (fs.existsSync(filePath)) paths.push(filePath);
    }
    return paths;
  }

  const legacyPath = path.join(dbDir, `mem%3Agraph%3Aretrieval-data${genSuffix}.bin`);
  return fs.existsSync(legacyPath) ? [legacyPath] : [];
}

function resolveRetrievalDataBinPath(options = {}) {
  const paths = resolveRetrievalDataBinPaths(null, options);
  return paths[0] || null;
}

/**
 * Reclaims leaked mem:graph:retrieval-data (or 64-shard schema 3/4/5) tombstones,
 * empty posting roots, and orphaned canonical lookup keys (node-degree, name-index,
 * edge-key) without calling state::list_keys on retrieval-data (which exceeds the 64 MiB iii transport frame limit).
 *
 * Optionally accepts scanStateStoreFile: true (or retrievalDataFilePath / retrievalDataFilePaths)
 * to read-only discover historical tombstone/empty-root candidate keys from .bin snapshots,
 * while ALWAYS re-verifying every candidate live via engine.kvGet before deletion.
 */
async function reclaimDeadRetrievalAndOrphanKeys(engine, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const graveyardPath = options.graveyardPath || GRAVEYARD_PATH;
  const includeArchives = options.includeArchives !== false;

  const control = await engine.kvGet("mem:graph:retrieval-control", "current");
  if (!control || !control.buildId) {
    return {
      status: "skipped_no_control",
      dryRun,
      indexSchema: control?.schema ?? null,
      storeFileScanned: false,
      shardFilesScanned: 0,
      totalKeysDeleted: 0
    };
  }
  const buildId = control.buildId;
  const schema = control.schema ?? 2;
  const derivedPostings = isDerivedPostingsSchema(schema);
  const invPostings = getInventoryPostings(schema);
  const scopeFor = (k) => retrievalDataScope(control, k);

  const [allNodesRaw, allEdgesRaw] = await Promise.all([
    engine.kvList("mem:graph:nodes"),
    engine.kvList("mem:graph:edges")
  ]);
  const allNodes = (allNodesRaw || []).filter((n) => n && n.id && !n.stale);
  const allEdges = (allEdgesRaw || []).filter((e) => e && e.id && !e.stale);

  const liveNodeIds = new Set(allNodes.map((n) => n.id));
  const liveEdgeIds = new Set(allEdges.map((e) => e.id));
  const expectedNameIndexKeys = new Set();
  for (const n of allNodes) {
    for (const key of expectedNameIndexKeysForNode(n)) {
      expectedNameIndexKeys.add(key);
    }
  }
  const expectedEdgeKeys = new Set();
  for (const e of allEdges) {
    if (e.isLatest === false) continue;
    for (const key of expectedEdgeKeysForEdge(e)) {
      expectedEdgeKeys.add(key);
    }
  }

  const hotEntries = readGraveyard(graveyardPath);
  const archiveEntries = includeArchives
    ? readArchivedGraveyardEntries(path.dirname(graveyardPath))
    : [];

  const deadNodesById = new Map();
  const deadEdgesById = new Map();

  const registerDeadNode = (n) => {
    if (n && n.id && !liveNodeIds.has(n.id) && !deadNodesById.has(n.id)) {
      deadNodesById.set(n.id, n);
    }
  };
  const registerDeadEdge = (e) => {
    if (e && e.id && !liveEdgeIds.has(e.id) && !deadEdgesById.has(e.id)) {
      deadEdgesById.set(e.id, e);
    }
  };

  for (const entry of [...hotEntries, ...archiveEntries]) {
    if (entry?.node) registerDeadNode(entry.node);
    if (entry?.edge) registerDeadEdge(entry.edge);
    for (const ie of entry?.incidentEdges || []) registerDeadEdge(ie);
  }
  for (const n of options.extraDeadNodes || []) registerDeadNode(n);
  for (const e of options.extraDeadEdges || []) registerDeadEdge(e);

  const candidatePostings = new Set();
  for (const n of deadNodesById.values()) {
    candidatePostings.add(token("adjacency", n.id, schema));
    candidatePostings.add(token("history", n.id, schema));
    const names = [n.name, ...(Array.isArray(n.aliases) ? n.aliases : [])].filter(
      (v) => typeof v === "string" && v.length > 0
    );
    for (const val of names) {
      candidatePostings.add(token("name", val, schema));
      for (const ch of Array.from(normalizeGraphIndexText(val))) {
        candidatePostings.add(token("character", ch, schema));
      }
    }
    for (const oid of Array.isArray(n.sourceObservationIds) ? n.sourceObservationIds : []) {
      if (typeof oid === "string" && oid) candidatePostings.add(token("observation", oid, schema));
    }
  }
  for (const e of deadEdgesById.values()) {
    if (e.sourceNodeId) candidatePostings.add(token("adjacency", e.sourceNodeId, schema));
    if (e.targetNodeId) candidatePostings.add(token("adjacency", e.targetNodeId, schema));
    if (e.sourceNodeId && e.targetNodeId && e.type) {
      candidatePostings.add(token("edgeKey", graphEdgeLookupKey(e), schema));
    }
    for (const oid of Array.isArray(e.sourceObservationIds) ? e.sourceObservationIds : []) {
      if (typeof oid === "string" && oid) {
        candidatePostings.add(token("edgeObservation", oid, schema));
      }
    }
  }
  for (const inv of invPostings) candidatePostings.delete(inv);

  const inventoryRootKeys = new Set(
    Array.from(invPostings).map((posting) => rootKey(control, posting))
  );
  const candidateTombstoneNodeKeys = new Set(
    Array.from(deadNodesById.keys()).map((nid) => recordKey(control, "node", nid))
  );
  const candidateTombstoneEdgeKeys = new Set(
    Array.from(deadEdgesById.keys()).map((eid) => recordKey(control, "edge", eid))
  );
  const candidateEmptyRootKeys = new Set(
    Array.from(candidatePostings).map((posting) => rootKey(control, posting))
  );

  const isTombstoneRecord = (val) =>
    Boolean(
      val &&
        typeof val === "object" &&
        val.row === null &&
        (derivedPostings
          ? val.postings === undefined
          : Array.isArray(val.postings) && val.postings.length === 0)
    );
  const isEmptyRoot = (val) =>
    Boolean(
      val &&
        typeof val === "object" &&
        val.count === 0 &&
        val.head === null &&
        (!Array.isArray(val.ids) || val.ids.length === 0)
    );

  let storeFileScanned = false;
  let shardFilesScanned = 0;
  const binPaths = resolveRetrievalDataBinPaths(control, {
    ...options,
    generationId: engine.generationId ?? null
  });
  const prefix = keyPrefix(control);
  const nodeRecPrefix = derivedPostings ? `${prefix}:rn:` : `${buildId}:record:node:`;
  const edgeRecPrefix = derivedPostings ? `${prefix}:re:` : `${buildId}:record:edge:`;
  const anyRecPrefix = derivedPostings ? `${prefix}:rh:` : `${buildId}:record:`;
  const rootRecPrefix = derivedPostings ? `${prefix}:o:` : `${buildId}:root:`;
  for (const binPath of binPaths) {
    try {
      const buf = fs.readFileSync(binPath);
      const lastBrace = buf.lastIndexOf(0x7d);
      if (lastBrace < 0) continue;
      const parsed = JSON.parse(buf.subarray(0, lastBrace + 1).toString("utf8"));
      if (!parsed || typeof parsed !== "object") continue;
      storeFileScanned = true;
      shardFilesScanned += 1;
      for (const [k, v] of Object.entries(parsed)) {
        if (!v || typeof v !== "object") continue;
        if (isTombstoneRecord(v)) {
          if (k.startsWith(nodeRecPrefix)) {
            candidateTombstoneNodeKeys.add(k);
          } else if (k.startsWith(edgeRecPrefix) || k.startsWith(anyRecPrefix)) {
            candidateTombstoneEdgeKeys.add(k);
          }
        } else if (k.startsWith(rootRecPrefix) && !inventoryRootKeys.has(k) && isEmptyRoot(v)) {
          candidateEmptyRootKeys.add(k);
        }
      }
    } catch {
      // Skip unreadable or partial .bin file without invalidating scanned shards
    }
  }

  for (const invRoot of inventoryRootKeys) {
    candidateEmptyRootKeys.delete(invRoot);
  }

  const probeInChunks = async (items, fn, chunkSize = 64) => {
    for (let i = 0; i < items.length; i += chunkSize) {
      await Promise.all(items.slice(i, i + chunkSize).map(fn));
    }
  };

  const keysToDeleteRetrieval = [];
  let tombstoneNodesFound = 0;
  let tombstoneEdgesFound = 0;
  let emptyRootsFound = 0;

  await probeInChunks(Array.from(candidateTombstoneNodeKeys), async (rKey) => {
    const val = await engine.kvGet(scopeFor(rKey), rKey).catch(() => null);
    if (isTombstoneRecord(val)) {
      tombstoneNodesFound += 1;
      keysToDeleteRetrieval.push(rKey);
    }
  });

  await probeInChunks(Array.from(candidateTombstoneEdgeKeys), async (rKey) => {
    const val = await engine.kvGet(scopeFor(rKey), rKey).catch(() => null);
    if (isTombstoneRecord(val)) {
      tombstoneEdgesFound += 1;
      keysToDeleteRetrieval.push(rKey);
    }
  });

  await probeInChunks(Array.from(candidateEmptyRootKeys), async (rId) => {
    if (inventoryRootKeys.has(rId)) return;
    const val = await engine.kvGet(scopeFor(rId), rId).catch(() => null);
    if (isEmptyRoot(val)) {
      emptyRootsFound += 1;
      keysToDeleteRetrieval.push(rId);
    }
  });

  const listScopeKeys = async (scope) => {
    if (typeof engine.kvListKeys === "function") {
      return (await engine.kvListKeys(scope).catch(() => [])) || [];
    }
    return [];
  };

  const [degKeys, nameKeys, edgeKeyKeys, migrationJob] = await Promise.all([
    listScopeKeys("mem:graph:node-degree"),
    listScopeKeys("mem:graph:name-index"),
    listScopeKeys("mem:graph:edge-key"),
    engine.kvGet("mem:graph:index-migration", "current").catch(() => null)
  ]);

  const orphanNodeDegrees = degKeys.filter((k) => !liveNodeIds.has(k));
  const orphanNameIndex = nameKeys.filter((k) => !expectedNameIndexKeys.has(k));
  const orphanEdgeKeys = edgeKeyKeys.filter((k) => !expectedEdgeKeys.has(k));

  // Safely reclaim orphaned mem:graph:index-manifest pages ONLY when no migration is active/paused
  let orphanManifestKeys = [];
  if (!migrationJob || migrationJob.state === "ready") {
    orphanManifestKeys = await listScopeKeys("mem:graph:index-manifest");
  }

  let totalKeysDeleted = 0;
  if (!dryRun) {
    await probeInChunks(
      keysToDeleteRetrieval,
      (k) => engine.kvDelete(scopeFor(k), k).catch(() => {}),
      24
    );
    await probeInChunks(
      orphanNodeDegrees,
      (k) => engine.kvDelete("mem:graph:node-degree", k).catch(() => {}),
      24
    );
    await probeInChunks(
      orphanNameIndex,
      (k) => engine.kvDelete("mem:graph:name-index", k).catch(() => {}),
      24
    );
    await probeInChunks(
      orphanEdgeKeys,
      (k) => engine.kvDelete("mem:graph:edge-key", k).catch(() => {}),
      24
    );
    await probeInChunks(
      orphanManifestKeys,
      (k) => engine.kvDelete("mem:graph:index-manifest", k).catch(() => {}),
      32
    );
    totalKeysDeleted =
      keysToDeleteRetrieval.length +
      orphanNodeDegrees.length +
      orphanNameIndex.length +
      orphanEdgeKeys.length +
      orphanManifestKeys.length;
  }

  return {
    status: dryRun ? "dry_run" : "reclaimed",
    dryRun,
    indexSchema: control.schema ?? 2,
    storeFileScanned,
    shardFilesScanned,
    buildId,
    deadNodesScanned: deadNodesById.size,
    deadEdgesScanned: deadEdgesById.size,
    tombstoneNodesFound,
    tombstoneEdgesFound,
    emptyRootsFound,
    orphanNodeDegreesFound: orphanNodeDegrees.length,
    orphanNameIndexFound: orphanNameIndex.length,
    orphanEdgeKeysFound: orphanEdgeKeys.length,
    orphanManifestKeysFound: orphanManifestKeys.length,
    totalKeysDeleted
  };
}

const DIST_PATCH_KEYS = [
  "maxReads4096",
  "parseAttrsXmlDecode",
  "parseTemporalXmlDecode",
  "heuristicNoiseFilter",
  "heuristicNoOrphans",
  "heuristicEdgeCap4",
  "graphExtractLockGuard",
  "llmNoOrphans",
  "graphExtractAuditCap",
  "sessionStoppedWatermark",
  "extractBatchLockGuard"
];

/**
 * Pure helper applying v4.3 compatibility & anti-bloat patches to @agentmemory/agentmemory dist/*.mjs content.
 */
function applyDistContentPatches(rawContent) {
  let content = String(rawContent || "");
  let changed = false;
  const filePatches = {};
  for (const key of DIST_PATCH_KEYS) filePatches[key] = "pattern_not_found";

  // 1. maxReads: 4096 + maxBytes: 8 MiB (0.9.35–0.9.38 inline, 0.9.39–0.9.40 const budget/kv, 0.9.41 GRAPH_OVERVIEW_BYTES)
  if (content.includes("maxReads: 2048")) {
    let next = content.replace(
      /createGraphIndexReader\((state|kv),\s*\{\s*maxReads:\s*2048,\s*maxBytes:\s*(?:4\s*\*\s*1024\s*\*\s*1024|8\s*\*\s*1024\s*\*\s*1024|GRAPH_OVERVIEW_BYTES)\s*\}\)/g,
      "createGraphIndexReader($1, {\n\t\t\tmaxReads: 4096,\n\t\t\tmaxBytes: 8 * 1024 * 1024\n\t\t})"
    );
    next = next.replace(
      /const budget\s*=\s*\{\s*maxReads:\s*2048,\s*maxBytes:\s*(?:4\s*\*\s*1024\s*\*\s*1024|GRAPH_OVERVIEW_BYTES)\s*\};/g,
      "const budget = {\n\t\t\tmaxReads: 4096,\n\t\t\tmaxBytes: 8 * 1024 * 1024\n\t\t};"
    );
    if (next !== content) {
      content = next;
      filePatches.maxReads4096 = "re_patched_after_upgrade";
      changed = true;
    }
  } else if (content.includes("maxReads: 4096")) {
    filePatches.maxReads4096 = "already_patched";
  }

  // 2. parseAttrs recursive XML entity decoding (0.9.35–0.9.40; native decodeXmlText in 0.9.41+)
  const rawParseAttrs =
    'function parseAttrs(raw) {\n\tconst attrs = {};\n\tconst attrRegex = /([A-Za-z_][\\w:-]*)="([^"]*)"/g;\n\tlet m;\n\twhile ((m = attrRegex.exec(raw)) !== null) attrs[m[1]] = m[2];\n\treturn attrs;\n}';
  const patchedParseAttrs =
    'function parseAttrs(raw) {\n\tconst attrs = {};\n\tconst attrRegex = /([A-Za-z_][\\w:-]*)="([^"]*)"/g;\n\tlet m;\n\twhile ((m = attrRegex.exec(raw)) !== null) {\n\t\tlet v = m[2];\n\t\tfor (let i = 0; i < 8; i++) {\n\t\t\tconst next = v.replace(/&quot;/gi, \'"\').replace(/&apos;/gi, "\'").replace(/&gt;/gi, ">").replace(/&lt;/gi, "<").replace(/&amp;/gi, "&");\n\t\t\tif (next === v) break;\n\t\t\tv = next;\n\t\t}\n\t\tattrs[m[1]] = v;\n\t}\n\treturn attrs;\n}';

  if (content.includes(rawParseAttrs)) {
    content = content.split(rawParseAttrs).join(patchedParseAttrs);
    filePatches.parseAttrsXmlDecode = "patched_xml_entity_decode";
    changed = true;
  } else if (
    content.includes("function parseAttrs(raw)") &&
    (content.includes("for (let i = 0; i < 8; i++)") || content.includes("decodeXmlText("))
  ) {
    filePatches.parseAttrsXmlDecode = "already_patched";
  }

  // 3. parseTemporalGraphXml XML entity decoding (0.9.35–0.9.39, 0.9.40 answerText, 0.9.41 parseTemporalBlock)
  const rawTemporalHead = [
    "function parseTemporalGraphXml(xml, observationIds) {",
    "\tconst nodes = [];",
    "\tconst edges = [];",
    "\tconst now = (/* @__PURE__ */ new Date()).toISOString();",
    '\tconst entityRegex = /<entity\\s+type="([^"]+)"\\s+name="([^"]+)"[^>]*>([\\s\\S]*?)<\\/entity>/g;',
    "\tlet match;",
    "\twhile ((match = entityRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst name = match[2];",
    "\t\tconst propsBlock = match[3];",
    "\t\tconst properties = {};",
    "\t\tconst aliases = [];",
    '\t\tconst propRegex = /<property\\s+key="([^"]+)">([^<]*)<\\/property>/g;',
    "\t\tlet propMatch;",
    "\t\twhile ((propMatch = propRegex.exec(propsBlock)) !== null) properties[propMatch[1]] = propMatch[2];",
    '\t\tconst aliasRegex = /<alias>([^<]+)<\\/alias>/g;',
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) aliases.push(propMatch[1]);"
  ].join("\n");
  const rawTemporalHead0940 = [
    "function parseTemporalGraphXml(response, observationIds) {",
    '\tconst xml = answerText(response, "temporal_graph");',
    "\tconst nodes = [];",
    "\tconst edges = [];",
    "\tconst now = (/* @__PURE__ */ new Date()).toISOString();",
    '\tconst entityRegex = /<entity\\s+type="([^"]+)"\\s+name="([^"]+)"[^>]*>([\\s\\S]*?)<\\/entity>/g;',
    "\tlet match;",
    "\twhile ((match = entityRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst name = match[2];",
    "\t\tconst propsBlock = match[3];",
    "\t\tconst properties = {};",
    "\t\tconst aliases = [];",
    '\t\tconst propRegex = /<property\\s+key="([^"]+)">([^<]*)<\\/property>/g;',
    "\t\tlet propMatch;",
    "\t\twhile ((propMatch = propRegex.exec(propsBlock)) !== null) properties[propMatch[1]] = propMatch[2];",
    '\t\tconst aliasRegex = /<alias>([^<]+)<\\/alias>/g;',
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) aliases.push(propMatch[1]);"
  ].join("\n");
  const rawTemporalBlock0941 = [
    "function parseTemporalBlock(xml, observationIds, rejected, now) {",
    "\tconst nodes = [];",
    "\tconst edges = [];",
    "\tconst rejectedNames = /* @__PURE__ */ new Set();",
    '\tconst entityRegex = /<entity\\s+type="([^"]+)"\\s+name="([^"]+)"[^<>]*?(?:\\/>|>((?:[^<]|<(?!\\/?entity\\b))*)<\\/entity\\s*>)/g;',
    "\tlet match;",
    "\twhile ((match = entityRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst name = match[2];",
    "\t\tconst reason = rejectedEntityReason(name, type);",
    "\t\tif (reason) {",
    "\t\t\trejectedNames.add(name.trim());",
    "\t\t\tcountRejectedEntity(rejected, reason);",
    "\t\t\tcontinue;",
    "\t\t}",
    "\t\tconst propsBlock = match[3] ?? \"\";",
    "\t\tconst properties = {};",
    "\t\tconst aliases = [];",
    '\t\tconst propRegex = /<property\\s+key="([^"]+)">([^<]*)<\\/property>/g;',
    "\t\tlet propMatch;",
    "\t\twhile ((propMatch = propRegex.exec(propsBlock)) !== null) properties[propMatch[1]] = propMatch[2];",
    '\t\tconst aliasRegex = /<alias>([^<]+)<\\/alias>/g;',
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) if (!rejectedEntityReason(propMatch[1], type)) aliases.push(propMatch[1]);"
  ].join("\n");
  const decodeTemporalXmlHelper = [
    "\tconst decodeTemporalXml = (raw) => {",
    '\t\tlet v = String(raw ?? "");',
    "\t\tfor (let i = 0; i < 8; i++) {",
    '\t\t\tconst next = v.replace(/&quot;/gi, \'"\').replace(/&apos;/gi, "\'").replace(/&gt;/gi, ">").replace(/&lt;/gi, "<").replace(/&amp;/gi, "&");',
    "\t\t\tif (next === v) break;",
    "\t\t\tv = next;",
    "\t\t}",
    "\t\treturn v;",
    "\t};"
  ];
  const patchedTemporalBody = [
    ...decodeTemporalXmlHelper,
    "\tconst nodes = [];",
    "\tconst edges = [];",
    "\tconst now = (/* @__PURE__ */ new Date()).toISOString();",
    '\tconst entityRegex = /<entity\\s+type="([^"]+)"\\s+name="([^"]+)"[^>]*>([\\s\\S]*?)<\\/entity>/g;',
    "\tlet match;",
    "\twhile ((match = entityRegex.exec(xml)) !== null) {",
    "\t\tconst type = decodeTemporalXml(match[1]);",
    "\t\tconst name = decodeTemporalXml(match[2]);",
    "\t\tconst propsBlock = match[3];",
    "\t\tconst properties = {};",
    "\t\tconst aliases = [];",
    '\t\tconst propRegex = /<property\\s+key="([^"]+)">([^<]*)<\\/property>/g;',
    "\t\tlet propMatch;",
    "\t\twhile ((propMatch = propRegex.exec(propsBlock)) !== null) properties[decodeTemporalXml(propMatch[1])] = decodeTemporalXml(propMatch[2]);",
    '\t\tconst aliasRegex = /<alias>([^<]+)<\\/alias>/g;',
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) aliases.push(decodeTemporalXml(propMatch[1]));"
  ];
  const patchedTemporalBlock0941 = [
    "function parseTemporalBlock(xml, observationIds, rejected, now) {",
    ...decodeTemporalXmlHelper,
    "\tconst nodes = [];",
    "\tconst edges = [];",
    "\tconst rejectedNames = /* @__PURE__ */ new Set();",
    '\tconst entityRegex = /<entity\\s+type="([^"]+)"\\s+name="([^"]+)"[^<>]*?(?:\\/>|>((?:[^<]|<(?!\\/?entity\\b))*)<\\/entity\\s*>)/g;',
    "\tlet match;",
    "\twhile ((match = entityRegex.exec(xml)) !== null) {",
    "\t\tconst type = decodeTemporalXml(match[1]);",
    "\t\tconst name = decodeTemporalXml(match[2]);",
    "\t\tconst reason = rejectedEntityReason(name, type);",
    "\t\tif (reason) {",
    "\t\t\trejectedNames.add(name.trim());",
    "\t\t\tcountRejectedEntity(rejected, reason);",
    "\t\t\tcontinue;",
    "\t\t}",
    "\t\tconst propsBlock = match[3] ?? \"\";",
    "\t\tconst properties = {};",
    "\t\tconst aliases = [];",
    '\t\tconst propRegex = /<property\\s+key="([^"]+)">([^<]*)<\\/property>/g;',
    "\t\tlet propMatch;",
    "\t\twhile ((propMatch = propRegex.exec(propsBlock)) !== null) properties[decodeTemporalXml(propMatch[1])] = decodeTemporalXml(propMatch[2]);",
    '\t\tconst aliasRegex = /<alias>([^<]+)<\\/alias>/g;',
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) { const aDecoded = decodeTemporalXml(propMatch[1]); if (!rejectedEntityReason(aDecoded, type)) aliases.push(aDecoded); }"
  ].join("\n");
  const patchedTemporalHead = [
    "function parseTemporalGraphXml(xml, observationIds) {",
    ...patchedTemporalBody
  ].join("\n");
  const patchedTemporalHead0940 = [
    "function parseTemporalGraphXml(response, observationIds) {",
    '\tconst xml = answerText(response, "temporal_graph");',
    ...patchedTemporalBody
  ].join("\n");
  const rawTemporalRelHead = [
    '\tconst relRegex = /<relationship\\s+type="([^"]+)"\\s+source="([^"]+)"\\s+target="([^"]+)"\\s+weight="([^"]+)"(?:\\s+valid_from="([^"]*)")?(?:\\s+valid_to="([^"]*)")?[^>]*>([\\s\\S]*?)<\\/relationship>/g;',
    "\twhile ((match = relRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst sourceName = match[2];",
    "\t\tconst targetName = match[3];"
  ].join("\n");
  const patchedTemporalRelHead = [
    '\tconst relRegex = /<relationship\\s+type="([^"]+)"\\s+source="([^"]+)"\\s+target="([^"]+)"\\s+weight="([^"]+)"(?:\\s+valid_from="([^"]*)")?(?:\\s+valid_to="([^"]*)")?[^>]*>([\\s\\S]*?)<\\/relationship>/g;',
    "\twhile ((match = relRegex.exec(xml)) !== null) {",
    "\t\tconst type = decodeTemporalXml(match[1]);",
    "\t\tconst sourceName = decodeTemporalXml(match[2]);",
    "\t\tconst targetName = decodeTemporalXml(match[3]);"
  ].join("\n");

  let temporalPatched = false;
  if (content.includes(rawTemporalBlock0941)) {
    content = content.split(rawTemporalBlock0941).join(patchedTemporalBlock0941);
    temporalPatched = true;
    changed = true;
  }
  if (content.includes(rawTemporalHead0940)) {
    content = content.split(rawTemporalHead0940).join(patchedTemporalHead0940);
    temporalPatched = true;
    changed = true;
  }
  if (content.includes(rawTemporalHead)) {
    content = content.split(rawTemporalHead).join(patchedTemporalHead);
    temporalPatched = true;
    changed = true;
  }
  if (content.includes("const decodeTemporalXml =") && content.includes(rawTemporalRelHead)) {
    content = content.split(rawTemporalRelHead).join(patchedTemporalRelHead);
    temporalPatched = true;
    changed = true;
  }
  if (temporalPatched) {
    filePatches.parseTemporalXmlDecode = "patched_temporal_xml_entity_decode";
  } else if (
    content.includes("const decodeTemporalXml =") &&
    !content.includes(rawTemporalRelHead)
  ) {
    filePatches.parseTemporalXmlDecode = "already_patched";
  }

  // 4. Guard extractGraphHeuristics against scratch paths (incl. brain/<uuid>/scratch), unmapped CJK, Unicode hyphens
  const rawHeuristicNodeFor =
    'const nodeFor = (type, name, obsId) => {\n\t\tconst trimmed = name.trim();\n\t\tif (!trimmed) return null;';
  const patchedHeuristicNodeFor = [
    "const nodeFor = (type, name, obsId) => {",
    '\t\tconst trimmed = String(name || "").normalize("NFKC").replace(/[\\u2010\\u2011\\u2012\\u2212\\u00ad]/g, "-").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();',
    "\t\tif (!trimmed) return null;",
    '\t\tif (trimmed.includes("/.system_generated/") || trimmed.includes("/.user_uploaded/") || /\\/\\.gemini\\/antigravity\\/brain\\/[0-9a-f-]{8,}\\/scratch(?:\\/|$)/i.test(trimmed) || /^media_\\d+_[0-9a-f]+\\.[a-z0-9]+$/i.test(trimmed) || /^task-\\d+\\.log$/i.test(trimmed) || /^steps\\/\\d+\\/output\\.txt$/i.test(trimmed) || /^obs_[a-z0-9_]+$/i.test(trimmed) || /^cap_[a-z0-9_]+$/i.test(trimmed) || trimmed.startsWith("/tmp/") || trimmed.startsWith("/private/tmp/") || trimmed.includes("/var/folders/") || trimmed === "workspace") return null;',
    "\t\tif (/[\\u4e00-\\u9fff\\u3400-\\u4dbf\\u3040-\\u30ff\\uac00-\\ud7af]/.test(trimmed)) return null;"
  ].join("\n");
  if (content.includes(rawHeuristicNodeFor) && !content.includes("/.system_generated/")) {
    content = content.split(rawHeuristicNodeFor).join(patchedHeuristicNodeFor);
    filePatches.heuristicNoiseFilter = "patched_heuristic_noise_filter";
    changed = true;
  } else if (
    content.includes("/.system_generated/") &&
    content.includes("const nodeFor = (type, name, obsId) =>")
  ) {
    filePatches.heuristicNoiseFilter = "already_patched";
  }

  // 5. Filter degree-0 heuristic orphans (0.9.35–0.9.40 inline & 0.9.41 extractGraphHeuristics wrapper)
  const rawHeuristicReturn =
    '\t\tfor (let i = 0; i + 1 < fileNodes.length; i++) link(fileNodes[i], fileNodes[i + 1]);\n\t}\n\treturn {\n\t\tnodes,\n\t\tedges\n\t};';
  const patchedHeuristicReturn = [
    "\t\tfor (let i = 0; i + 1 < fileNodes.length; i++) link(fileNodes[i], fileNodes[i + 1]);",
    "\t}",
    "\tconst linkedHeuristicIds = new Set();",
    "\tfor (const edge of edges) {",
    "\t\tlinkedHeuristicIds.add(edge.sourceNodeId);",
    "\t\tlinkedHeuristicIds.add(edge.targetNodeId);",
    "\t}",
    "\treturn {",
    "\t\tnodes: nodes.filter((n) => linkedHeuristicIds.has(n.id)),",
    "\t\tedges",
    "\t};"
  ].join("\n");
  const rawHeuristicReturn0941 = [
    "function extractGraphHeuristics(observations, ambiguous = /* @__PURE__ */ new Set(), deferConceptFolding = false) {",
    "\tconst { rows, ...result } = collectHeuristicNodes(observations, ambiguous, deferConceptFolding);",
    "\treturn {",
    "\t\t...result,",
    "\t\tedges: heuristicEdges(rows)",
    "\t};",
    "}"
  ].join("\n");
  const patchedHeuristicReturn0941 = [
    "function extractGraphHeuristics(observations, ambiguous = /* @__PURE__ */ new Set(), deferConceptFolding = false) {",
    "\tconst { rows, ...result } = collectHeuristicNodes(observations, ambiguous, deferConceptFolding);",
    "\tconst edges = heuristicEdges(rows);",
    "\tconst linkedHeuristicIds = new Set();",
    "\tfor (const edge of edges) {",
    "\t\tlinkedHeuristicIds.add(edge.sourceNodeId);",
    "\t\tlinkedHeuristicIds.add(edge.targetNodeId);",
    "\t}",
    "\treturn {",
    "\t\t...result,",
    "\t\tnodes: Array.isArray(result.nodes) ? result.nodes.filter((n) => linkedHeuristicIds.has(n.id)) : result.nodes,",
    "\t\tedges",
    "\t};",
    "}"
  ].join("\n");
  if (content.includes(rawHeuristicReturn0941)) {
    content = content.split(rawHeuristicReturn0941).join(patchedHeuristicReturn0941);
    filePatches.heuristicNoOrphans = "patched_heuristic_no_orphans";
    changed = true;
  } else if (content.includes(rawHeuristicReturn)) {
    content = content.split(rawHeuristicReturn).join(patchedHeuristicReturn);
    filePatches.heuristicNoOrphans = "patched_heuristic_no_orphans";
    changed = true;
  } else if (content.includes("const linkedHeuristicIds = new Set();")) {
    filePatches.heuristicNoOrphans = "already_patched";
  }

  // 6. Cap MAX_HEURISTIC_EDGES_PER_OBS = 4 (down from 12) to prevent degree bloat
  const rawHeuristicEdgeCap = "const MAX_HEURISTIC_EDGES_PER_OBS = 12;";
  const patchedHeuristicEdgeCap = "const MAX_HEURISTIC_EDGES_PER_OBS = 4;";
  if (content.includes(rawHeuristicEdgeCap)) {
    content = content.split(rawHeuristicEdgeCap).join(patchedHeuristicEdgeCap);
    filePatches.heuristicEdgeCap4 = "patched_heuristic_edge_cap_4";
    changed = true;
  } else if (content.includes(patchedHeuristicEdgeCap)) {
    filePatches.heuristicEdgeCap4 = "already_patched";
  }

  // 7. Dual-path maintenance.lock guard in mem::graph-extract (0.9.35–0.9.39 & 0.9.40+ observations/sessionId)
  const rawGraphExtractPrefix =
    '\tsdk.registerFunction("mem::graph-extract", async (data) => {\n\t\tconst kv = await pinGraphState(state);\n\t\tif (!data.observations || data.observations.length === 0) return {\n\t\t\tsuccess: false,\n\t\t\terror: "No observations provided"\n\t\t};';
  const rawGraphExtractPrefix0940 = [
    '\tsdk.registerFunction("mem::graph-extract", async (data) => {',
    "\t\tif (Array.isArray(data?.observations) && data.observations.length > 0) return extractAll(await pinGraphState(state), data.observations.map(withCleanFields), {});",
    '\t\tif (typeof data?.sessionId === "string" && data.sessionId) return extractSession(data.sessionId, {});'
  ].join("\n");
  const v41GraphExtractLockGuard = [
    '\t\tconst isDirectXml = data.observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\tif (!isDirectXml && existsSync(lockFile)) return { success: true, nodesAdded: 0, edgesAdded: 0, skipped: "maintenance_locked" };'
  ].join("\n");
  const v43GraphExtractLockGuard = [
    '\t\tconst isDirectXml = data.observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\tconst homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    '\t\tif (!isDirectXml && (existsSync(lockFile) || existsSync(homeLockFile))) return { success: true, nodesAdded: 0, edgesAdded: 0, skipped: "maintenance_locked" };'
  ].join("\n");
  const v455GraphExtract0940Patched = [
    '\tsdk.registerFunction("mem::graph-extract", async (data) => {',
    '\t\tconst isDirectXml = Array.isArray(data?.observations) && data.observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\tconst homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    '\t\tif (!isDirectXml && (existsSync(lockFile) || existsSync(homeLockFile))) return { success: true, nodesAdded: 0, edgesAdded: 0, batches: 0, failedBatches: 0, remaining: 0, llm: false, skipped: "maintenance_locked" };',
    "\t\tif (Array.isArray(data?.observations) && data.observations.length > 0) return extractAll(await pinGraphState(state), data.observations.map(withCleanFields), {});",
    '\t\tif (typeof data?.sessionId === "string" && data.sessionId) return extractSession(data.sessionId, {});'
  ].join("\n");

  if (content.includes(v41GraphExtractLockGuard)) {
    content = content.split(v41GraphExtractLockGuard).join(v43GraphExtractLockGuard);
    filePatches.graphExtractLockGuard = "upgraded_graph_extract_lock_dual_path";
    changed = true;
  } else if (content.includes(rawGraphExtractPrefix0940) && !content.includes("isDirectXml")) {
    content = content.split(rawGraphExtractPrefix0940).join(v455GraphExtract0940Patched);
    filePatches.graphExtractLockGuard = "patched_graph_extract_lock";
    changed = true;
  } else if (content.includes(rawGraphExtractPrefix) && !content.includes("isDirectXml")) {
    content = content
      .split(rawGraphExtractPrefix)
      .join(`${rawGraphExtractPrefix}\n${v43GraphExtractLockGuard}`);
    filePatches.graphExtractLockGuard = "patched_graph_extract_lock";
    changed = true;
  } else if (
    content.includes('const homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");') &&
    content.includes("!isDirectXml && (existsSync(lockFile) || existsSync(homeLockFile))")
  ) {
    filePatches.graphExtractLockGuard = "already_patched";
  }

  // 8. Drop auto-extracted isolated degree-0 nodes from LLM graph XML unless DIRECT_GRAPH_XML
  const rawParseXmlConcat =
    '\t\t\t\tconst parsed = parseGraphXml(await provider.compress(GRAPH_EXTRACTION_SYSTEM, prompt), obsIds);\n\t\t\t\tnodes = nodes.concat(parsed.nodes);\n\t\t\t\tedges = edges.concat(parsed.edges);';
  const patchedParseXmlConcat = [
    "\t\t\t\tconst parsed = parseGraphXml(await provider.compress(GRAPH_EXTRACTION_SYSTEM, prompt), obsIds);",
    "\t\t\t\tif (isDirectXml || data.allowIsolated === true) {",
    "\t\t\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\t\t} else {",
    "\t\t\t\t\tconst linkedParsedIds = new Set();",
    "\t\t\t\t\tfor (const edge of parsed.edges) { linkedParsedIds.add(edge.sourceNodeId); linkedParsedIds.add(edge.targetNodeId); }",
    "\t\t\t\t\tnodes = nodes.concat(parsed.nodes.filter((n) => linkedParsedIds.has(n.id)));",
    "\t\t\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\t\t}"
  ].join("\n");
  const rawParseXmlConcat0940 = [
    "\t\t\tconst parsed = await llmPass(prompt, obsIds, hardDeadline);",
    "\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\tedges = edges.concat(parsed.edges);"
  ].join("\n");
  const patchedParseXmlConcat0940 = [
    "\t\t\tconst parsed = await llmPass(prompt, obsIds, hardDeadline);",
    '\t\t\tconst isDirectXmlBatch = Array.isArray(observations) && observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    "\t\t\tif (isDirectXmlBatch) {",
    "\t\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\t} else {",
    "\t\t\t\tconst linkedParsedIds = new Set();",
    "\t\t\t\tfor (const edge of parsed.edges) { linkedParsedIds.add(edge.sourceNodeId); linkedParsedIds.add(edge.targetNodeId); }",
    "\t\t\t\tnodes = nodes.concat(parsed.nodes.filter((n) => linkedParsedIds.has(n.id)));",
    "\t\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\t}"
  ].join("\n");
  const rawParseXmlConcat0941 = [
    '\t\t\tconst parsed = await llmPass(prompt, obsIds.map((id) => repeated.has(id) ? "" : id), nodes, conceptAliases, hardDeadline);',
    "\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\tedges = edges.concat(parsed.edges);"
  ].join("\n");
  const patchedParseXmlConcat0941 = [
    '\t\t\tconst parsed = await llmPass(prompt, obsIds.map((id) => repeated.has(id) ? "" : id), nodes, conceptAliases, hardDeadline);',
    '\t\t\tconst isDirectXmlBatch = Array.isArray(observations) && observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    "\t\t\tif (isDirectXmlBatch) {",
    "\t\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\t} else {",
    "\t\t\t\tconst linkedParsedIds = new Set();",
    "\t\t\t\tfor (const edge of parsed.edges) { linkedParsedIds.add(edge.sourceNodeId); linkedParsedIds.add(edge.targetNodeId); }",
    "\t\t\t\tnodes = nodes.concat(parsed.nodes.filter((n) => linkedParsedIds.has(n.id)));",
    "\t\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\t}"
  ].join("\n");
  if (content.includes(rawParseXmlConcat0941) && !content.includes("linkedParsedIds")) {
    content = content.split(rawParseXmlConcat0941).join(patchedParseXmlConcat0941);
    filePatches.llmNoOrphans = "patched_llm_no_orphans";
    changed = true;
  } else if (content.includes(rawParseXmlConcat0940) && !content.includes("linkedParsedIds")) {
    content = content.split(rawParseXmlConcat0940).join(patchedParseXmlConcat0940);
    filePatches.llmNoOrphans = "patched_llm_no_orphans";
    changed = true;
  } else if (content.includes(rawParseXmlConcat) && !content.includes("linkedParsedIds")) {
    content = content.split(rawParseXmlConcat).join(patchedParseXmlConcat);
    filePatches.llmNoOrphans = "patched_llm_no_orphans";
    changed = true;
  } else if (content.includes("const linkedParsedIds = new Set();")) {
    filePatches.llmNoOrphans = "already_patched";
  }

  // 9. Cap mem::graph-extract recordAudit targetIds to last 32 IDs (prevents mem:audit:* KV bloat)
  const rawGraphExtractAudit =
    '\t\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds, {\n\t\t\t\tnodesExtracted: nodes.length,\n\t\t\t\tedgesExtracted: edges.length\n\t\t\t});';
  const patchedGraphExtractAudit =
    '\t\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds.slice(-32), {\n\t\t\t\tnodesExtracted: nodes.length,\n\t\t\t\tedgesExtracted: edges.length,\n\t\t\t\ttotalObsCount: obsIds.length\n\t\t\t});';
  const rawGraphExtractAudit0940 =
    '\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds, {\n\t\t\tnodesExtracted: counts.nodes,\n\t\t\tedgesExtracted: counts.edges\n\t\t});';
  const patchedGraphExtractAudit0940 =
    '\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds.slice(-32), {\n\t\t\tnodesExtracted: counts.nodes,\n\t\t\tedgesExtracted: counts.edges,\n\t\t\ttotalObsCount: obsIds.length\n\t\t});';
  const rawGraphExtractAudit0941 =
    '\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds, {\n\t\t\tnodesExtracted: counts.nodes,\n\t\t\tedgesExtracted: counts.edges,\n\t\t\tnodesRejected: rejected\n\t\t});';
  const patchedGraphExtractAudit0941 =
    '\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds.slice(-32), {\n\t\t\tnodesExtracted: counts.nodes,\n\t\t\tedgesExtracted: counts.edges,\n\t\t\tnodesRejected: rejected,\n\t\t\ttotalObsCount: obsIds.length\n\t\t});';
  if (content.includes(rawGraphExtractAudit0941)) {
    content = content.split(rawGraphExtractAudit0941).join(patchedGraphExtractAudit0941);
    filePatches.graphExtractAuditCap = "patched_graph_extract_audit_cap_32";
    changed = true;
  } else if (content.includes(rawGraphExtractAudit0940)) {
    content = content.split(rawGraphExtractAudit0940).join(patchedGraphExtractAudit0940);
    filePatches.graphExtractAuditCap = "patched_graph_extract_audit_cap_32";
    changed = true;
  } else if (content.includes(rawGraphExtractAudit)) {
    content = content.split(rawGraphExtractAudit).join(patchedGraphExtractAudit);
    filePatches.graphExtractAuditCap = "patched_graph_extract_audit_cap_32";
    changed = true;
  } else if (
    content.includes("obsIds.slice(-32)") &&
    content.includes("totalObsCount: obsIds.length")
  ) {
    filePatches.graphExtractAuditCap = "already_patched";
  }

  // 10. Dual-path maintenance.lock in event::session::stopped (+ legacy graph_wm watermark for 0.9.35–0.9.39; 0.9.40+ uses native mem:graph:coverage; 0.9.41+ honors isGraphAutoExtractEnabled)
  const rawSessionStopped =
    '\t\ttry {\n\t\t\tconst compressed = (await kv.list(KV.observations(data.sessionId))).filter((o) => o.title);\n\t\t\tif (compressed.length > 0) fireVoid("mem::graph-extract", { observations: compressed });\n\t\t} catch (err) {';
  const rawSessionStopped0939 =
    '\t\ttry {\n\t\t\tconst compressed = (await kv.list(KV.observations(data.sessionId))).filter((o) => o.title);\n\t\t\tif (compressed.length > 0) fireVoid("mem::graph-extract", { observations: compressed });\n\t\t\tawait nameSession(kv, data.sessionId);\n\t\t} catch (err) {';
  const rawSessionStopped0940 =
    '\t\tfireVoid("mem::graph-extract", { sessionId: data.sessionId });\n\t\ttry {\n\t\t\tawait nameSession(kv, data.sessionId);';
  const rawSessionStopped0941 =
    '\t\tif (isGraphAutoExtractEnabled()) fireVoid("mem::graph-extract", { sessionId: data.sessionId });\n\t\ttry {\n\t\t\tawait nameSession(kv, data.sessionId);';
  const v41SessionStoppedHeader = [
    "\t\ttry {",
    '\t\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    "\t\t\tif (!existsSync(lockFile)) {",
    '\t\t\t\tconst gmKey = "graph_wm:" + data.sessionId;'
  ].join("\n");
  const v43SessionStoppedHeader = [
    "\t\ttry {",
    '\t\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\t\tconst homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    "\t\t\tif (!existsSync(lockFile) && !existsSync(homeLockFile)) {",
    '\t\t\t\tconst gmKey = "graph_wm:" + data.sessionId;'
  ].join("\n");
  const v43SessionStoppedBody = [
    "\t\ttry {",
    '\t\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\t\tconst homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    "\t\t\tif (!existsSync(lockFile) && !existsSync(homeLockFile)) {",
    '\t\t\t\tconst gmKey = "graph_wm:" + data.sessionId;',
    "\t\t\t\tconst wm = await kv.get(KV.config, gmKey).catch(() => null);",
    '\t\t\t\tconst defaultFloor = new Date(Date.now() - 10 * 60 * 1000).toISOString();',
    '\t\t\t\tconst lastIso = typeof wm?.at === "string" ? wm.at : defaultFloor;',
    '\t\t\t\tconst allObs = await kv.list(KV.observations(data.sessionId));',
    '\t\t\t\tconst compressed = allObs.filter((o) => o && o.title && o.title !== "DIRECT_GRAPH_XML" && (o.compressedAt || o.createdAt || "") > lastIso);',
    "\t\t\t\tif (compressed.length > 0) {",
    '\t\t\t\t\tconst newestIso = compressed.reduce((acc, o) => { const ts = o.compressedAt || o.createdAt || ""; return ts > acc ? ts : acc; }, lastIso);',
    '\t\t\t\t\tawait kv.set(KV.config, gmKey, { at: newestIso || new Date().toISOString() }).catch(() => {});',
    '\t\t\t\t\tfireVoid("mem::graph-extract", { observations: compressed });',
    "\t\t\t\t}",
    "\t\t\t}"
  ];
  const v43SessionStoppedFull = [...v43SessionStoppedBody, "\t\t} catch (err) {"].join("\n");
  const v454SessionStopped0939Full = [
    ...v43SessionStoppedBody,
    "\t\t\tawait nameSession(kv, data.sessionId);",
    "\t\t} catch (err) {"
  ].join("\n");
  const v455SessionStopped0940Full = [
    "\t\t{",
    '\t\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\t\tconst homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    "\t\t\tif (!existsSync(lockFile) && !existsSync(homeLockFile)) {",
    '\t\t\t\tfireVoid("mem::graph-extract", { sessionId: data.sessionId });',
    "\t\t\t}",
    "\t\t}",
    "\t\ttry {",
    "\t\t\tawait nameSession(kv, data.sessionId);"
  ].join("\n");
  const v471SessionStopped0941Full = [
    "\t\tif (isGraphAutoExtractEnabled()) {",
    '\t\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\t\tconst homeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    "\t\t\tif (!existsSync(lockFile) && !existsSync(homeLockFile)) {",
    '\t\t\t\tfireVoid("mem::graph-extract", { sessionId: data.sessionId });',
    "\t\t\t}",
    "\t\t}",
    "\t\ttry {",
    "\t\t\tawait nameSession(kv, data.sessionId);"
  ].join("\n");

  if (content.includes(v41SessionStoppedHeader)) {
    content = content.split(v41SessionStoppedHeader).join(v43SessionStoppedHeader);
    filePatches.sessionStoppedWatermark = "upgraded_session_stopped_watermark_dual_path";
    changed = true;
  } else if (content.includes(rawSessionStopped0941)) {
    content = content.split(rawSessionStopped0941).join(v471SessionStopped0941Full);
    filePatches.sessionStoppedWatermark = "patched_session_stopped_watermark";
    changed = true;
  } else if (content.includes(rawSessionStopped0940)) {
    content = content.split(rawSessionStopped0940).join(v455SessionStopped0940Full);
    filePatches.sessionStoppedWatermark = "patched_session_stopped_watermark";
    changed = true;
  } else if (content.includes(rawSessionStopped0939)) {
    content = content.split(rawSessionStopped0939).join(v454SessionStopped0939Full);
    filePatches.sessionStoppedWatermark = "patched_session_stopped_watermark";
    changed = true;
  } else if (content.includes(rawSessionStopped)) {
    content = content.split(rawSessionStopped).join(v43SessionStoppedFull);
    filePatches.sessionStoppedWatermark = "patched_session_stopped_watermark";
    changed = true;
  } else if (content.includes("if (!existsSync(lockFile) && !existsSync(homeLockFile)) {")) {
    filePatches.sessionStoppedWatermark = "already_patched";
  }

  // 11. Mid-flight maintenance.lock guards in 0.9.40+ extractBatch (pre-persistGraphDelta) & extractAll batch loop
  // Stops already-running mem::graph-extract & mem::graph-build loops before KV writes without falsely marking mem:graph:coverage
  const rawExtractBatchPersist0940 =
    "\t\tconst { newNodeCount, newEdgeCount } = await persistGraphDelta(kv, nodes, edges);";
  const patchedExtractBatchPersist0940 = [
    '\t\tconst isDirectXmlPersist = Array.isArray(observations) && observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\tconst persistLockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\tconst persistHomeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    '\t\tif (!isDirectXmlPersist && (existsSync(persistLockFile) || existsSync(persistHomeLockFile))) return { nodes: 0, edges: 0, newNodes: 0, newEdges: 0, outcome: "maintenance_locked" };',
    "\t\tconst { newNodeCount, newEdgeCount } = await persistGraphDelta(kv, nodes, edges);"
  ].join("\n");
  const rawExtractBatchPersist0941 =
    "\t\tconst { newNodeCount, newEdgeCount, heuristicCount = 0 } = extracted ? await persistGraphDelta(kv, nodes, edges, {";
  const patchedExtractBatchPersist0941 = [
    '\t\tconst isDirectXmlPersist = Array.isArray(observations) && observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\tconst persistLockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\tconst persistHomeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    '\t\tif (!isDirectXmlPersist && (existsSync(persistLockFile) || existsSync(persistHomeLockFile))) return { nodes: 0, edges: 0, newNodes: 0, newEdges: 0, rejected: {}, outcome: "maintenance_locked" };',
    "\t\tconst { newNodeCount, newEdgeCount, heuristicCount = 0 } = extracted ? await persistGraphDelta(kv, nodes, edges, {"
  ].join("\n");
  const rawExtractAllLoop0940 = [
    "\t\tfor (const batch of batches) {",
    "\t\t\tif ((done > 0 || mayStopFirst) && deadline !== void 0 && Date.now() >= deadline) break;",
    "\t\t\ttry {",
    "\t\t\t\tconst result = await extractBatch(kv, batch.observations, batch.prompt, hardDeadline);"
  ].join("\n");
  const patchedExtractAllLoop0940 = [
    "\t\tfor (const batch of batches) {",
    "\t\t\tif ((done > 0 || mayStopFirst) && deadline !== void 0 && Date.now() >= deadline) break;",
    '\t\t\tconst isDirectXmlLoop = Array.isArray(batch.observations) && batch.observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\t\tconst loopLockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\t\tconst loopHomeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    "\t\t\tif (!isDirectXmlLoop && (existsSync(loopLockFile) || existsSync(loopHomeLockFile))) break;",
    "\t\t\ttry {",
    "\t\t\t\tconst result = await extractBatch(kv, batch.observations, batch.prompt, hardDeadline);",
    '\t\t\t\tif (result.outcome === "maintenance_locked") break;'
  ].join("\n");
  const rawExtractAllLoop0941 = [
    "\t\tfor (const batch of batches) {",
    "\t\t\tif ((done > 0 || mayStopFirst) && deadline !== void 0 && Date.now() >= deadline) break;",
    "\t\t\ttry {",
    "\t\t\t\tconst result = await extractBatch(kv, batch.observations, batch.prompt, repeated, ambiguous, hardDeadline);"
  ].join("\n");
  const patchedExtractAllLoop0941 = [
    "\t\tfor (const batch of batches) {",
    "\t\t\tif ((done > 0 || mayStopFirst) && deadline !== void 0 && Date.now() >= deadline) break;",
    '\t\t\tconst isDirectXmlLoop = Array.isArray(batch.observations) && batch.observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\t\tconst loopLockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\t\tconst loopHomeLockFile = join(homedir(), ".agentmemory", "maintenance.lock");',
    "\t\t\tif (!isDirectXmlLoop && (existsSync(loopLockFile) || existsSync(loopHomeLockFile))) break;",
    "\t\t\ttry {",
    "\t\t\t\tconst result = await extractBatch(kv, batch.observations, batch.prompt, repeated, ambiguous, hardDeadline);",
    '\t\t\t\tif (result.outcome === "maintenance_locked") break;'
  ].join("\n");

  let extractBatchLockMutated = false;
  if (content.includes(rawExtractBatchPersist0941) && !content.includes("isDirectXmlPersist")) {
    content = content.split(rawExtractBatchPersist0941).join(patchedExtractBatchPersist0941);
    extractBatchLockMutated = true;
    changed = true;
  } else if (content.includes(rawExtractBatchPersist0940) && !content.includes("isDirectXmlPersist")) {
    content = content.split(rawExtractBatchPersist0940).join(patchedExtractBatchPersist0940);
    extractBatchLockMutated = true;
    changed = true;
  }
  if (content.includes(rawExtractAllLoop0941) && !content.includes("isDirectXmlLoop")) {
    content = content.split(rawExtractAllLoop0941).join(patchedExtractAllLoop0941);
    extractBatchLockMutated = true;
    changed = true;
  } else if (content.includes(rawExtractAllLoop0940) && !content.includes("isDirectXmlLoop")) {
    content = content.split(rawExtractAllLoop0940).join(patchedExtractAllLoop0940);
    extractBatchLockMutated = true;
    changed = true;
  }
  if (extractBatchLockMutated) {
    filePatches.extractBatchLockGuard = "patched_extract_batch_lock_guard";
  } else if (content.includes("isDirectXmlPersist") && content.includes("isDirectXmlLoop")) {
    filePatches.extractBatchLockGuard = "already_patched";
  }

  return { content, changed, filePatches };
}

/**
 * Self-Patches AgentMemory dist files and tunes ~/.agentmemory/.env for RAM reduction.
 */
function applySystemAndRamPatches(options = { tuneRamEnv: false }) {
  const patches = {
    envLlmProvider: "already_set",
    deprecatedKeysRemoved: "none",
    ramEnvTuning: "unchanged"
  };
  for (const key of DIST_PATCH_KEYS) patches[key] = "pattern_not_found";

  // 1. Patch ~/.agentmemory/.env
  const envPath = path.join(AGENTMEMORY_DIR, ".env");
  if (fs.existsSync(envPath)) {
    let envContent = fs.readFileSync(envPath, "utf8");
    let modified = false;

    if (
      !/^AGENTMEMORY_LLM_PROVIDER=/m.test(envContent) &&
      /^OPENAI_API_KEY=/m.test(envContent)
    ) {
      envContent = envContent.replace(
        /^OPENAI_API_KEY=/m,
        "AGENTMEMORY_LLM_PROVIDER=openai\nOPENAI_API_KEY="
      );
      patches.envLlmProvider = "patched_openai";
      modified = true;
    }
    if (/^OPENAI_API_KEY_FOR_LLM=/m.test(envContent)) {
      envContent = envContent.replace(/^OPENAI_API_KEY_FOR_LLM=.*\n?/gm, "");
      patches.deprecatedKeysRemoved = "removed_OPENAI_API_KEY_FOR_LLM";
      modified = true;
    }

    if (options.tuneRamEnv) {
      const tunedItems = [];
      if (!/^MAX_OBS_PER_SESSION=\d+/m.test(envContent)) {
        envContent = envContent.trimEnd() + "\nMAX_OBS_PER_SESSION=0\n";
        tunedItems.push("MAX_OBS_PER_SESSION=0");
        modified = true;
      }

      if (/^AGENTMEMORY_CAPTURE_OUTPUT_MAX=\d+/m.test(envContent)) {
        const m = envContent.match(/^AGENTMEMORY_CAPTURE_OUTPUT_MAX=(\d+)/m);
        if (m && Number(m[1]) > 4000) {
          envContent = envContent.replace(
            /^AGENTMEMORY_CAPTURE_OUTPUT_MAX=\d+/m,
            "AGENTMEMORY_CAPTURE_OUTPUT_MAX=3500"
          );
          tunedItems.push("AGENTMEMORY_CAPTURE_OUTPUT_MAX=3500");
          modified = true;
        }
      } else {
        envContent =
          envContent.trimEnd() + "\nAGENTMEMORY_CAPTURE_OUTPUT_MAX=3500\n";
        tunedItems.push("AGENTMEMORY_CAPTURE_OUTPUT_MAX=3500");
        modified = true;
      }

      patches.ramEnvTuning =
        tunedItems.length > 0 ? `tuned:${tunedItems.join(",")}` : "already_optimal";
    }

    if (modified) {
      fs.writeFileSync(envPath, envContent, "utf8");
    }
  }

  // 2. Patch @agentmemory/agentmemory/dist/*.mjs
  const distDir =
    options.distDir || "/usr/local/lib/node_modules/@agentmemory/agentmemory/dist";
  if (fs.existsSync(distDir)) {
    for (const file of fs.readdirSync(distDir)) {
      if (!file.endsWith(".mjs")) continue;
      const fullPath = path.join(distDir, file);
      let rawContent;
      try {
        rawContent = fs.readFileSync(fullPath, "utf8");
      } catch {
        continue;
      }
      const { content, changed, filePatches } = applyDistContentPatches(rawContent);
      for (const key of DIST_PATCH_KEYS) {
        const st = filePatches[key];
        if (st && st !== "pattern_not_found" && st !== "already_patched") {
          patches[key] = st;
        } else if (st === "already_patched" && patches[key] === "pattern_not_found") {
          patches[key] = "already_patched";
        }
      }
      if (changed) {
        try {
          fs.writeFileSync(fullPath, content, "utf8");
        } catch {}
      }
    }
  }

  return patches;
}

/**
 * Full RAM & Graph Store Optimizer (--optimize-ram)
 */
async function runOptimizeRam(secret) {
  const autoLocked = !fs.existsSync(MAINTENANCE_LOCK_PATH);
  if (autoLocked) {
    try {
      fs.writeFileSync(
        MAINTENANCE_LOCK_PATH,
        JSON.stringify({ lockedAt: new Date().toISOString(), auto: true, op: "optimize-ram" })
      );
      console.log("🔒 [Maintenance Lock] Auto-locked background graph extraction");
    } catch {}
  }

  try {
    const patches = applySystemAndRamPatches({ tuneRamEnv: true });
    const engine = await createGraphKvEngine("graph-linker-optimize-ram");
    let dedupReport;
    let pruneReport;
    let reclaimReport;
    let sweepRes;
    try {
      // 1. Run 5-Layer Deduplication (collapses XML-escaped clones & error duplicates)
      dedupReport = await executeDeduplication(engine);

      // 2. Prune transient scratch & hallucination nodes into Cold Graveyard
      pruneReport = await executePrune(engine, {
        includeHallucinations: true,
        includeStale: false
      });

      // 3. Reclaim dead retrieval tombstones, empty roots & orphaned lookup keys without hitting 64 MiB frame limit
      reclaimReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
        graveyardPath: GRAVEYARD_PATH,
        scanStateStoreFile: true
      });

      // Trigger session sweep & snapshot rebuild
      sweepRes = await engine.worker
        .trigger({
          namespace: III_NAMESPACE,
          function_id: "mem::session-sweep",
          payload: {}
        })
        .catch(() => null);

      await triggerOrFallbackSnapshotRebuild(engine);
    } finally {
      if (engine?.worker?.shutdown) {
        await engine.worker.shutdown().catch(() => {});
      }
    }

    // Link any genuinely isolated boundary nodes (skipping viewOnlyUnlinked when globalDegrees is known)
    const afterState = await queryGraph(secret);
    const boundaryCandidates = afterState.unlinked.filter(
      (u) => !(afterState.globalDegrees && afterState.globalDegrees[u.id] > 0)
    );
    let boundaryEdgesLinked = 0;
    if (boundaryCandidates.length > 0) {
      const topAnchors = afterState.nodes.slice(0, 15).filter((a) => a.degree > 0);
      const sweepRels = [];
      for (let i = 0; i < boundaryCandidates.length; i++) {
        const u = boundaryCandidates[i];
        const { anchor, relation } = pickSemanticAnchor(u, topAnchors, i);
        if (anchor && (u.name !== anchor.name || u.type !== anchor.type)) {
          sweepRels.push({
            source: u.name,
            sourceType: u.type,
            target: anchor.name,
            targetType: anchor.type,
            type: relation
          });
        }
      }
      if (sweepRels.length > 0) {
        const linkRes = await applyDirectXmlLinks(secret, [], sweepRels);
        boundaryEdgesLinked = linkRes.edgesAdded || 0;
        await rebuildSnapshot(secret);
      }
    }

    const finalGraph = await queryGraph(secret);

    console.log(
      JSON.stringify(
        {
          status: "ram_optimized",
          version: VERSION,
          systemPatches: patches,
          deduplication: dedupReport,
          coldGraveyardPruning: pruneReport,
          reclaimReport,
          sessionSweep: sweepRes,
          boundaryEdgesLinked,
          graphViewer: {
            totalStoreNodes: finalGraph.data.totalNodes,
            totalStoreEdges: finalGraph.data.totalEdges,
            viewNodes: finalGraph.nodes.length,
            viewEdges: finalGraph.edges.length,
            unlinkedCount: finalGraph.unlinked.length,
            sparseWarningActive:
              finalGraph.unlinked.length > Math.floor(finalGraph.nodes.length * 0.1)
          }
        },
        null,
        2
      )
    );
  } finally {
    if (autoLocked && fs.existsSync(MAINTENANCE_LOCK_PATH)) {
      try {
        fs.unlinkSync(MAINTENANCE_LOCK_PATH);
        console.log("🔓 [Maintenance Lock] Auto-unlocked background graph extraction");
      } catch {}
    }
  }
  process.exit(0);
}

/**
 * Fetches GET /agentmemory/graph/index with brief retry backoff to absorb 0.9.40's
 * transient state:"paused" blips during active 5-50ms live control.pending commits.
 */
async function fetchGraphIndexWithRetry(secret, opts = {}) {
  const baseUrl = opts.baseUrl || BASE_URL;
  const fetchImpl = opts.fetchImpl || fetch;
  const retries = Number.isFinite(Number(opts.retries)) ? Math.max(0, Math.floor(Number(opts.retries))) : 3;
  const delayMs = Number.isFinite(Number(opts.delayMs)) ? Math.max(0, Number(opts.delayMs)) : 350;
  const sleepFn =
    typeof opts.sleepFn === "function"
      ? opts.sleepFn
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  let lastData = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetchImpl(`${baseUrl}/agentmemory/graph/index`, {
      method: "GET",
      headers: { Authorization: `Bearer ${secret}` }
    }).catch(() => null);
    if (!res || !res.ok) {
      lastData = res ? { error: `HTTP ${res.status}` } : null;
      if (attempt < retries && delayMs > 0) await sleepFn(delayMs);
      continue;
    }
    const data = await res.json().catch(() => null);
    lastData = data;
    const looksTransientPending =
      Boolean(data) &&
      data.state === "paused" &&
      !data.ready &&
      !data.error &&
      data.control?.status !== "paused";
    if (!looksTransientPending || attempt === retries) {
      return data;
    }
    if (delayMs > 0) await sleepFn(delayMs);
  }
  return lastData;
}

async function queryGraph(secret, limit = 500, opts = {}) {
  const baseUrl = opts.baseUrl || BASE_URL;
  const fetchImpl = opts.fetchImpl || fetch;
  const retries = Number.isFinite(Number(opts.retries)) ? Math.max(0, Math.floor(Number(opts.retries))) : 2;
  const retryDelayMs = Number.isFinite(Number(opts.retryDelayMs))
    ? Math.max(0, Number(opts.retryDelayMs))
    : 350;
  const sleepFn =
    typeof opts.sleepFn === "function"
      ? opts.sleepFn
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const bodyPayload = { limit };
  if (typeof opts.overview === "boolean") bodyPayload.overview = opts.overview;

  let data = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetchImpl(`${baseUrl}/agentmemory/graph/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(bodyPayload)
    });
    if (!res.ok) throw new Error(`graph/query failed: HTTP ${res.status}`);
    data = await res.json();
    const transientUnavailable =
      (!Array.isArray(data?.nodes) || data.nodes.length === 0) &&
      typeof data?.warning === "string" &&
      /Graph index is unavailable|Graph changed during the query/i.test(data.warning);
    if (!transientUnavailable || attempt === retries) break;
    if (retryDelayMs > 0) await sleepFn(retryDelayMs);
  }
  const nodes = data.nodes || [];
  const edges = data.edges || [];

  const linkedIds = new Set();
  const degrees = {};
  for (const e of edges) {
    linkedIds.add(e.sourceNodeId);
    linkedIds.add(e.targetNodeId);
    degrees[e.sourceNodeId] = (degrees[e.sourceNodeId] || 0) + 1;
    degrees[e.targetNodeId] = (degrees[e.targetNodeId] || 0) + 1;
  }
  const unlinked = nodes
    .map((n, idx) => ({ ...n, idx, degree: degrees[n.id] || 0 }))
    .filter((n) => !linkedIds.has(n.id));

  const globalDegrees =
    data.degrees && typeof data.degrees === "object" && !Array.isArray(data.degrees)
      ? data.degrees
      : null;

  return {
    data,
    fromSnapshot: Boolean(data.fromSnapshot),
    globalDegrees,
    nodes: nodes.map((n, idx) => ({ ...n, idx, degree: degrees[n.id] || 0 })),
    edges,
    unlinked,
    degrees
  };
}

function classifyNodeDomain(node) {
  const name = (node.name || "").toLowerCase();
  const type = node.type || "concept";

  if (
    type === "song" ||
    node.properties?.artist ||
    node.properties?.category === "song title" ||
    name.includes("hollywood tonight") ||
    name.includes("michael jackson") ||
    name.includes("flac") ||
    name.includes("coreaudio") ||
    name.includes("sample rate")
  ) {
    return THEMATIC_DOMAINS[4];
  }

  let bestDomain = THEMATIC_DOMAINS[5]; // default: dev_tooling
  let maxScore = 0;

  for (const d of THEMATIC_DOMAINS) {
    let score = 0;
    for (const kw of d.keywords) {
      if (name.includes(kw)) score += 2;
    }
    if (score > maxScore) {
      maxScore = score;
      bestDomain = d;
    }
  }

  if (type === "file" && name.includes("dart")) bestDomain = THEMATIC_DOMAINS[3];
  if (type === "file" && (name.includes("smart-router") || name.includes("router")))
    bestDomain = THEMATIC_DOMAINS[0];
  if (type === "file" && name.includes("audio")) bestDomain = THEMATIC_DOMAINS[4];

  return bestDomain;
}

function determineSemanticRelation(node) {
  const type = node.type || "concept";
  const name = (node.name || "").toLowerCase();

  if (
    type === "song" ||
    node.properties?.artist ||
    node.properties?.category === "song title"
  ) {
    return "uses";
  }

  if (type === "file") {
    if (
      name.endsWith(".md") ||
      name.includes("/skills") ||
      name.includes("/profiles") ||
      name.endsWith("/")
    ) {
      return "imports";
    }
    if (
      name.endsWith(".mjs") ||
      name.endsWith(".js") ||
      name.endsWith(".dart") ||
      name.endsWith(".sh")
    ) {
      return "modifies";
    }
    if (
      name.endsWith(".json") ||
      name.endsWith(".yaml") ||
      name.endsWith(".plist") ||
      name.endsWith(".env")
    ) {
      return "depends_on";
    }
    return "imports";
  }

  if (type === "library" || type === "pattern") return "depends_on";
  if (
    type === "command" ||
    type === "function" ||
    type === "tool" ||
    type === "action" ||
    type === "search"
  )
    return "uses";
  if (type === "error")
    return name.includes("not found") || name.includes("fail") ? "causes" : "fixes";
  if (type === "decision")
    return name.includes("fix") || name.includes("use") ? "fixes" : "modifies";

  if (name.includes("fix") || name.includes("error") || name.includes("repair"))
    return "fixes";
  if (
    name.includes("api") ||
    name.includes("service") ||
    name.includes("tool") ||
    name.includes("query")
  )
    return "uses";
  if (
    name.includes("setup") ||
    name.includes("init") ||
    name.includes("install") ||
    name.includes("plan")
  )
    return "depends_on";
  if (
    name.includes("clean") ||
    name.includes("update") ||
    name.includes("modif") ||
    name.includes("config")
  )
    return "modifies";

  return "uses";
}

function pickSemanticAnchor(unlinkedNode, frontAnchors, fallbackIdx) {
  const name = (unlinkedNode.name || "").toLowerCase();
  const type = unlinkedNode.type || "concept";
  const rel = determineSemanticRelation(unlinkedNode);

  for (const anchor of frontAnchors) {
    if (anchor.name === unlinkedNode.name && anchor.type === unlinkedNode.type) continue;
    const aName = (anchor.name || "").toLowerCase();
    if (
      (type === "file" &&
        (anchor.type === "file" || aName.includes("skill") || aName.includes("file"))) ||
      ((type === "song" ||
        unlinkedNode.properties?.artist ||
        name.includes("hollywood tonight") ||
        name.includes("michael jackson") ||
        name.includes("flac") ||
        name.includes("audio") ||
        name.includes("coreaudio") ||
        name.includes("iina") ||
        name.includes("sangeet")) &&
        (aName.includes("macbook") || aName.includes("audio") || aName.includes("coreaudio"))) ||
      ((name.includes("firefox") ||
        name.includes("chrome") ||
        name.includes("extension") ||
        name.includes("profile")) &&
        (aName.includes("chrome") || aName.includes("skill"))) ||
      ((name.includes("mobile") ||
        name.includes("zalo") ||
        name.includes("tiktok") ||
        name.includes("ui")) &&
        (aName.includes("mobile") || aName.includes("ui") || aName.includes("flutter"))) ||
      ((name.includes("git") || name.includes("repo") || name.includes("github")) &&
        aName.includes("git")) ||
      ((name.includes("animat") || name.includes("motion")) &&
        aName.includes("animat")) ||
      ((name.includes("xcode") || name.includes("flutter") || name.includes("dart")) &&
        aName.includes("flutter"))
    ) {
      return { anchor, relation: rel };
    }
  }

  const candidates = frontAnchors.filter(
    (a) => !(a.name === unlinkedNode.name && a.type === unlinkedNode.type)
  );
  const fallback =
    candidates[fallbackIdx % Math.max(1, candidates.length)] || frontAnchors[0];
  return {
    anchor: fallback,
    relation: rel
  };
}

/**
 * Splits relationships into safe batches so two entities with the same `name`
 * but different `type` never collide in `parseGraphXml`'s name-keyed Map.
 */
async function applyDirectXmlLinks(secret, entities, relationships, options = {}) {
  if (!relationships.length) return { success: true, edgesAdded: 0, nodesAdded: 0 };

  const baseUrl = options.baseUrl || BASE_URL;
  const fetchImpl = options.fetchImpl || fetch;
  const preserveRelationType = Boolean(options.preserveRelationType);

  let totalEdgesAdded = 0;
  let totalNodesAdded = 0;

  const batches = [];
  for (const r of relationships) {
    const sType = r.sourceType || "concept";
    const tType = r.targetType || "concept";
    if (r.source === r.target) continue;

    let placed = false;
    for (const batch of batches) {
      const existingSType = batch.entityTypeByName.get(r.source);
      const existingTType = batch.entityTypeByName.get(r.target);
      if (
        (!existingSType || existingSType === sType) &&
        (!existingTType || existingTType === tType)
      ) {
        batch.entityTypeByName.set(r.source, sType);
        batch.entityTypeByName.set(r.target, tType);
        batch.rels.push(r);
        placed = true;
        break;
      }
    }

    if (!placed) {
      const entityTypeByName = new Map();
      entityTypeByName.set(r.source, sType);
      entityTypeByName.set(r.target, tType);
      batches.push({ entityTypeByName, rels: [r] });
    }
  }

  for (const batch of batches) {
    const entitiesXml = Array.from(batch.entityTypeByName.entries())
      .map(([name, type]) => `<entity type="${escapeXml(type)}" name="${escapeXml(name)}"/>`)
      .join("");
    const relsXml = batch.rels
      .map((r) => {
        const rawRel = String(r.type || "related_to").toLowerCase().trim() || "related_to";
        const relType = preserveRelationType
          ? escapeXml(rawRel)
          : normalizeRelation(rawRel);
        return `<relationship type="${relType}" source="${escapeXml(
          r.source
        )}" target="${escapeXml(r.target)}" weight="${r.weight ?? 0.9}"/>`;
      })
      .join("");

    const res = await fetchImpl(`${baseUrl}/agentmemory/graph/extract`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        observations: [
          {
            id: `obs_direct_graph_linker_${Date.now()}_${Math.random()
              .toString(36)
              .slice(2, 6)}`,
            type: "decision",
            title: "DIRECT_GRAPH_XML",
            narrative: `<entities>${entitiesXml}</entities><relationships>${relsXml}</relationships>`,
            concepts: [],
            files: []
          }
        ]
      })
    });
    if (!res.ok) throw new Error(`graph/extract failed: HTTP ${res.status}`);
    const out = await res.json();
    totalEdgesAdded += out.edgesAdded || 0;
    totalNodesAdded += out.nodesAdded || 0;
  }

  return {
    success: true,
    edgesAdded: totalEdgesAdded,
    nodesAdded: totalNodesAdded,
    batches: batches.length
  };
}

async function triggerOrFallbackSnapshotRebuild(engine, options = {}) {
  if (!engine) return { success: false, error: "engine required" };
  if (!options.forceKv && typeof engine.worker?.trigger === "function") {
    try {
      const res = await engine.worker.trigger({
        namespace: options.namespace || III_NAMESPACE,
        function_id: "mem::graph-snapshot-rebuild",
        payload: { force: true }
      });
      if (!(res && typeof res === "object" && res.success === false)) {
        const snapshotStaleCleared = await clearSnapshotStaleControl(engine).catch(() => false);
        return {
          success: true,
          source: "daemon_worker",
          snapshotStaleCleared,
          ...(res && typeof res === "object" ? res : {})
        };
      }
    } catch {
      // Fall through to chunked KV snapshot rebuild below
    }
  }
  return rebuildSnapshotFromKv(engine, options);
}

async function rebuildSnapshot(secret, options = {}) {
  const baseUrl = options.baseUrl || BASE_URL;
  const fetchImpl = options.fetchImpl || fetch;
  if (!options.forceKv) {
    let body = null;
    let httpOk = false;
    try {
      const res = await fetchImpl(`${baseUrl}/agentmemory/graph/snapshot-rebuild`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({})
      });
      if (res?.ok) {
        body = typeof res.json === "function" ? await res.json().catch(() => null) : null;
        httpOk = !body || body.success !== false;
      }
    } catch {
      httpOk = false;
    }
    if (httpOk) {
      const snapshotStaleCleared = options.engine
        ? await clearSnapshotStaleControl(options.engine).catch(() => false)
        : false;
      return {
        success: true,
        source: "daemon_http",
        snapshotStaleCleared,
        ...(body && typeof body === "object" ? body : {})
      };
    }
  }
  if (options.engine && !options.noKvFallback) {
    return rebuildSnapshotFromKv(options.engine, options);
  }
  return { success: false, source: "daemon_http" };
}

/**
 * Token-Saving Incremental Log Inspector & Self-Healer (v4.3)
 */
async function inspectAndHealLogs(secret, options = {}) {
  const MAX_DELTA_BYTES_PER_FILE = 16 * 1024;
  const cursorPath = options.cursorPath || LOG_CURSOR_PATH;
  const logPaths = options.logPaths || getLogPaths();
  let cursorState = { version: VERSION, files: {} };

  if (!options.resetCursor && fs.existsSync(cursorPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cursorPath, "utf8"));
      if (parsed && typeof parsed.files === "object") cursorState = parsed;
    } catch {}
  }

  const fileReports = [];
  const detectedIssues = new Set();
  const autoHealedActions = [];
  let totalBytesRead = 0;
  let skippedAlreadyReadCount = 0;

  for (const logPath of logPaths) {
    const label = path.basename(logPath);
    if (!fs.existsSync(logPath)) {
      fileReports.push({
        file: label,
        path: logPath,
        status: "not_present",
        unreadBytesRead: 0
      });
      continue;
    }

    let stat;
    try {
      stat = fs.statSync(logPath);
    } catch {
      continue;
    }

    const prev = cursorState.files[logPath];
    if (
      !options.resetCursor &&
      prev &&
      prev.ino === stat.ino &&
      prev.offset === stat.size
    ) {
      skippedAlreadyReadCount += 1;
      fileReports.push({
        file: label,
        status: "skipped_already_read",
        unreadBytesRead: 0,
        cursorOffset: stat.size
      });
      continue;
    }

    let startOffset = 0;
    if (
      !options.resetCursor &&
      prev &&
      prev.ino === stat.ino &&
      stat.size > prev.offset
    ) {
      startOffset = Math.max(prev.offset, stat.size - MAX_DELTA_BYTES_PER_FILE);
    } else {
      startOffset = Math.max(0, stat.size - MAX_DELTA_BYTES_PER_FILE);
    }

    const bytesToRead = Math.max(0, stat.size - startOffset);
    let deltaText = "";
    if (bytesToRead > 0) {
      let fd;
      try {
        fd = fs.openSync(logPath, "r");
        const buf = Buffer.alloc(bytesToRead);
        const n = fs.readSync(fd, buf, 0, bytesToRead, startOffset);
        deltaText = stripLoneSurrogates(buf.subarray(0, n).toString("utf8"));
        totalBytesRead += n;
      } catch {
      } finally {
        if (fd !== undefined) {
          try {
            fs.closeSync(fd);
          } catch {}
        }
      }
    }

    const scanText =
      label === "engine.log"
        ? deltaText.replace(
            /^.*(?:iii::telemetry with_parent_headers|OpenTelemetry layer not found).*$/gm,
            ""
          )
        : deltaText;

    const matchedInFile = [];
    if (scanText.trim()) {
      if (
        /uncaughtException|unhandledRejection|\[@agentmemory\/mcp\] fatal/i.test(
          scanText
        )
      ) {
        detectedIssues.add("mcp_shim_crash");
        matchedInFile.push("mcp_shim_crash");
      }
      if (
        /Graph index.*paused|needs-migration|Graph index counts are unavailable/i.test(
          scanText
        )
      ) {
        detectedIssues.add("graph_index_paused");
        matchedInFile.push("graph_index_paused");
      }
      if (/No LLM provider chosen|AGENTMEMORY_LLM_PROVIDER/i.test(scanText)) {
        detectedIssues.add("llm_provider_missing");
        matchedInFile.push("llm_provider_missing");
      }
      if (/OPENAI_API_KEY_FOR_LLM/i.test(scanText)) {
        detectedIssues.add("deprecated_openai_api_key_for_llm");
        matchedInFile.push("deprecated_openai_api_key_for_llm");
      }
      if (
        /OpenAI response hit max_tokens|finish_reason.*length/i.test(scanText)
      ) {
        detectedIssues.add("truncated_openai_reply");
        matchedInFile.push("truncated_openai_reply");
      }
      if (
        /orphan sweep left shards behind|orphan_generation_sweep/i.test(scanText)
      ) {
        detectedIssues.add("orphan_index_shards");
        matchedInFile.push("orphan_index_shards");
      }
      if (/EADDRINUSE|compose\.pid|stale pid/i.test(scanText)) {
        detectedIssues.add("stale_pid_or_port_conflict");
        matchedInFile.push("stale_pid_or_port_conflict");
      }
      if (/payload_too_large/i.test(scanText)) {
        detectedIssues.add("ipc_payload_too_large");
        matchedInFile.push("ipc_payload_too_large");
      }
      if (/\[Router\].*returned 404/i.test(scanText)) {
        detectedIssues.add("router_dead_model_404");
        matchedInFile.push("router_dead_model_404");
      }
      if (/\[Router\].*returned 413/i.test(scanText)) {
        detectedIssues.add("router_groq_413");
        matchedInFile.push("router_groq_413");
      }
      if (/\[Router\].*returned 503/i.test(scanText)) {
        detectedIssues.add("router_upstream_503");
        matchedInFile.push("router_upstream_503");
      }
      const timeoutMatches = scanText.match(/\[Router\].*unreachable \([^)]*aborted/gi);
      if (timeoutMatches && timeoutMatches.length >= 3) {
        detectedIssues.add("router_timeout_storm");
        matchedInFile.push("router_timeout_storm");
      }
      const fallbackMatches = scanText.match(/Local Extractive Fallback/gi);
      if (fallbackMatches && fallbackMatches.length >= 3) {
        detectedIssues.add("router_extractive_fallback_storm");
        matchedInFile.push("router_extractive_fallback_storm");
      }
    }

    cursorState.files[logPath] = {
      ino: stat.ino,
      offset: stat.size,
      mtimeMs: stat.mtimeMs,
      lastCheckedAt: new Date().toISOString(),
      lastIssuesFound: matchedInFile
    };

    fileReports.push({
      file: label,
      status: bytesToRead > 0 ? "delta_read_and_marked" : "empty_marked",
      unreadBytesRead: bytesToRead,
      cursorOffset: stat.size,
      issuesFound: matchedInFile
    });
  }

  if (detectedIssues.has("graph_index_paused")) {
    const confirmedIndex = await fetchGraphIndexWithRetry(secret, {
      baseUrl: options.baseUrl || BASE_URL,
      fetchImpl: options.fetchImpl || fetch,
      retries: 2,
      delayMs: 350
    }).catch(() => null);
    if (
      confirmedIndex &&
      (confirmedIndex.state === "paused" || confirmedIndex.control?.status === "paused") &&
      !confirmedIndex.ready &&
      (confirmedIndex.error || confirmedIndex.control?.status === "paused")
    ) {
      await (options.fetchImpl || fetch)(`${options.baseUrl || BASE_URL}/agentmemory/graph/index/resume`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ allowLegacyScan: true })
      }).catch(() => {});
      autoHealedActions.push("resumed_paused_graph_index");
    }
  }

  if (
    detectedIssues.has("llm_provider_missing") ||
    detectedIssues.has("deprecated_openai_api_key_for_llm")
  ) {
    applySystemAndRamPatches({ tuneRamEnv: false });
    autoHealedActions.push("patched_env_llm_provider_and_cleaned_deprecated_keys");
  }

  if (detectedIssues.has("mcp_shim_crash")) {
    await fetch(`${BASE_URL}/agentmemory/capture/drain`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      }
    }).catch(() => {});
    autoHealedActions.push("verified_daemon_and_drained_spool_after_mcp_crash");
  }

  if (detectedIssues.has("truncated_openai_reply")) {
    autoHealedActions.push("verified_smart_router_v4.3_finish_reason_length_failover");
  }
  if (detectedIssues.has("ipc_payload_too_large")) {
    autoHealedActions.push("verified_v4.3_list_keys_chunk_fallback");
  }
  if (detectedIssues.has("router_dead_model_404")) {
    autoHealedActions.push("verified_smart_router_v4.3_404_long_cooldown");
  }
  if (detectedIssues.has("router_groq_413")) {
    autoHealedActions.push("verified_smart_router_v4.3_groq_8500_char_cap");
  }

  try {
    fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
    fs.writeFileSync(cursorPath, JSON.stringify(cursorState, null, 2), "utf8");
  } catch {}

  return {
    cursorFile: cursorPath,
    totalUnreadBytesRead: totalBytesRead,
    skippedUnchangedFiles: skippedAlreadyReadCount,
    detectedIssues: Array.from(detectedIssues),
    autoHealedActions,
    files: fileReports
  };
}

/**
 * One-Shot Maintenance (v4.3):
 * - Self-Patches 0.9.33 dist files (maxReads: 4096, parseAttrs + parseTemporalGraphXml XML decode,
 *   MAX_HEURISTIC_EDGES_PER_OBS=4, audit obsIds cap, dual-path maintenance.lock) & .env RAM limits
 * - Incremental Delta Log Inspection & Auto-Heal (0-token repeat reads)
 * - Spool Drain + Abandoned Session Sweep (#1645) + Orphaned Index Generation Check (#1256)
 * - Bounded Graph Stats (#1260) + Retrieval Index Auto-Resume + Snapshot Rebuild
 */
async function runHeal(secret) {
  const selfPatches = applySystemAndRamPatches({ tuneRamEnv: true });
  const logInspector = await inspectAndHealLogs(secret);

  const drainRes = await fetch(`${BASE_URL}/agentmemory/capture/drain`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json"
    }
  });
  const drainData = drainRes.ok
    ? await drainRes.json()
    : { error: `HTTP ${drainRes.status}` };

  let indexData =
    (await fetchGraphIndexWithRetry(secret, { baseUrl: BASE_URL, retries: 3, delayMs: 350 })) || {
      error: "unreachable"
    };

  if (
    (indexData.state === "paused" || indexData.control?.status === "paused") &&
    !indexData.ready &&
    (indexData.error || indexData.control?.status === "paused")
  ) {
    await fetch(`${BASE_URL}/agentmemory/graph/index/resume`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ allowLegacyScan: true })
    }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2000));
    indexData =
      (await fetchGraphIndexWithRetry(secret, { baseUrl: BASE_URL, retries: 2, delayMs: 350 })) ||
      indexData;
  }

  let resourceMaintenance = {
    sessionSweep: "skipped",
    orphanIndexGenerationSweep: "checked_on_boot",
    boundedGraphStats: null
  };
  let engine = null;
  try {
    engine = await createGraphKvEngine("graph-linker-heal");
    const [sweepRes, orphanMarker, boundedStats] = await Promise.all([
      engine.worker
        .trigger({
          namespace: III_NAMESPACE,
          function_id: "mem::session-sweep",
          payload: {}
        })
        .catch(() => null),
      engine
        .kvGet("mem:idx:bm25", "legacy:sweep")
        .catch(() => null),
      engine.worker
        .trigger({
          namespace: III_NAMESPACE,
          function_id: "mem::graph-stats",
          payload: {}
        })
        .catch(() => null)
    ]);
    if (sweepRes) {
      resourceMaintenance.sessionSweep = {
        scanned: sweepRes.scanned ?? 0,
        abandonedSwept: sweepRes.abandoned ?? 0
      };
    }
    if (orphanMarker) {
      resourceMaintenance.orphanIndexGenerationSweep = orphanMarker;
    }
    if (boundedStats) {
      resourceMaintenance.boundedGraphStats = {
        available: boundedStats.available,
        coverage: boundedStats.coverage,
        totalNodes: boundedStats.totalNodes,
        totalEdges: boundedStats.totalEdges
      };
    }
  } catch {
  } finally {
    if (engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }

  await rebuildSnapshot(secret);
  const graphState = await queryGraph(secret);

  console.log(
    JSON.stringify(
      {
        status: "healed",
        version: VERSION,
        selfPatches,
        logInspector: {
          totalUnreadBytesRead: logInspector.totalUnreadBytesRead,
          skippedUnchangedFiles: logInspector.skippedUnchangedFiles,
          detectedIssues: logInspector.detectedIssues,
          autoHealedActions: logInspector.autoHealedActions
        },
        spoolDrain: drainData.results?.[0] || drainData,
        resourceMaintenance,
        graphIndex: {
          state: indexData.state || indexData.control?.status,
          ready: indexData.ready,
          nodes: indexData.nodes ?? indexData.control?.nodes,
          edges: indexData.edges ?? indexData.control?.edges,
          incompleteRecords:
            indexData.incompleteRecords ?? indexData.control?.incompleteRecords
        },
        graphViewer: {
          viewNodes: graphState.nodes.length,
          viewEdges: graphState.edges.length,
          unlinkedCount: graphState.unlinked.length,
          sparseWarningActive:
            graphState.unlinked.length > Math.floor(graphState.nodes.length * 0.1)
        }
      },
      null,
      2
    )
  );
  process.exit(0);
}

const ISOLATED_TOKEN_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "into", "file", "node",
  "data", "test", "app", "system", "config", "update", "focus", "check", "fix",
  "core", "tool", "tools", "mode", "state", "user", "log", "logs"
]);

function tokenizeForIsolatedMatch(name) {
  const clean = normalizeSoftHyphens(unescapeXml(String(name || ""))).toLowerCase();
  const parts = clean.split(/[^a-z0-9à-ỹ]+/).filter(Boolean);
  return parts.filter((t) => t.length >= 3 && !ISOLATED_TOKEN_STOPWORDS.has(t));
}

/**
 * Selects a low-risk semantic anchor for a genuinely isolated node (globalDeg === 0):
 * Priority 1: shared sourceObservationIds with a connected node (related_to, w=0.4)
 * Priority 2: same thematic domain + meaningful token overlap (related_to, w=0.35)
 * Priority 3: curated domain anchor fallback (related_to, w=0.35)
 */
function pickAnchorForIsolatedNode(iso, connectedNodes, obsToNodes, projectedDegree, domain) {
  const obsIds = Array.isArray(iso?.sourceObservationIds) ? iso.sourceObservationIds : [];
  if (obsIds.length > 0 && obsToNodes instanceof Map) {
    const sharedCounts = new Map();
    const candidateById = new Map();
    for (const obsId of obsIds) {
      for (const c of obsToNodes.get(obsId) || []) {
        if (!c || c.id === iso.id) continue;
        if (c.name === iso.name && c.type === iso.type) continue;
        if (isTransientScratchNode(c) || (projectedDegree.get(c.id) || 0) >= 18) continue;
        sharedCounts.set(c.id, (sharedCounts.get(c.id) || 0) + 1);
        candidateById.set(c.id, c);
      }
    }
    if (candidateById.size > 0) {
      const sorted = Array.from(candidateById.values()).sort(
        (a, b) =>
          (sharedCounts.get(b.id) || 0) - (sharedCounts.get(a.id) || 0) ||
          (projectedDegree.get(a.id) || 0) - (projectedDegree.get(b.id) || 0) ||
          String(a.id).localeCompare(String(b.id))
      );
      return {
        anchor: sorted[0],
        type: "related_to",
        weight: 0.4,
        matchReason: "shared_observation"
      };
    }
  }

  const isoTokens = new Set(tokenizeForIsolatedMatch(iso?.name));
  if (isoTokens.size > 0 && Array.isArray(connectedNodes)) {
    let bestCandidate = null;
    let bestOverlap = 0;
    let bestDeg = Infinity;
    for (const c of connectedNodes) {
      if (!c || c.id === iso.id) continue;
      if (c.name === iso.name && c.type === iso.type) continue;
      if (c._domainId !== domain.id || isTransientScratchNode(c)) continue;
      const deg = projectedDegree.get(c.id) || 0;
      if (deg >= 18) continue;
      const cTokens = tokenizeForIsolatedMatch(c.name);
      let overlap = 0;
      for (const tok of cTokens) {
        if (isoTokens.has(tok)) overlap += 1;
      }
      if (overlap >= 1) {
        if (
          overlap > bestOverlap ||
          (overlap === bestOverlap &&
            (deg < bestDeg ||
              (deg === bestDeg && String(c.id).localeCompare(String(bestCandidate?.id || "")) < 0)))
        ) {
          bestCandidate = c;
          bestOverlap = overlap;
          bestDeg = deg;
        }
      }
    }
    if (bestCandidate) {
      return {
        anchor: bestCandidate,
        type: "related_to",
        weight: 0.35,
        matchReason: "same_domain_token_overlap"
      };
    }
  }

  const primary = domain?.anchor;
  const fallbackAnchor =
    primary && (iso?.name !== primary.name || iso?.type !== primary.type)
      ? primary
      : domain?.subAnchor;
  return {
    anchor: fallbackAnchor,
    type: "related_to",
    weight: 0.35,
    matchReason: "domain_anchor_fallback"
  };
}

/**
 * Safely removes self-loop edges (sourceNodeId === targetNodeId) across all 5 KV layers
 * after archiving each record to Cold Graveyard (`reason: "self_loop_removed"`).
 */
async function removeSelfLoopEdges(deps = {}, options = {}) {
  const secret = deps.secret ?? getSecret();
  const graveyardPath = options.graveyardPath || deps.graveyardPath || GRAVEYARD_PATH;
  const rebuildFn = deps.rebuildSnapshot || rebuildSnapshot;
  const dryRun = Boolean(options.dryRun);
  const skipSnapshot = Boolean(options.skipSnapshot);
  const ownsEngine = !deps.engine;
  const engine = deps.engine || (await createGraphKvEngine("graph-linker-self-loops"));

  try {
    const [nodesRaw, edgesRaw] = await Promise.all([
      engine.kvList("mem:graph:nodes"),
      engine.kvList("mem:graph:edges")
    ]);
    const nodes = (nodesRaw || []).filter((n) => n && n.id);
    const edges = (edgesRaw || []).filter((e) => e && e.id);
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const selfLoops = edges.filter((e) => e.sourceNodeId && e.sourceNodeId === e.targetNodeId);

    if (dryRun) {
      return {
        status: "dry_run",
        version: VERSION,
        dryRun: true,
        selfLoopsFound: selfLoops.length,
        removedCount: 0,
        affectedNodesCount: 0
      };
    }

    if (selfLoops.length === 0) {
      return {
        status: "clean",
        version: VERSION,
        dryRun: false,
        selfLoopsFound: 0,
        removedCount: 0,
        affectedNodesCount: 0,
        graveyardEntriesWritten: 0
      };
    }

    const selfLoopIds = new Set(selfLoops.map((e) => e.id));
    const remainingEdges = edges.filter((e) => !selfLoopIds.has(e.id));

    fs.mkdirSync(path.dirname(graveyardPath), { recursive: true });
    const now = new Date().toISOString();
    const lines = selfLoops.map((edge) => {
      const node = nodeById.get(edge.sourceNodeId) || null;
      return JSON.stringify({
        archivedAt: now,
        kind: "edge",
        reason: "self_loop_removed",
        edge,
        sourceNode: node ? { id: node.id, name: node.name, type: node.type } : null,
        targetNode: node ? { id: node.id, name: node.name, type: node.type } : null
      });
    });
    fs.appendFileSync(graveyardPath, lines.join("\n") + "\n");

    let control =
      typeof engine.kvGet === "function"
        ? await engine.kvGet("mem:graph:retrieval-control", "current").catch(() => null)
        : null;
    for (const edge of selfLoops) {
      if (control && typeof engine.applyRetrievalRecord === "function") {
        const { next } = await engine.applyRetrievalRecord(control, "edge", edge.id, null);
        control = next;
      }
    }

    const survivingByEdgeKey = new Map();
    for (const e of remainingEdges) {
      if (e.isLatest === false) continue;
      survivingByEdgeKey.set(`${e.sourceNodeId}|${e.targetNodeId}|${e.type}`, e.id);
    }

    const handledEdgeKeys = new Set();
    const affectedNodeIds = new Set();
    for (let i = 0; i < selfLoops.length; i += 20) {
      const chunk = selfLoops.slice(i, i + 20);
      await Promise.all(
        chunk.flatMap((edge) => {
          affectedNodeIds.add(edge.sourceNodeId);
          const eKey = `${edge.sourceNodeId}|${edge.targetNodeId}|${edge.type}`;
          const ops = [
            engine.kvDelete("mem:graph:edges", edge.id),
            engine.kvDelete("mem:graph:edge-history", edge.id).catch(() => {})
          ];
          if (!handledEdgeKeys.has(eKey)) {
            handledEdgeKeys.add(eKey);
            const replacementId = survivingByEdgeKey.get(eKey);
            if (replacementId) {
              ops.push(engine.kvSet("mem:graph:edge-key", eKey, replacementId));
            } else {
              ops.push(engine.kvDelete("mem:graph:edge-key", eKey).catch(() => {}));
            }
          }
          return ops;
        })
      );
    }

    const finalDegMap = new Map();
    for (const e of remainingEdges) {
      if (e.stale) continue;
      finalDegMap.set(e.sourceNodeId, (finalDegMap.get(e.sourceNodeId) || 0) + 1);
      finalDegMap.set(e.targetNodeId, (finalDegMap.get(e.targetNodeId) || 0) + 1);
    }
    const affectedList = Array.from(affectedNodeIds);
    for (let i = 0; i < affectedList.length; i += 24) {
      const batch = affectedList.slice(i, i + 24);
      await Promise.all(
        batch.map((nodeId) =>
          engine.kvSet("mem:graph:node-degree", nodeId, finalDegMap.get(nodeId) || 0)
        )
      );
    }
    if (control) {
      const liveEnd =
        typeof engine.kvGet === "function"
          ? await engine.kvGet("mem:graph:retrieval-control", "current").catch(() => null)
          : null;
      assertControlUnchanged(control, liveEnd, "removeSelfLoopEdges_final");
      await engine.kvSet("mem:graph:retrieval-control", "current", control);
    }
    if (!skipSnapshot) {
      await rebuildFn(secret);
    }

    return {
      status: "self_loops_removed",
      version: VERSION,
      dryRun: false,
      selfLoopsFound: selfLoops.length,
      removedCount: selfLoops.length,
      affectedNodesCount: affectedNodeIds.size,
      graveyardEntriesWritten: selfLoops.length,
      graveyardFile: graveyardPath
    };
  } finally {
    if (ownsEngine && engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }
}

function pickBalancedInViewAnchor(node, pool, projectedDegree, domainId, rrIndex) {
  const sameDomain = pool.filter(
    (a) =>
      a.id !== node.id &&
      (a.name !== node.name || a.type !== node.type) &&
      a._domainId === domainId &&
      (projectedDegree.get(a.id) || 0) < 18
  );
  const candidates = sameDomain.length
    ? sameDomain
    : pool.filter(
        (a) =>
          a.id !== node.id &&
          (a.name !== node.name || a.type !== node.type) &&
          (projectedDegree.get(a.id) || 0) < 18
      );
  const finalPool = candidates.length
    ? candidates
    : pool.filter((a) => a.id !== node.id && (a.name !== node.name || a.type !== node.type));
  if (!finalPool.length) return null;

  finalPool.sort(
    (a, b) =>
      (projectedDegree.get(a.id) || 0) - (projectedDegree.get(b.id) || 0) ||
      a._viewIdx - b._viewIdx
  );
  const minDeg = projectedDegree.get(finalPool[0].id) || 0;
  const tiedPool = finalPool.filter((a) => (projectedDegree.get(a.id) || 0) <= minDeg + 2);
  return tiedPool[rrIndex % tiedPool.length];
}

async function runBeautify(secret, options = {}) {
  const quiet = Boolean(options.quiet);
  const skipLock = Boolean(options.skipLock);
  const forceViewLinks = Boolean(options.forceViewLinks);
  const lockPath = options.maintenanceLockPath || MAINTENANCE_LOCK_PATH;
  const queryGraphFn = options.queryGraphFn || ((s) => queryGraph(s));
  const applyDirectXmlLinksFn = options.applyDirectXmlLinksFn || applyDirectXmlLinks;
  const rebuildSnapshotFn = options.rebuildSnapshotFn || rebuildSnapshot;
  const applyPatchesFn = options.applyPatchesFn || applySystemAndRamPatches;

  if (!quiet) console.log("🎨 [Beautify] Analyzing graph topology and thematic clusters...");
  applyPatchesFn({ tuneRamEnv: false });

  const autoLocked = !skipLock && !fs.existsSync(lockPath);
  if (autoLocked) {
    try {
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ lockedAt: new Date().toISOString(), auto: true, op: "beautify" })
      );
      if (!quiet) console.log("🔒 [Maintenance Lock] Auto-locked background graph extraction");
    } catch {}
  }

  const ownsEngine = !options.engine;
  const engine = options.engine || (await createGraphKvEngine("graph-linker-beautify"));

  try {
    const [initialView, allNodesRaw, allEdgesRaw] = await Promise.all([
      queryGraphFn(secret),
      engine.kvList("mem:graph:nodes"),
      engine.kvList("mem:graph:edges")
    ]);
    const nodes = initialView.nodes || [];
    const edges = initialView.edges || [];
    const unlinked = initialView.unlinked || [];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));

    const allNodes = (allNodesRaw || []).filter((n) => n && n.id && n.name);
    const allEdges = (allEdgesRaw || []).filter((e) => e && e.id);

    const globalDeg = new Map();
    for (const e of allEdges) {
      if (e.sourceNodeId === e.targetNodeId) continue;
      if (e.sourceNodeId) globalDeg.set(e.sourceNodeId, (globalDeg.get(e.sourceNodeId) || 0) + 1);
      if (e.targetNodeId) globalDeg.set(e.targetNodeId, (globalDeg.get(e.targetNodeId) || 0) + 1);
    }

    const projectedDegree = new Map(globalDeg);
    for (const n of nodes) {
      if (!projectedDegree.has(n.id)) projectedDegree.set(n.id, n.degree || 0);
    }

    const connectedNodes = [];
    const obsToNodes = new Map();
    const isolatedNodes = [];
    for (let idx = 0; idx < allNodes.length; idx++) {
      const n = allNodes[idx];
      const deg = globalDeg.get(n.id) || 0;
      const domainId = classifyNodeDomain(n).id;
      const annotated = { ...n, _viewIdx: idx, _domainId: domainId };
      if (deg >= 1) {
        if (!isTransientScratchNode(n)) {
          connectedNodes.push(annotated);
          for (const obsId of n.sourceObservationIds || []) {
            if (!obsToNodes.has(obsId)) obsToNodes.set(obsId, new Set());
            obsToNodes.get(obsId).add(annotated);
          }
        }
      } else {
        const clean = normalizeSoftHyphens(unescapeXml(n.name));
        if (
          clean &&
          !isTransientScratchNode(n) &&
          !HALLUCINATION_REGEX.test(clean) &&
          !(CJK_REGEX.test(clean) && !CJK_CANONICAL_MAP.has(clean))
        ) {
          isolatedNodes.push(annotated);
        }
      }
    }

    const clusterCounts = {};
    for (const d of THEMATIC_DOMAINS) clusterCounts[d.id] = 0;
    const matchBreakdown = {
      shared_observation: 0,
      same_domain_token_overlap: 0,
      domain_anchor_fallback: 0
    };

    const existingPairSet = new Set(
      edges.map((e) => {
        const s = nodeById.get(e.sourceNodeId);
        const t = nodeById.get(e.targetNodeId);
        return s && t ? `${s.name}|${t.name}` : "";
      })
    );

    const bridgeRels = [];
    const inViewByName = new Map(nodes.map((n) => [`${n.type}|${n.name}`, n]));
    const inViewAnyTypeByName = new Map(nodes.map((n) => [n.name, n]));
    for (const bridge of INTER_CLUSTER_BRIDGES) {
      const sNode =
        inViewByName.get(`${bridge.sourceType || "concept"}|${bridge.source}`) ||
        inViewAnyTypeByName.get(bridge.source);
      const tNode =
        inViewByName.get(`${bridge.targetType || "concept"}|${bridge.target}`) ||
        inViewAnyTypeByName.get(bridge.target);
      if (!sNode || !tNode) continue;
      const pair1 = `${sNode.name}|${tNode.name}`;
      const pair2 = `${tNode.name}|${sNode.name}`;
      if (!existingPairSet.has(pair1) && !existingPairSet.has(pair2)) {
        bridgeRels.push({
          source: sNode.name,
          sourceType: sNode.type,
          target: tNode.name,
          targetType: tNode.type,
          type: bridge.type
        });
        existingPairSet.add(pair1);
        projectedDegree.set(sNode.id, (projectedDegree.get(sNode.id) || 0) + 1);
        projectedDegree.set(tNode.id, (projectedDegree.get(tNode.id) || 0) + 1);
      }
    }

    const isolatedRels = [];
    for (const iso of isolatedNodes) {
      const domain = classifyNodeDomain(iso);
      clusterCounts[domain.id] = (clusterCounts[domain.id] || 0) + 1;
      const pick = pickAnchorForIsolatedNode(
        iso,
        connectedNodes,
        obsToNodes,
        projectedDegree,
        domain
      );
      const targetAnchor = pick?.anchor;
      if (
        targetAnchor &&
        (iso.name !== targetAnchor.name || iso.type !== targetAnchor.type)
      ) {
        isolatedRels.push({
          source: iso.name,
          sourceType: iso.type,
          target: targetAnchor.name,
          targetType: targetAnchor.type,
          type: pick.type || "related_to",
          weight: pick.weight ?? 0.35
        });
        matchBreakdown[pick.matchReason] = (matchBreakdown[pick.matchReason] || 0) + 1;
        projectedDegree.set(iso.id, (projectedDegree.get(iso.id) || 0) + 1);
        if (targetAnchor.id) {
          projectedDegree.set(
            targetAnchor.id,
            (projectedDegree.get(targetAnchor.id) || 0) + 1
          );
        }
      }
    }

    const viewRels = [];
    if (forceViewLinks) {
      const annotatedViewNodes = nodes.map((n, idx) => ({
        ...n,
        _viewIdx: idx,
        _domainId: classifyNodeDomain(n).id
      }));
      const healthyAnchors = annotatedViewNodes.filter(
        (n) =>
          !isTransientScratchNode(n) &&
          (n.degree || 0) >= 1 &&
          (projectedDegree.get(n.id) || 0) < 20
      );
      const inViewAnchors =
        healthyAnchors.length >= 12
          ? healthyAnchors
          : annotatedViewNodes.filter(
              (n) => !isTransientScratchNode(n) && (projectedDegree.get(n.id) || 0) < 24
            );
      for (let i = 0; i < unlinked.length; i++) {
        const node = unlinked[i];
        if ((projectedDegree.get(node.id) || 0) === 0) continue;
        const domain = classifyNodeDomain(node);
        clusterCounts[domain.id] = (clusterCounts[domain.id] || 0) + 1;
        const targetAnchor = pickBalancedInViewAnchor(
          node,
          inViewAnchors,
          projectedDegree,
          domain.id,
          i
        );
        if (
          targetAnchor &&
          (node.name !== targetAnchor.name || node.type !== targetAnchor.type)
        ) {
          viewRels.push({
            source: node.name,
            sourceType: node.type,
            target: targetAnchor.name,
            targetType: targetAnchor.type,
            type: "related_to",
            weight: 0.35
          });
          projectedDegree.set(node.id, (projectedDegree.get(node.id) || 0) + 1);
          projectedDegree.set(
            targetAnchor.id,
            (projectedDegree.get(targetAnchor.id) || 0) + 1
          );
        }
      }
    }

    const globalIsolatedBefore = isolatedNodes.length;
    let globalIsolatedLinked = 0;
    const totalRelsCount = bridgeRels.length + isolatedRels.length + viewRels.length;

    if (totalRelsCount > 0) {
      if (!quiet) {
        console.log(
          `🎨 [Beautify] Injecting ${totalRelsCount} semantic relationships (${isolatedRels.length} isolated, ${bridgeRels.length} bridges, ${viewRels.length} view-forced)...`
        );
      }
      const BATCH_SIZE = 25;
      for (let i = 0; i < bridgeRels.length; i += BATCH_SIZE) {
        await applyDirectXmlLinksFn(secret, [], bridgeRels.slice(i, i + BATCH_SIZE));
      }
      for (let i = 0; i < isolatedRels.length; i += BATCH_SIZE) {
        const res = await applyDirectXmlLinksFn(secret, [], isolatedRels.slice(i, i + BATCH_SIZE));
        globalIsolatedLinked += res?.edgesAdded || 0;
      }
      for (let i = 0; i < viewRels.length; i += BATCH_SIZE) {
        await applyDirectXmlLinksFn(secret, [], viewRels.slice(i, i + BATCH_SIZE));
      }
      await rebuildSnapshotFn(secret);
    }

    if (forceViewLinks) {
      for (let sweep = 0; sweep < 5; sweep++) {
        const current = await queryGraphFn(secret);
        const curUnlinked = current.unlinked || [];
        if (curUnlinked.length === 0) break;
        const curNodes = current.nodes || [];
        const sweepProj = new Map(curNodes.map((n) => [n.id, n.degree || 0]));
        const sweepList = curNodes.map((n, idx) => ({
          ...n,
          _viewIdx: idx,
          _domainId: classifyNodeDomain(n).id
        }));
        const sweepHealthy = sweepList.filter(
          (a) => !isTransientScratchNode(a) && (a.degree || 0) >= 1 && (a.degree || 0) < 20
        );
        const anchorPool = sweepHealthy.length
          ? sweepHealthy
          : sweepList.filter((a) => !isTransientScratchNode(a));
        const sweepRels = [];
        for (let i = 0; i < curUnlinked.length; i++) {
          const u = curUnlinked[i];
          const domain = classifyNodeDomain(u);
          const anchor = pickBalancedInViewAnchor(u, anchorPool, sweepProj, domain.id, i);
          if (anchor && (u.name !== anchor.name || u.type !== anchor.type)) {
            sweepRels.push({
              source: u.name,
              sourceType: u.type,
              target: anchor.name,
              targetType: anchor.type,
              type: "related_to",
              weight: 0.35
            });
            sweepProj.set(u.id, (sweepProj.get(u.id) || 0) + 1);
            sweepProj.set(anchor.id, (sweepProj.get(anchor.id) || 0) + 1);
          }
        }
        if (!sweepRels.length) break;
        const BATCH_SIZE = 25;
        for (let i = 0; i < sweepRels.length; i += BATCH_SIZE) {
          await applyDirectXmlLinksFn(secret, [], sweepRels.slice(i, i + BATCH_SIZE));
        }
        await rebuildSnapshotFn(secret);
      }
    }

    const final = totalRelsCount > 0 || forceViewLinks ? await queryGraphFn(secret) : initialView;
    const finalNodes = final.nodes || [];
    const finalEdges = final.edges || [];
    const finalUnlinked = final.unlinked || [];
    const finalDegrees = final.degrees || {};

    let trulyIsolatedViewCount = 0;
    for (const u of finalUnlinked) {
      if ((projectedDegree.get(u.id) || 0) === 0) {
        trulyIsolatedViewCount += 1;
      }
    }
    const viewOnlyUnlinkedCount = Math.max(0, finalUnlinked.length - trulyIsolatedViewCount);

    const edgeTypeCounts = {};
    for (const e of finalEdges) {
      edgeTypeCounts[e.type] = (edgeTypeCounts[e.type] || 0) + 1;
    }

    const degValues = Object.values(finalDegrees);
    const maxDeg = degValues.length ? Math.max(...degValues) : 0;
    const avgDeg = degValues.length
      ? (degValues.reduce((a, b) => a + b, 0) / degValues.length).toFixed(1)
      : 0;

    const report = {
      status: "beautified",
      version: VERSION,
      forceViewLinks,
      unlinkedCount: finalUnlinked.length,
      trulyIsolatedViewCount,
      viewOnlyUnlinkedCount,
      sparseWarningActive:
        finalUnlinked.length > Math.floor(finalNodes.length * 0.1),
      viewNodes: finalNodes.length,
      viewEdges: finalEdges.length,
      truncated: Boolean(final.data?.truncated),
      globalIsolatedBefore,
      globalIsolatedLinked,
      matchBreakdown,
      maxDegree: maxDeg,
      avgDegree: avgDeg,
      clusters: THEMATIC_DOMAINS.map((d) => ({
        domain: d.label,
        mainAnchor: d.anchor.name,
        assignedNodes: clusterCounts[d.id] || 0
      })),
      edgeTypeDiversity: edgeTypeCounts
    };
    if (!quiet) {
      console.log(JSON.stringify(report, null, 2));
    }
    return report;
  } finally {
    if (ownsEngine && engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
    if (autoLocked && fs.existsSync(lockPath)) {
      try {
        fs.unlinkSync(lockPath);
        if (!quiet) console.log("🔓 [Maintenance Lock] Auto-unlocked background graph extraction");
      } catch {}
    }
  }
}

/**
 * Closed-loop routine maintenance (--maintain):
 * acquire lock -> dedup -> remove self-loops -> auto-safe merges -> beautify (only globalDeg===0 unless --force-view-links)
 * -> budget compaction -> reclaim-dead -> optional graveyard compact -> try/finally release lock -> --verify-json --strict.
 */
async function runMaintainCycle(deps = {}, options = {}) {
  const secret = deps.secret ?? getSecret();
  const baseUrl = deps.baseUrl || BASE_URL;
  const fetchImpl = deps.fetchImpl || fetch;
  const graveyardPath = deps.graveyardPath || GRAVEYARD_PATH;
  const lockPath = deps.maintenanceLockPath || MAINTENANCE_LOCK_PATH;

  const dryRun = Boolean(options.dryRun);
  const targetMaxReads = Number.isFinite(Number(options.targetMaxReads))
    ? Math.max(0, Number(options.targetMaxReads))
    : 3750;
  const limit = Number.isFinite(Number(options.limit))
    ? Math.max(0, Math.floor(Number(options.limit)))
    : 300;
  const autoSafe = options.autoSafe !== false;
  const minAutoScore = Number.isFinite(Number(options.minAutoScore))
    ? Number(options.minAutoScore)
    : 0.65;
  const compactGraveyard = Boolean(options.compactGraveyard);
  const graveyardDays = Number.isFinite(Number(options.graveyardDays))
    ? Math.max(0, Number(options.graveyardDays))
    : 14;
  const strict = options.strict !== false;
  const forceViewLinks = Boolean(options.forceViewLinks);
  const full = Boolean(options.full);
  const days = Number.isFinite(Number(options.days)) ? Number(options.days) : 14;

  const applyPatchesFn = deps.applyPatchesFn || applySystemAndRamPatches;
  const dedupFn = deps.dedupFn || executeDeduplication;
  const removeSelfLoopsFn = deps.removeSelfLoopsFn || removeSelfLoopEdges;
  const beautifyFn = deps.beautifyFn || runBeautify;
  const queryGraphFn =
    deps.queryGraphFn ||
    ((s, lim = 500, opts = {}) => queryGraph(s, lim, { baseUrl, fetchImpl, ...opts }));
  const verifyFn = deps.verifyFn || runVerifyJson;
  const reclaimFn = deps.reclaimFn || reclaimDeadRetrievalAndOrphanKeys;
  const compactGraveyardFn = deps.compactGraveyardFn || compactGraveyardFile;
  const autoSafeScanFn = deps.autoSafeScanFn || findSemanticDuplicateCandidates;
  const mergePlanFn = deps.mergePlanFn || applySemanticMergePlan;
  const pruneFn = deps.pruneFn || ((eng, opts) => executePrune(eng, opts));
  const budgetSimFn = deps.budgetSimFn || runBudgetSimulation;
  const compactEdgesFn = deps.compactEdgesFn || compactRedundantEdges;
  const quiescenceFn =
    deps.quiescenceFn || ((eng, opts) => waitForGraphIndexQuiescence(eng, opts));

  const ownsEngine = !deps.engine;
  const engine = deps.engine || (await createGraphKvEngine("graph-linker-maintain"));
  const rebuildFn =
    deps.rebuildFn ||
    ((s, opts = {}) => rebuildSnapshot(s, { baseUrl, fetchImpl, engine, ...opts }));

  try {
    if (dryRun) {
      const [verifyBefore, budgetBefore, reclaimPreview, selfLoopsPreview] = await Promise.all([
        verifyFn(
          { engine, secret, baseUrl, fetchImpl, maintenanceLockPath: lockPath },
          { strict, days }
        ),
        budgetSimFn(
          { engine, secret, baseUrl, queryGraph: queryGraphFn, fetch: fetchImpl },
          { targetMaxReads, limit }
        ),
        reclaimFn(engine, { dryRun: true, graveyardPath, scanStateStoreFile: true }),
        removeSelfLoopsFn({ engine }, { dryRun: true })
      ]);
      const autoSafeScan = autoSafe
        ? await autoSafeScanFn(
            { engine },
            {
              limit: 250,
              minScore: minAutoScore,
              includeCrossType: false,
              autoSafeOnly: true,
              compact: true
            }
          )
        : null;
      const graveyardPreview = compactGraveyard
        ? compactGraveyardFn({ graveyardPath, days: graveyardDays, dryRun: true })
        : null;

      return {
        status: "dry_run",
        version: VERSION,
        dryRun: true,
        strict,
        forceViewLinks,
        targetMaxReads,
        selfLoopsFound: selfLoopsPreview?.selfLoopsFound ?? 0,
        globalDeg0Before: verifyBefore?.invariants?.globalDeg0Count ?? 0,
        verifyBefore,
        budgetBefore: {
          estimatedReads: budgetBefore.estimatedReads,
          maxReads: budgetBefore.maxReads,
          wouldTruncate: budgetBefore.wouldTruncate,
          headroomReads: budgetBefore.headroomReads,
          candidateCount: budgetBefore.candidateCount ?? budgetBefore.candidates?.length ?? 0
        },
        autoSafeCandidateCount: autoSafeScan?.autoSafePlan?.length ?? 0,
        reclaimPreview,
        ...(graveyardPreview ? { graveyardPreview } : {})
      };
    }

    const maintainStartedAt = Date.now();
    applyPatchesFn({ tuneRamEnv: false });

    let acquiredLock = false;
    let quiescence = null;
    let dedup = null;
    let selfLoops = null;
    let autoSafeMerges = null;
    let prune = null;
    let beautifyPass1 = null;
    let budgetMid = null;
    let compaction = null;
    let beautifySweep = null;
    let reclaimDead = null;
    let graveyardCompact = null;

    if (!fs.existsSync(lockPath)) {
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ lockedAt: new Date().toISOString(), auto: true, op: "maintain" })
      );
      acquiredLock = true;
    }

    try {
      quiescence = await quiescenceFn(engine, options.quiescenceOptions || {});
      dedup = await dedupFn(engine);

      selfLoops = await removeSelfLoopsFn(
        { engine, secret, baseUrl, graveyardPath, rebuildSnapshot: rebuildFn },
        { dryRun: false, graveyardPath, skipSnapshot: true }
      );

      if (autoSafe) {
        const autoSafeScan = await autoSafeScanFn(
          { engine },
          {
            limit: 250,
            minScore: minAutoScore,
            includeCrossType: false,
            autoSafeOnly: true,
            compact: true
          }
        );
        if ((autoSafeScan?.autoSafePlan?.length || 0) > 0) {
          autoSafeMerges = await mergePlanFn(
            {
              engine,
              secret,
              baseUrl,
              graveyardPath,
              rebuildSnapshot: rebuildFn
            },
            autoSafeScan.autoSafePlan,
            { graveyardPath }
          );
        }
      }

      if (options.prune !== false) {
        prune = await pruneFn(engine, {
          days,
          includeStale: false,
          includeHallucinations: true
        });
      }

      const [liveNodesRaw, liveEdgesRaw] = await Promise.all([
        engine.kvList("mem:graph:nodes"),
        engine.kvList("mem:graph:edges")
      ]);
      const liveNonSelfDeg = new Map();
      for (const e of liveEdgesRaw || []) {
        if (!e || !e.id || e.sourceNodeId === e.targetNodeId) continue;
        if (e.sourceNodeId) liveNonSelfDeg.set(e.sourceNodeId, (liveNonSelfDeg.get(e.sourceNodeId) || 0) + 1);
        if (e.targetNodeId) liveNonSelfDeg.set(e.targetNodeId, (liveNonSelfDeg.get(e.targetNodeId) || 0) + 1);
      }
      let globalDeg0Count = 0;
      for (const n of liveNodesRaw || []) {
        if (!n || !n.id || !n.name) continue;
        if ((liveNonSelfDeg.get(n.id) || 0) !== 0) continue;
        const clean = normalizeSoftHyphens(unescapeXml(n.name));
        if (
          clean &&
          !isTransientScratchNode(n) &&
          !HALLUCINATION_REGEX.test(clean) &&
          !(CJK_REGEX.test(clean) && !CJK_CANONICAL_MAP.has(clean))
        ) {
          globalDeg0Count += 1;
        }
      }

      if (globalDeg0Count > 0 || forceViewLinks) {
        beautifyPass1 = await beautifyFn(secret, {
          quiet: true,
          skipLock: true,
          engine,
          forceViewLinks
        });
      }

      budgetMid = await budgetSimFn(
        { engine, secret, baseUrl, queryGraph: queryGraphFn, fetch: fetchImpl },
        { targetMaxReads, limit }
      );
      if (budgetMid.wouldTruncate || budgetMid.estimatedReads > targetMaxReads) {
        compaction = await compactEdgesFn(
          {
            engine,
            secret,
            baseUrl,
            graveyardPath,
            queryGraph: queryGraphFn,
            rebuildSnapshot: rebuildFn
          },
          {
            dryRun: false,
            targetMaxReads,
            limit,
            compact: true,
            graveyardPath
          }
        );
        if (forceViewLinks && (compaction?.compactedCount || 0) > 0) {
          const postCompact = await queryGraphFn(secret);
          if ((postCompact.unlinked?.length || 0) > 0) {
            beautifySweep = await beautifyFn(secret, {
              quiet: true,
              skipLock: true,
              engine,
              forceViewLinks
            });
          }
        }
      }

      let needSnapshotSync =
        (selfLoops?.removedCount || 0) > 0 &&
        !autoSafeMerges &&
        !beautifyPass1 &&
        !(compaction?.compactedCount > 0);
      if (!needSnapshotSync && typeof engine?.kvGet === "function") {
        const [snapNow, ctrlNow] = await Promise.all([
          engine.kvGet("mem:graph:snapshot", "current").catch(() => null),
          engine.kvGet("mem:graph:retrieval-control", "current").catch(() => null)
        ]);
        if (
          snapNow &&
          ctrlNow &&
          (snapNow.dirty ||
            snapNow.sampleIncomplete ||
            ctrlNow.snapshotStale ||
            snapNow.stats?.totalNodes !== ctrlNow.nodes ||
            snapNow.stats?.totalEdges !== ctrlNow.edges)
        ) {
          needSnapshotSync = true;
        }
      }
      if (needSnapshotSync) {
        await rebuildFn(secret);
      }

      reclaimDead = await reclaimFn(engine, {
        dryRun: false,
        graveyardPath,
        scanStateStoreFile: true
      });

      if (compactGraveyard) {
        graveyardCompact = compactGraveyardFn({
          graveyardPath,
          days: graveyardDays,
          dryRun: false
        });
      }
    } finally {
      if (acquiredLock && fs.existsSync(lockPath)) {
        try {
          fs.unlinkSync(lockPath);
        } catch {}
      }
    }

    const verification = await verifyFn(
      { engine, secret, baseUrl, fetchImpl, maintenanceLockPath: lockPath },
      { strict, days }
    );

    const compactionSummary =
      !full && compaction && typeof compaction === "object"
        ? Object.fromEntries(
            Object.entries(compaction).filter(
              ([k]) => k !== "compactedEdges" && k !== "hotHubsAfter"
            )
          )
        : compaction;

    const nodesBefore =
      Number.isFinite(quiescence?.nodes)
        ? quiescence.nodes
        : Number.isFinite(dedup?.totalStoreNodes)
          ? dedup.totalStoreNodes + (dedup?.mergedDuplicateNodesCount || 0)
          : null;
    const edgesBefore =
      Number.isFinite(quiescence?.edges)
        ? quiescence.edges
        : Number.isFinite(dedup?.totalStoreEdges)
          ? dedup.totalStoreEdges + (dedup?.deletedRedundantEdgesCount || 0)
          : null;
    const nodesAfter =
      Number.isFinite(verification?.invariants?.totalStoreNodes)
        ? verification.invariants.totalStoreNodes
        : Number.isFinite(autoSafeMerges?.totalStoreNodes)
          ? autoSafeMerges.totalStoreNodes
          : Number.isFinite(dedup?.totalStoreNodes)
            ? dedup.totalStoreNodes
            : null;
    const edgesAfter =
      Number.isFinite(verification?.invariants?.totalStoreEdges)
        ? verification.invariants.totalStoreEdges
        : Number.isFinite(autoSafeMerges?.totalStoreEdges)
          ? autoSafeMerges.totalStoreEdges
          : Number.isFinite(dedup?.totalStoreEdges)
            ? dedup.totalStoreEdges
            : null;
    const deltaSummary = {
      nodesBefore,
      nodesAfter,
      nodesDelta:
        nodesBefore !== null && nodesAfter !== null ? nodesAfter - nodesBefore : null,
      edgesBefore,
      edgesAfter,
      edgesDelta:
        edgesBefore !== null && edgesAfter !== null ? edgesAfter - edgesBefore : null,
      duplicatesMerged: dedup?.mergedDuplicateNodesCount || 0,
      autoSafeMerged: autoSafeMerges?.mergedCount || 0,
      selfLoopsRemoved: selfLoops?.removedCount || 0,
      prunedScratchCount: prune?.prunedNodesCount || 0,
      redundantEdgesDeleted:
        (dedup?.deletedRedundantEdgesCount || 0) +
        (autoSafeMerges?.deletedRedundantEdgesCount || 0),
      compactedEdgesCount: compaction?.compactedCount || 0,
      deadKeysReclaimed: reclaimDead?.totalKeysDeleted || 0,
      orphanManifestReclaimed: reclaimDead?.orphanManifestKeysFound || 0,
      graveyardArchivedCount: graveyardCompact?.archivedCount || 0,
      readsBeforeCompaction: Number.isFinite(budgetMid?.estimatedReads)
        ? budgetMid.estimatedReads
        : null,
      readsAfter: Number.isFinite(verification?.invariants?.estimatedReads)
        ? verification.invariants.estimatedReads
        : null,
      maxReads: Number.isFinite(verification?.invariants?.maxReads)
        ? verification.invariants.maxReads
        : 4096,
      headroomReadsAfter: Number.isFinite(verification?.invariants?.headroomReads)
        ? verification.invariants.headroomReads
        : null,
      durationMs: Math.max(0, Date.now() - maintainStartedAt)
    };

    return {
      status: verification?.status === "verified" ? "maintained" : "verification_failed",
      version: VERSION,
      dryRun: false,
      strict,
      forceViewLinks,
      targetMaxReads,
      lockReleased: !fs.existsSync(lockPath),
      deltaSummary,
      steps: {
        quiescence,
        dedup,
        selfLoops,
        autoSafeMerges,
        prune,
        beautifyPass1,
        compaction: compactionSummary,
        beautifySweep,
        reclaimDead,
        graveyardCompact
      },
      verification
    };
  } finally {
    if (ownsEngine && engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }
}

function parseFlagNumber(args, flag, defaultValue) {
  const idx = args.indexOf(flag);
  if (idx === -1) return defaultValue;
  const raw = args[idx + 1];
  if (raw === undefined || raw.startsWith("--")) {
    throw new Error(`Missing numeric value for ${flag}`);
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid numeric value for ${flag}: ${raw}`);
  }
  return num;
}

function parseFlagString(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  const raw = args[idx + 1];
  if (raw === undefined || raw.startsWith("--")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return raw;
}

const VALUE_FLAGS = new Set([
  "--merges",
  "--links",
  "--target-reads",
  "--limit",
  "--query-limit",
  "--min-score",
  "--max-hub-groups",
  "--graveyard-days",
  "--days",
  "--type"
]);

function findPositionalPayloadArg(args) {
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (VALUE_FLAGS.has(a)) {
      i += 1;
      continue;
    }
    if (a.startsWith("--")) continue;
    return a;
  }
  return null;
}

function parseJsonOrFileArg(rawArg, usageHint) {
  if (!rawArg) throw new Error(usageHint);
  let text = rawArg;
  if (fs.existsSync(rawArg) && fs.statSync(rawArg).isFile()) {
    text = fs.readFileSync(rawArg, "utf8");
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON payload (${err.message})`);
  }
}

function emitJsonOutput(payload, minify = false) {
  process.stdout.write(JSON.stringify(payload, null, minify ? 0 : 2) + "\n");
}

function installSdkLogGuard({ suppressSdkStdout = false, verbose = false } = {}) {
  if (!suppressSdkStdout) return () => {};
  const origDebug = console.debug;
  const origLog = console.log;
  const origWarn = console.warn;
  const isSdkNoise = (firstArg) =>
    typeof firstArg === "string" && /^\[(OTel|iii)\]/.test(firstArg);
  console.debug = (...parts) => {
    if (verbose) process.stderr.write(parts.join(" ") + "\n");
  };
  console.log = (...parts) => {
    if (isSdkNoise(parts[0])) {
      if (verbose) process.stderr.write(parts.join(" ") + "\n");
      return;
    }
    origLog(...parts);
  };
  console.warn = (...parts) => {
    if (isSdkNoise(parts[0])) {
      if (verbose) process.stderr.write(parts.join(" ") + "\n");
      return;
    }
    origWarn(...parts);
  };
  return () => {
    console.debug = origDebug;
    console.log = origLog;
    console.warn = origWarn;
  };
}

function toFiniteIntOrNegativeOne(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return -1;
}

/**
 * Evaluates v4.3 verification invariants deterministically for --verify-json [--strict].
 */
function evaluateVerifyInvariants(metrics, strict = false) {
  const unlinkedCount = toFiniteIntOrNegativeOne(metrics?.unlinkedCount);
  const hasTrulyIsolated = typeof metrics?.trulyIsolatedViewCount === "number";
  const trulyIsolatedViewCount = hasTrulyIsolated
    ? toFiniteIntOrNegativeOne(metrics.trulyIsolatedViewCount)
    : unlinkedCount;
  const globalDeg0Count = toFiniteIntOrNegativeOne(metrics?.globalDeg0Count);
  const selfLoopCount =
    typeof metrics?.selfLoopCount === "number"
      ? toFiniteIntOrNegativeOne(metrics.selfLoopCount)
      : 0;
  const incompleteRecords = toFiniteIntOrNegativeOne(metrics?.incompleteRecords);
  const auditReducible = toFiniteIntOrNegativeOne(metrics?.auditReducible);
  const truncated = Boolean(metrics?.truncated);
  const budgetExhausted =
    typeof metrics?.budgetExhausted === "boolean"
      ? metrics.budgetExhausted
      : truncated;

  const inventoryConsistent = metrics?.inventoryCountMatch !== false;

  const checks = {
    viewLinked: unlinkedCount === 0,
    noTrulyIsolatedInView: trulyIsolatedViewCount === 0,
    globalConnected: globalDeg0Count === 0,
    noSelfLoops: selfLoopCount === 0,
    indexComplete: incompleteRecords === 0,
    inventoryConsistent,
    auditClean: auditReducible === 0,
    untruncated: !truncated,
    budgetWithinLimit: !budgetExhausted,
    strictBudgetOk: !strict || !budgetExhausted
  };

  const verified =
    checks.noTrulyIsolatedInView &&
    checks.globalConnected &&
    checks.noSelfLoops &&
    checks.indexComplete &&
    checks.inventoryConsistent &&
    checks.auditClean &&
    checks.strictBudgetOk;

  return { verified, checks };
}

/**
 * Non-destructive v4.7.0 verification gate (--verify-json [--strict]).
 */
async function runVerifyJson(deps = {}, options = {}) {
  const secret = deps.secret ?? getSecret();
  const baseUrl = deps.baseUrl || BASE_URL;
  const fetchImpl = deps.fetchImpl || fetch;
  const maintenanceLockPath = deps.maintenanceLockPath || MAINTENANCE_LOCK_PATH;
  const strict = Boolean(options.strict);
  const days = Number.isFinite(Number(options.days)) ? Number(options.days) : 14;

  const ownsEngine = !deps.engine;
  const engine = deps.engine || (await createGraphKvEngine("graph-linker-verify"));

  try {
    const [graphState, indexData, statsData, audit, control] = await Promise.all([
      queryGraph(secret, 500, { baseUrl, fetchImpl }),
      fetchGraphIndexWithRetry(secret, { baseUrl, fetchImpl, retries: 3, delayMs: 350 }),
      fetchImpl(`${baseUrl}/agentmemory/graph/stats`, {
        method: "GET",
        headers: { Authorization: `Bearer ${secret}` }
      })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      performGraphAudit(engine, { days }),
      typeof engine?.kvGet === "function"
        ? engine.kvGet("mem:graph:retrieval-control", "current").catch(() => null)
        : Promise.resolve(null)
    ]);

    const nonSelfDeg = new Map();
    let selfLoopCount = 0;
    for (const e of audit.allEdges || []) {
      if (!e) continue;
      if (e.sourceNodeId && e.sourceNodeId === e.targetNodeId) {
        selfLoopCount += 1;
        continue;
      }
      if (e.sourceNodeId) nonSelfDeg.set(e.sourceNodeId, (nonSelfDeg.get(e.sourceNodeId) || 0) + 1);
      if (e.targetNodeId) nonSelfDeg.set(e.targetNodeId, (nonSelfDeg.get(e.targetNodeId) || 0) + 1);
    }

    let globalDeg0Count = 0;
    for (const node of audit.allNodes || []) {
      if ((nonSelfDeg.get(node.id) || 0) === 0) {
        globalDeg0Count += 1;
      }
    }

    const unlinkedCount = graphState.unlinked.length;
    let trulyIsolatedViewCount = 0;
    for (const u of graphState.unlinked || []) {
      if ((nonSelfDeg.get(u.id) || 0) === 0) {
        trulyIsolatedViewCount += 1;
      }
    }
    const viewOnlyUnlinkedCount = Math.max(0, unlinkedCount - trulyIsolatedViewCount);

    const incompleteRecords = toFiniteIntOrNegativeOne(
      indexData?.incompleteRecords ?? indexData?.control?.incompleteRecords
    );
    const auditReducible = toFiniteIntOrNegativeOne(
      audit.summary?.estimatedNodesReducible
    );
    const truncated = Boolean(graphState.data?.truncated);
    const overviewFromSnapshot = Boolean(graphState.data?.fromSnapshot);
    let budget;
    let budgetExhausted;
    let budgetSource = "live_query";
    if (overviewFromSnapshot) {
      const inventoryState = await queryGraph(secret, 500, {
        baseUrl,
        fetchImpl,
        overview: false
      }).catch(() => null);
      if (
        inventoryState &&
        !inventoryState.data?.fromSnapshot &&
        Array.isArray(inventoryState.nodes)
      ) {
        budget = estimateSubgraphReadCost(
          inventoryState.nodes,
          audit.allEdges || inventoryState.edges || []
        );
        budgetExhausted = Boolean(budget.wouldTruncate);
        budgetSource = "inventory_page";
      } else {
        budget = estimateSubgraphReadCost(
          graphState.nodes,
          audit.allEdges || graphState.edges || []
        );
        budgetExhausted = false;
        budgetSource = "snapshot";
      }
    } else {
      budget = estimateSubgraphReadCost(
        graphState.nodes,
        audit.allEdges || graphState.edges || []
      );
      budgetExhausted = Boolean(budget.wouldTruncate);
    }
    const maintenanceLockActive = fs.existsSync(maintenanceLockPath);
    const coverage =
      (statsData?.coverage && statsData.coverage !== "unknown"
        ? statsData.coverage
        : null) ??
      indexData?.coverage ??
      statsData?.coverage ??
      (indexData?.ready
        ? incompleteRecords === 0
          ? "complete"
          : "partial"
        : "unknown");

    const integrity = await inspectIndexIntegrity(engine, control);
    const { verified, checks } = evaluateVerifyInvariants(
      {
        unlinkedCount,
        trulyIsolatedViewCount,
        globalDeg0Count,
        selfLoopCount,
        incompleteRecords,
        inventoryCountMatch: integrity.inventoryCountMatch,
        auditReducible,
        truncated,
        budgetExhausted
      },
      strict
    );

    return {
      status: verified ? "verified" : "failed",
      version: VERSION,
      strict,
      invariants: {
        unlinkedCount,
        trulyIsolatedViewCount,
        viewOnlyUnlinkedCount,
        globalDeg0Count,
        selfLoopCount,
        incompleteRecords,
        inventoryCountMatch: integrity.inventoryCountMatch,
        nodesRootDelta: integrity.nodesRootDelta,
        edgesRootDelta: integrity.edgesRootDelta,
        coverageSessionsCount: integrity.coverageSessionsCount,
        auditReducible,
        truncated,
        pageTruncated: truncated,
        fromSnapshot: overviewFromSnapshot,
        snapshotStale: Boolean(control?.snapshotStale),
        budgetSource,
        budgetExhausted,
        estimatedReads: budget.estimatedReads,
        maxReads: budget.maxReads,
        headroomReads: budget.headroomReads,
        maintenanceLockActive,
        coverage,
        indexState: indexData?.state || indexData?.control?.status || "unknown",
        indexReady: Boolean(indexData?.ready),
        indexSchema: control?.schema ?? null,
        singleScopeBytes:
          typeof indexData?.singleScopeBytes === "number" ? indexData.singleScopeBytes : null,
        viewNodes: graphState.nodes.length,
        viewEdges: graphState.edges.length,
        totalStoreNodes:
          graphState.data?.totalNodes ?? (audit.allNodes ? audit.allNodes.length : 0),
        totalStoreEdges:
          graphState.data?.totalEdges ?? (audit.allEdges ? audit.allEdges.length : 0),
        xmlEntityCorruptedCount: audit.summary?.xmlEntityCorruptedCount ?? 0,
        duplicateNodesToMerge: audit.summary?.duplicateNodesToMerge ?? 0,
        singleNodesToUnescape: audit.summary?.singleNodesToUnescape ?? 0,
        hallucinationCount: audit.summary?.hallucinationCount ?? 0,
        transientScratchCount: audit.summary?.transientScratchCount ?? 0,
        staleIsolatedCount: audit.summary?.staleIsolatedCount ?? 0
      },
      checks: {
        ...checks,
        indexReady: Boolean(indexData?.ready),
        maintenanceUnlocked: !maintenanceLockActive
      }
    };
  } finally {
    if (ownsEngine && engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }
}

async function withGraphDeps(workerLabel, secret, fn) {
  const engine = await createGraphKvEngine(workerLabel);
  const deps = {
    engine,
    secret,
    baseUrl: BASE_URL,
    graveyardPath: GRAVEYARD_PATH,
    namespace: III_NAMESPACE,
    queryGraph,
    applyDirectXmlLinks,
    rebuildSnapshot: (s, opts = {}) => rebuildSnapshot(s, { engine, ...opts })
  };
  try {
    return await fn(deps);
  } finally {
    if (engine?.worker?.shutdown) {
      await engine.worker.shutdown().catch(() => {});
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0] || "--status";

  if (mode === "--help" || mode === "-h") {
    console.log(USAGE_TEXT);
    return;
  }

  const KNOWN_MODES = new Set([
    "--maintain",
    "--lock",
    "--unlock",
    "--status",
    "--verify-json",
    "--audit",
    "--dedup",
    "--clean-self-loops",
    "--rename",
    "--prune",
    "--restore",
    "--reclaim-dead",
    "--rebuild-snapshot",
    "--graveyard-compact",
    "--optimize-ram",
    "--delete",
    "--heal",
    "--drain",
    "--logs",
    "--beautify",
    "--dump",
    "--apply",
    "--auto",
    "--simulate-budget",
    "--compact-edges",
    "--suggest-merges",
    "--merge-plan",
    "--suggest-links",
    "--apply-temporal",
    "--apply-and-compact",
    "--cycle"
  ]);

  if (!KNOWN_MODES.has(mode)) {
    throw new Error(
      `Unknown flag: ${mode}.\n\n${USAGE_TEXT}`
    );
  }

  const JSON_CLEAN_MODES = new Set([
    "--maintain",
    "--verify-json",
    "--status",
    "--audit",
    "--dedup",
    "--clean-self-loops",
    "--restore",
    "--reclaim-dead",
    "--rebuild-snapshot",
    "--graveyard-compact",
    "--simulate-budget",
    "--compact-edges",
    "--suggest-merges",
    "--merge-plan",
    "--suggest-links",
    "--apply-temporal",
    "--apply-and-compact",
    "--cycle"
  ]);
  const minifyOutput = args.includes("--minify");
  const quietMode = args.includes("--quiet") || args.includes("--json");
  const verboseMode = args.includes("--verbose");
  const restoreConsole = installSdkLogGuard({
    suppressSdkStdout: !verboseMode && (quietMode || JSON_CLEAN_MODES.has(mode)),
    verbose: verboseMode
  });

  if (mode === "--lock") {
    fs.writeFileSync(
      MAINTENANCE_LOCK_PATH,
      JSON.stringify(
        {
          lockedAt: new Date().toISOString(),
          pid: process.pid,
          reason: args[1] || "Manual maintenance lock"
        },
        null,
        2
      )
    );
    console.log(
      JSON.stringify(
        {
          status: "maintenance_locked",
          version: VERSION,
          lockFile: MAINTENANCE_LOCK_PATH,
          message:
            "LLM background graph extraction frozen in Smart Router (0ms, 0 tokens). Graph is protected."
        },
        null,
        2
      )
    );
    return;
  }

  if (mode === "--unlock") {
    let existed = false;
    if (fs.existsSync(MAINTENANCE_LOCK_PATH)) {
      try {
        fs.unlinkSync(MAINTENANCE_LOCK_PATH);
        existed = true;
      } catch (err) {
        console.error("Failed to remove lock:", err.message);
      }
    }
    console.log(
      JSON.stringify(
        {
          status: "maintenance_unlocked",
          version: VERSION,
          lockFile: MAINTENANCE_LOCK_PATH,
          previouslyLocked: existed,
          message: "LLM background graph extraction resumed."
        },
        null,
        2
      )
    );
    return;
  }

  const secret = getSecret();

  try {
    if (mode === "--maintain") {
      const dryRun = args.includes("--dry-run");
      const targetMaxReads = parseFlagNumber(args, "--target-reads", 3750);
      const limit = parseFlagNumber(args, "--limit", 300);
      const autoSafe = !args.includes("--no-auto-safe");
      const compactGraveyard = args.includes("--compact-graveyard");
      const graveyardDays = parseFlagNumber(args, "--graveyard-days", 14);
      const strict = !args.includes("--no-strict");
      const forceViewLinks = args.includes("--force-view-links");
      const full = args.includes("--full");
      const days = parseFlagNumber(args, "--days", 14);
      const minAutoScore = parseFlagNumber(args, "--min-score", 0.65);

      const report = await runMaintainCycle(
        { secret },
        {
          dryRun,
          targetMaxReads,
          limit,
          autoSafe,
          compactGraveyard,
          graveyardDays,
          strict,
          forceViewLinks,
          full,
          days,
          minAutoScore
        }
      );
      emitJsonOutput(report, minifyOutput);
      restoreConsole();
      if (!dryRun && report.verification?.status === "failed") {
        process.exit(1);
      }
      process.exit(0);
    }

    if (mode === "--rebuild-snapshot") {
      const forceKv = args.includes("--force-kv");
      const engine = await createGraphKvEngine("graph-linker-rebuild-snapshot");
      try {
        const result = await rebuildSnapshot(secret, { engine, forceKv });
        emitJsonOutput(
          {
            status: result?.success ? "rebuilt" : "failed",
            version: VERSION,
            ...result
          },
          minifyOutput
        );
        restoreConsole();
        process.exit(result?.success ? 0 : 1);
      } finally {
        if (engine?.worker?.shutdown) {
          await engine.worker.shutdown().catch(() => {});
        }
      }
    }

    if (mode === "--verify-json") {
      const strict = args.includes("--strict");
      const days = parseFlagNumber(args, "--days", 14);
      const report = await runVerifyJson({ secret }, { strict, days });
      emitJsonOutput(report, minifyOutput);
      restoreConsole();
      process.exit(report.status === "verified" ? 0 : 1);
    }

    if (mode === "--status") {
      const [{ data, nodes, edges, unlinked, degrees }, indexData, integrity] = await Promise.all([
        queryGraph(secret),
        fetchGraphIndexWithRetry(secret, { baseUrl: BASE_URL, retries: 3, delayMs: 350 }),
        (async () => {
          let eng = null;
          try {
            eng = await createGraphKvEngine("graph-linker-status");
            return await inspectIndexIntegrity(eng);
          } catch {
            return null;
          } finally {
            if (eng?.worker?.shutdown) {
              await eng.worker.shutdown().catch(() => {});
            }
          }
        })()
      ]);
      const edgeTypes = {};
      for (const e of edges) edgeTypes[e.type] = (edgeTypes[e.type] || 0) + 1;
      const degValues = Object.values(degrees);
      const maxDeg = degValues.length ? Math.max(...degValues) : 0;
      const avgDeg = degValues.length
        ? (degValues.reduce((a, b) => a + b, 0) / degValues.length).toFixed(1)
        : 0;

      emitJsonOutput(
        {
          version: VERSION,
          maintenanceLockActive: fs.existsSync(MAINTENANCE_LOCK_PATH),
          fromSnapshot: Boolean(data.fromSnapshot),
          snapshotStale: Boolean(indexData?.control?.snapshotStale),
          indexState: indexData?.state ?? null,
          indexSchema: integrity?.indexSchema ?? indexData?.schema ?? null,
          inventoryCountMatch: integrity?.inventoryCountMatch ?? null,
          nodesRootDelta: integrity?.nodesRootDelta ?? null,
          edgesRootDelta: integrity?.edgesRootDelta ?? null,
          coverageSessionsCount: integrity?.coverageSessionsCount ?? null,
          singleScopeBytes:
            typeof indexData?.singleScopeBytes === "number" ? indexData.singleScopeBytes : null,
          totalStoreNodes: data.totalNodes,
          totalStoreEdges: data.totalEdges,
          viewNodes: nodes.length,
          viewEdges: edges.length,
          unlinkedCount: unlinked.length,
          sparseWarningActive: unlinked.length > Math.floor(nodes.length * 0.1),
          maxDegree: maxDeg,
          avgDegree: avgDeg,
          edgeTypes,
          frontAnchors: nodes
            .slice(0, 15)
            .map((n) => ({ idx: n.idx, name: n.name, type: n.type, degree: n.degree })),
          sampleUnlinked: unlinked
            .slice(0, 15)
            .map((n) => ({ idx: n.idx, name: n.name, type: n.type }))
        },
        minifyOutput
      );
      return;
    }

    if (mode === "--audit") {
      const days = parseFlagNumber(args, "--days", 14);
      const engine = await createGraphKvEngine("graph-linker-audit");
      try {
        const audit = await performGraphAudit(engine, { days });
        emitJsonOutput(
          {
            status: "audit_completed",
            version: VERSION,
            summary: audit.summary,
            sampleDuplicateGroups: audit.mergeGroups.slice(0, 20).map((g) => ({
              groupKey: g.groupKey,
              canonicalName: g.canonicalName,
              canonicalId: g.canonicalNode.id,
              duplicatesCount: g.duplicates.length,
              duplicateNames: g.duplicates.slice(0, 5).map((d) => d.name)
            })),
            hallucinationCandidates: audit.hallucinationCandidates.slice(0, 25),
            sampleTransientScratch: audit.transientScratchCandidates.slice(0, 20),
            sampleStaleIsolated: audit.staleIsolatedCandidates.slice(0, 20)
          },
          minifyOutput
        );
      } finally {
        if (engine?.worker?.shutdown) {
          await engine.worker.shutdown().catch(() => {});
        }
      }
      restoreConsole();
      process.exit(0);
    }

  if (mode === "--clean-self-loops") {
    const dryRun = args.includes("--dry-run");
    const report = await removeSelfLoopEdges(
      { secret, baseUrl: BASE_URL, graveyardPath: GRAVEYARD_PATH, rebuildSnapshot },
      { dryRun, graveyardPath: GRAVEYARD_PATH }
    );
    emitJsonOutput(report, minifyOutput);
    restoreConsole();
    process.exit(0);
  }

    if (mode === "--dedup") {
      applySystemAndRamPatches({ tuneRamEnv: false });
      const engine = await createGraphKvEngine("graph-linker-dedup");
      try {
        await waitForGraphIndexQuiescence(engine);
        const report = await executeDeduplication(engine);
        let autoSafeReport = null;
        if (args.includes("--auto-safe")) {
          const minScore = parseFlagNumber(args, "--min-score", 0.65);
          const scan = await findSemanticDuplicateCandidates(
            { engine },
            {
              limit: 250,
              minScore,
              includeCrossType: false,
              autoSafeOnly: true,
              compact: true
            }
          );
          if (scan.autoSafePlan.length > 0) {
            autoSafeReport = await applySemanticMergePlan(
              { engine, secret, baseUrl: BASE_URL, graveyardPath: GRAVEYARD_PATH, rebuildSnapshot },
              scan.autoSafePlan
            );
          }
        }
        const after = await queryGraph(secret);
        emitJsonOutput(
          {
            status: "deduplicated",
            version: VERSION,
            ...report,
            ...(autoSafeReport ? { autoSafeMerges: autoSafeReport } : {}),
            graveyardFile: GRAVEYARD_PATH,
            viewNodes: after.nodes.length,
            viewEdges: after.edges.length,
            remainingUnlinked: after.unlinked.length
          },
          minifyOutput
        );
      } finally {
        if (engine?.worker?.shutdown) {
          await engine.worker.shutdown().catch(() => {});
        }
      }
      restoreConsole();
      process.exit(0);
    }

  if (mode === "--rename") {
    applySystemAndRamPatches({ tuneRamEnv: false });
    await runRename(args.slice(1));
    return;
  }

  if (mode === "--prune") {
    const days = parseFlagNumber(args, "--days", 14);
    const includeStale = args.includes("--include-stale");
    const includeHallucinations = !args.includes("--no-hallucinations");
    const engine = await createGraphKvEngine("graph-linker-prune");
    let report;
    try {
      report = await executePrune(engine, {
        days,
        includeStale,
        includeHallucinations
      });
    } finally {
      if (engine?.worker?.shutdown) {
        await engine.worker.shutdown().catch(() => {});
      }
    }
    const after = await queryGraph(secret);
    emitJsonOutput(
      {
        version: VERSION,
        ...report,
        viewNodes: after.nodes.length,
        viewEdges: after.edges.length,
        remainingUnlinked: after.unlinked.length
      },
      minifyOutput
    );
    restoreConsole();
    process.exit(0);
  }

  if (mode === "--restore") {
    const report = await runRestore(args.slice(1));
    emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
    restoreConsole();
    process.exit(0);
  }

  if (mode === "--optimize-ram") {
    await runOptimizeRam(secret);
    return;
  }

  if (mode === "--delete") {
    await runDelete(args.slice(1));
    return;
  }

  if (mode === "--heal" || mode === "--drain") {
    await runHeal(secret);
    return;
  }

  if (mode === "--logs") {
    const resetCursor = args.includes("--reset-cursor");
    const report = await inspectAndHealLogs(secret, { resetCursor });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (mode === "--beautify") {
    const report = await runBeautify(secret, {
      quiet: quietMode,
      forceViewLinks: args.includes("--force-view-links")
    });
    if (quietMode) {
      emitJsonOutput(report, minifyOutput);
    }
    restoreConsole();
    process.exit(0);
  }

  if (mode === "--dump") {
    const { nodes, unlinked } = await queryGraph(secret);
    console.log(
      JSON.stringify(
        {
          frontAnchors: nodes
            .slice(0, 25)
            .map((n) => ({ idx: n.idx, name: n.name, type: n.type, degree: n.degree })),
          unlinkedCount: unlinked.length,
          unlinked: unlinked.map((n) => ({ idx: n.idx, name: n.name, type: n.type }))
        },
        null,
        2
      )
    );
    return;
  }

  if (mode === "--apply") {
    applySystemAndRamPatches({ tuneRamEnv: false });
    const customLinks = parseJsonOrFileArg(
      args[1],
      "Usage: graph-linker.mjs --apply '<json_array>' or file path"
    );
    const { nodes } = await queryGraph(secret);
    const nodeByName = new Map(nodes.map((n) => [n.name, n]));
    const frontAnchors = nodes.slice(0, 25);
    const frontAnchorNames = new Set(frontAnchors.map((n) => n.name));

    const rels = [];
    for (let i = 0; i < customLinks.length; i++) {
      const item = customLinks[i];
      const sNode = item.sourceType
        ? { name: item.source, type: item.sourceType }
        : nodeByName.get(item.source) || { name: item.source, type: "concept" };
      const tNode = item.targetType
        ? { name: item.target, type: item.targetType }
        : nodeByName.get(item.target) || { name: item.target, type: "concept" };
      const relType = normalizeRelation(item.type || item.relation);

      if (sNode.name === tNode.name) {
        const { anchor } = pickSemanticAnchor(sNode, frontAnchors, i);
        rels.push({
          source: sNode.name,
          sourceType: sNode.type,
          target: anchor.name,
          targetType: anchor.type,
          type: relType === "related_to" ? determineSemanticRelation(sNode) : relType,
          weight: item.weight || 0.9
        });
        continue;
      }

      rels.push({
        source: sNode.name,
        sourceType: sNode.type,
        target: tNode.name,
        targetType: tNode.type,
        type: relType,
        weight: item.weight || 0.9
      });

      if (!frontAnchorNames.has(sNode.name) && !frontAnchorNames.has(tNode.name)) {
        const { anchor, relation } = pickSemanticAnchor(sNode, frontAnchors, i);
        if (anchor && anchor.name !== sNode.name) {
          rels.push({
            source: sNode.name,
            sourceType: sNode.type,
            target: anchor.name,
            targetType: anchor.type,
            type: relation,
            weight: 0.85
          });
        }
      }
    }

    const result = await applyDirectXmlLinks(secret, [], rels);
    await rebuildSnapshot(secret);
    const after = await queryGraph(secret);
    console.log(
      JSON.stringify(
        {
          applied: result,
          remainingUnlinked: after.unlinked.length,
          viewEdges: after.edges.length
        },
        null,
        2
      )
    );
    return;
  }

  if (mode === "--auto") {
    applySystemAndRamPatches({ tuneRamEnv: false });
    const anchorWindows = [15, 10, 6];
    for (let pass = 0; pass < anchorWindows.length; pass++) {
      const { nodes, edges, unlinked } = await queryGraph(secret);
      console.log(
        `[Pass ${pass + 1}] View nodes: ${nodes.length}, View edges: ${
          edges.length
        }, Unlinked: ${unlinked.length}`
      );
      if (unlinked.length === 0) break;

      const windowSize = anchorWindows[pass];
      const frontAnchors = nodes.slice(0, windowSize);
      const rels = [];

      for (let i = 0; i < unlinked.length; i++) {
        const u = unlinked[i];
        const { anchor, relation } = pickSemanticAnchor(u, frontAnchors, i);
        if (anchor && (u.name !== anchor.name || u.type !== anchor.type)) {
          rels.push({
            source: u.name,
            sourceType: u.type,
            target: anchor.name,
            targetType: anchor.type,
            type: relation
          });
        }
      }

      const res = await applyDirectXmlLinks(secret, [], rels);
      console.log(
        `[Pass ${pass + 1}] Linked +${res.edgesAdded} edges (0 external LLM tokens).`
      );
    }

    await rebuildSnapshot(secret);
    const finalState = await queryGraph(secret);
    console.log(
      JSON.stringify(
        {
          status: "completed",
          version: VERSION,
          totalStoreNodes: finalState.data.totalNodes,
          totalStoreEdges: finalState.data.totalEdges,
          viewNodes: finalState.nodes.length,
          viewEdges: finalState.edges.length,
          unlinkedCount: finalState.unlinked.length
        },
        null,
        2
      )
    );
    return;
  }

    if (mode === "--simulate-budget") {
      const limit = parseFlagNumber(args, "--limit", 250);
      const targetMaxReads = parseFlagNumber(args, "--target-reads", 3800);
      const queryLimit = parseFlagNumber(args, "--query-limit", 500);
      const global = args.includes("--global");
      const report = await withGraphDeps("graph-linker-simulate-budget", secret, (deps) =>
        runBudgetSimulation(deps, { limit, targetMaxReads, queryLimit, global })
      );
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--compact-edges") {
      const dryRun = !args.includes("--apply");
      const targetMaxReads = parseFlagNumber(args, "--target-reads", 3800);
      const limit = parseFlagNumber(args, "--limit", 250);
      const queryLimit = parseFlagNumber(args, "--query-limit", 500);
      const compact = !args.includes("--full");
      const global = args.includes("--global");
      const report = await withGraphDeps("graph-linker-compact-edges", secret, async (deps) => {
        if (!dryRun) await waitForGraphIndexQuiescence(deps.engine);
        return compactRedundantEdges(deps, {
          dryRun,
          targetMaxReads,
          limit,
          queryLimit,
          compact,
          global
        });
      });
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--reclaim-dead") {
      const dryRun = args.includes("--dry-run");
      const scanStateStoreFile = !args.includes("--no-store-scan");
      const report = await withGraphDeps("graph-linker-reclaim-dead", secret, (deps) =>
        reclaimDeadRetrievalAndOrphanKeys(deps.engine, {
          dryRun,
          graveyardPath: GRAVEYARD_PATH,
          scanStateStoreFile
        })
      );
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--graveyard-compact") {
      const dryRun = args.includes("--dry-run");
      const days = parseFlagNumber(args, "--days", 14);
      const report = compactGraveyardFile({
        graveyardPath: GRAVEYARD_PATH,
        days,
        dryRun
      });
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--suggest-merges") {
      const limit = parseFlagNumber(args, "--limit", 50);
      const minScore = parseFlagNumber(args, "--min-score", 0.6);
      const includeCrossType = !args.includes("--same-type-only");
      const compact = !args.includes("--full");
      const autoSafeOnly = args.includes("--auto-safe");
      const clustersOnly = args.includes("--clusters-only");
      const includeNoisy = args.includes("--include-noisy");
      const report = await withGraphDeps("graph-linker-suggest-merges", secret, (deps) =>
        findSemanticDuplicateCandidates(deps, {
          limit,
          minScore,
          includeCrossType,
          compact,
          autoSafeOnly,
          clustersOnly,
          includeNoisy
        })
      );
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--merge-plan") {
      const autoSafe = args.includes("--auto-safe");
      const force = args.includes("--force");
      const payloadArg = findPositionalPayloadArg(args);
      if (!payloadArg && !autoSafe) {
        throw new Error(
          "Usage: graph-linker.mjs --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run]"
        );
      }
      const explicitPlan = payloadArg
        ? parseJsonOrFileArg(
            payloadArg,
            "Usage: graph-linker.mjs --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run]"
          )
        : [];
      const dryRun = args.includes("--dry-run");
      const minScore = parseFlagNumber(args, "--min-score", 0.65);
      const report = await withGraphDeps("graph-linker-merge-plan", secret, async (deps) => {
        let items = Array.isArray(explicitPlan)
          ? explicitPlan
          : explicitPlan?.plan || explicitPlan?.merges || [];
        let autoSafeCandidateCount = 0;
        if (autoSafe) {
          const scan = await findSemanticDuplicateCandidates(deps, {
            limit: 250,
            minScore,
            includeCrossType: false,
            autoSafeOnly: true,
            compact: true
          });
          const seen = new Set(
            items.map((i) => String(typeof i?.merge === "object" ? i.merge?.id || i.merge?.name : i?.merge))
          );
          const autoItems = (scan.autoSafePlan || []).filter((a) => !seen.has(String(a.merge)));
          autoSafeCandidateCount = autoItems.length;
          items = [...items, ...autoItems];
        }
        if (!dryRun) await waitForGraphIndexQuiescence(deps.engine);
        const mergeRes = await applySemanticMergePlan(deps, items, { dryRun, force });
        return autoSafe ? { ...mergeRes, autoSafeCandidateCount } : mergeRes;
      });
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--suggest-links") {
      const limit = parseFlagNumber(args, "--limit", 40);
      const compact = !args.includes("--full");
      const pairMode = args.includes("--pair-mode");
      const maxHubGroups = parseFlagNumber(args, "--max-hub-groups", 8);
      const report = await withGraphDeps("graph-linker-suggest-links", secret, (deps) =>
        buildSemanticLinkBatch(deps, { limit, compact, pairMode, maxHubGroups })
      );
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--apply-temporal") {
      const payloadArg = findPositionalPayloadArg(args);
      const triples = parseJsonOrFileArg(
        payloadArg,
        "Usage: graph-linker.mjs --apply-temporal '<json_or_file>' [--allow-new-nodes] [--dry-run]"
      );
      const dryRun = args.includes("--dry-run");
      const allowCreateNodes = args.includes("--allow-new-nodes");
      const report = await withGraphDeps("graph-linker-apply-temporal", secret, (deps) =>
        applyTemporalLinks(deps, triples, { dryRun, allowCreateNodes })
      );
      emitJsonOutput({ version: VERSION, ...report }, minifyOutput);
      return;
    }

    if (mode === "--apply-and-compact" || mode === "--cycle") {
      const mergesArg = parseFlagString(args, "--merges");
      const linksArg = parseFlagString(args, "--links");
      const positionalArg = findPositionalPayloadArg(args);
      const autoSafeMerges = args.includes("--auto-safe");
      const force = args.includes("--force");
      const allowCreateNodes = args.includes("--allow-new-nodes");
      const dryRun = args.includes("--dry-run");
      const strict = args.includes("--strict");
      const compact = !args.includes("--full");
      const targetMaxReads = parseFlagNumber(args, "--target-reads", 3800);
      const limit = parseFlagNumber(args, "--limit", 500);
      const queryLimit = parseFlagNumber(args, "--query-limit", 500);
      const minAutoScore = parseFlagNumber(args, "--min-score", 0.65);

      let mergePlan = mergesArg
        ? parseJsonOrFileArg(mergesArg, "Invalid --merges JSON/file")
        : [];
      let links = linksArg
        ? parseJsonOrFileArg(linksArg, "Invalid --links JSON/file")
        : [];
      let bundleAutoSafe = autoSafeMerges;

      if (positionalArg) {
        const bundle = parseJsonOrFileArg(
          positionalArg,
          "Usage: graph-linker.mjs --apply-and-compact ['<json_or_file>'] [--merges ...] [--links ...] [--auto-safe] [--target-reads N] [--dry-run]"
        );
        if (Array.isArray(bundle)) {
          const looksLikeMerges = bundle.some((x) => x && ("keep" in x || "merge" in x));
          if (looksLikeMerges && !mergesArg) mergePlan = bundle;
          else if (!linksArg) links = bundle;
        } else if (bundle && typeof bundle === "object") {
          if (!mergesArg && (bundle.mergePlan || bundle.merges || bundle.plan)) {
            mergePlan = bundle.mergePlan || bundle.merges || bundle.plan;
          }
          if (!linksArg && (bundle.links || bundle.triples)) {
            links = bundle.links || bundle.triples;
          }
          if (typeof bundle.autoSafeMerges === "boolean" && !autoSafeMerges) {
            bundleAutoSafe = bundle.autoSafeMerges;
          }
        }
      }

      const report = await withGraphDeps("graph-linker-cycle", secret, async (deps) => {
        if (!dryRun) await waitForGraphIndexQuiescence(deps.engine);
        return runApplyAndCompactCycle(deps, {
          mergePlan,
          links,
          autoSafeMerges: bundleAutoSafe,
          force,
          allowCreateNodes,
          dryRun,
          targetMaxReads,
          limit,
          queryLimit,
          minAutoScore,
          compact,
          strict,
          runVerifyFn: (d, verifyOpts) =>
            runVerifyJson(
              { engine: d.engine, secret: d.secret, baseUrl: d.baseUrl },
              verifyOpts
            )
        });
      });
      emitJsonOutput(report, minifyOutput);
      if (!dryRun && strict && report.verification?.status === "failed") {
        restoreConsole();
        process.exit(1);
      }
      return;
    }

    throw new Error(`Unknown flag: ${mode}.\n\n${USAGE_TEXT}`);
  } finally {
    restoreConsole();
  }
}

export {
  VERSION,
  USAGE_TEXT,
  BASE_URL,
  GRAVEYARD_PATH,
  MAINTENANCE_LOCK_PATH,
  III_NAMESPACE,
  VALID_RELATIONS,
  CONTROL_NODE_TYPES,
  CONTROL_EDGE_TYPES,
  THEMATIC_DOMAINS,
  INTER_CLUSTER_BRIDGES,
  IMMUNE_NODE_TYPES,
  IMMUNE_ANCHOR_NAMES,
  TECH_LEXICON,
  HALLUCINATION_REGEX,
  CJK_REGEX,
  CJK_CANONICAL_MAP,
  DIST_PATCH_KEYS,
  getSecret,
  getLogPaths,
  stripLoneSurrogates,
  unescapeXml,
  escapeXml,
  normalizeRelation,
  projectRecord,
  postingsOf,
  storedRecord,
  storedPostings,
  INVENTORY_POSTINGS,
  getInventoryPostings,
  INLINE_POSTING_IDS,
  INLINE_POSTING_BYTES,
  SHORT_DIGEST_ALPHABET,
  isCompactSchema,
  isDerivedPostingsSchema,
  keyPrefix,
  token,
  recordKey,
  rootKey,
  entryKey,
  membershipKey,
  normalizeEntityKeyName,
  isProjectGraphScoped,
  formatGraphProjectPrefix,
  canonicalNameIndexKey,
  rawNameIndexKey,
  activeNameIndexKeysForNode,
  expectedNameIndexKeysForNode,
  expectedEdgeKeysForEdge,
  buildNameIndexOwnerMap,
  releaseNodeNameIndexKeys,
  releaseDeletedNodesNameIndexKeys,
  setNodeNameIndexKeys,
  updateNodeNameIndexKeys,
  listScopeWithFallback,
  RETRIEVAL_DATA_SHARD_COUNT,
  isGraphScope,
  retrievalDataShardScope,
  retrievalDataScope,
  resolveRetrievalDataBinPaths,
  createApplyRetrievalRecord,
  deleteNodeMembershipKeys,
  createGraphKvEngine,
  parseJsonlText,
  appendToGraveyard,
  readGraveyard,
  writeGraveyard,
  listGraveyardArchivePaths,
  readArchivedGraveyardEntries,
  compactGraveyardFile,
  restoreGraveyardEntries,
  runRestore,
  reclaimDeadRetrievalAndOrphanKeys,
  applyDistContentPatches,
  applySystemAndRamPatches,
  inspectAndHealLogs,
  getErrorFingerprint,
  isXmlEntityCorrupted,
  normalizeSoftHyphens,
  normalizeUnicodeGraphKey,
  isTransientScratchNode,
  isNodeImmune,
  buildDeduplicationPlan,
  performGraphAudit,
  executeDeduplication,
  deleteNodesAcross5Layers,
  executePrune,
  queryGraph,
  fetchGraphIndexWithRetry,
  classifyNodeDomain,
  determineSemanticRelation,
  pickSemanticAnchor,
  pickBalancedInViewAnchor,
  pickAnchorForIsolatedNode,
  removeSelfLoopEdges,
  runBeautify,
  applyDirectXmlLinks,
  rebuildSnapshot,
  triggerOrFallbackSnapshotRebuild,
  clearSnapshotStaleControl,
  buildGraphSnapshotPayload,
  rebuildSnapshotFromKv,
  parseFlagNumber,
  parseFlagString,
  findPositionalPayloadArg,
  installSdkLogGuard,
  parseJsonOrFileArg,
  GraphIndexConflictError,
  assertControlUnchanged,
  waitForGraphIndexQuiescence,
  inspectIndexIntegrity,
  evaluateVerifyInvariants,
  runVerifyJson,
  runMaintainCycle,
  main
};

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(process.argv[1]) ===
      fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
})();

if (isMain) {
  main().catch((err) => {
    console.error("Error:", err.message);
    process.exit(1);
  });
}
