import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import {
  VERSION,
  USAGE_TEXT,
  INVENTORY_POSTINGS,
  getInventoryPostings,
  INLINE_POSTING_IDS,
  SHORT_DIGEST_ALPHABET,
  RETRIEVAL_DATA_SHARD_COUNT,
  isGraphScope,
  retrievalDataShardScope,
  retrievalDataScope,
  resolveRetrievalDataBinPaths,
  keyPrefix,
  token,
  recordKey,
  rootKey,
  entryKey,
  normalizeEntityKeyName,
  canonicalNameIndexKey,
  expectedNameIndexKeysForNode,
  expectedEdgeKeysForEdge,
  buildNameIndexOwnerMap,
  releaseDeletedNodesNameIndexKeys,
  updateNodeNameIndexKeys,
  projectRecord,
  storedRecord,
  storedPostings,
  normalizeSoftHyphens,
  normalizeUnicodeGraphKey,
  isTransientScratchNode,
  isXmlEntityCorrupted,
  getErrorFingerprint,
  buildDeduplicationPlan,
  classifyNodeDomain,
  determineSemanticRelation,
  queryGraph,
  fetchGraphIndexWithRetry,
  pickAnchorForIsolatedNode,
  removeSelfLoopEdges,
  runBeautify,
  applyDistContentPatches,
  inspectAndHealLogs,
  compactGraveyardFile,
  restoreGraveyardEntries,
  reclaimDeadRetrievalAndOrphanKeys,
  createApplyRetrievalRecord,
  GraphIndexConflictError,
  assertControlUnchanged,
  waitForGraphIndexQuiescence,
  inspectIndexIntegrity,
  listGraveyardArchivePaths,
  evaluateVerifyInvariants,
  runVerifyJson,
  runMaintainCycle,
  clearSnapshotStaleControl,
  parseFlagString,
  findPositionalPayloadArg,
  installSdkLogGuard
} from "../skill/agentmemory-graph-linker/scripts/graph-linker.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GRAPH_LINKER_PATH = path.resolve(
  __dirname,
  "../skill/agentmemory-graph-linker/scripts/graph-linker.mjs"
);

test("normalizeSoftHyphens and normalizeUnicodeGraphKey normalize soft/non-breaking hyphens and zero-width chars", () => {
  assert.equal(normalizeSoftHyphens("agent\u2011memory\u00adlinker\u200b  v4"), "agent-memory-linker v4");
  assert.equal(normalizeSoftHyphens("foo\u2010bar\u2212baz\\"), "foo-bar-baz");
  assert.equal(normalizeUnicodeGraphKey("Smart\u2011AI\u2014Router"), "smart-ai-router");
});

test("isTransientScratchNode identifies scratch paths/artifacts and preserves valid nodes", () => {
  const scratchNodes = [
    { name: "" },
    { name: "/tmp/build-output.log" },
    { name: "/private/tmp/cache.json" },
    { name: "/Users/dev/.gemini/antigravity/brain/1/.system_generated/steps/2/output.txt" },
    { name: "/Users/dev/.user_uploaded/img.png" },
    { name: "media_170000_deadbeef.png" },
    { name: "task-9.log" },
    { name: "steps/4/output.txt" },
    { name: "obs_abc123" },
    { name: "cap_xyz789" },
    { name: "/var/folders/12/34/T/tmp.txt" },
    { name: "workspace" }
  ];
  for (const node of scratchNodes) {
    assert.equal(isTransientScratchNode(node), true, `expected scratch: ${node.name}`);
  }

  const validNodes = [
    { name: "router/smart-router.mjs" },
    { name: "Smart AI Router" },
    { name: "agentmemory-graph-linker" }
  ];
  for (const node of validNodes) {
    assert.equal(isTransientScratchNode(node), false, `expected valid: ${node.name}`);
  }
});

test("buildDeduplicationPlan merges \\u2011 duplicates preferring ASCII '-' and triggers singleNodeRenames on isolated \\u2011", () => {
  const nodes = [
    // Duplicate pair: ASCII '-' vs Unicode \u2011 (even if \u2011 has slightly higher degree, ASCII is preferred)
    { id: "n_uni", type: "concept", name: "smart\u2011router" },
    { id: "n_ascii", type: "concept", name: "smart-router" },
    // Isolated node with \u2011 -> should trigger singleNodeRenames
    { id: "n_iso", type: "tool", name: "edge\u2011compactor" },
    // Isolated XML-corrupted node -> should trigger singleNodeRenames
    { id: "n_xml", type: "concept", name: "A &amp;quot;B&amp;quot;" },
    // Clean isolated node -> should not be touched
    { id: "n_clean", type: "concept", name: "clean-node" }
  ];

  const degreeMap = new Map([
    ["n_uni", 3],
    ["n_ascii", 1],
    ["n_iso", 2],
    ["n_xml", 1],
    ["n_clean", 4]
  ]);
  const fixedNodeIds = new Set();

  const plan = buildDeduplicationPlan(nodes, degreeMap, fixedNodeIds);

  assert.equal(plan.mergeGroups.length, 1);
  assert.equal(plan.mergeGroups[0].canonicalNode.id, "n_ascii");
  assert.equal(plan.mergeGroups[0].canonicalName, "smart-router");
  assert.deepEqual(
    plan.mergeGroups[0].duplicates.map((d) => d.id),
    ["n_uni"]
  );

  assert.equal(plan.singleNodeRenames.length, 2);
  const renameById = new Map(plan.singleNodeRenames.map((r) => [r.node.id, r]));
  assert.equal(renameById.get("n_iso")?.oldName, "edge\u2011compactor");
  assert.equal(renameById.get("n_iso")?.newName, "edge-compactor");
  assert.equal(renameById.get("n_xml")?.newName, 'A "B"');
});

test("classifyNodeDomain and determineSemanticRelation classify domains and relations accurately", () => {
  assert.equal(
    classifyNodeDomain({ type: "file", name: "router/smart-router.mjs" }).id,
    "ai_models"
  );
  assert.equal(
    classifyNodeDomain({ type: "concept", name: "agentmemory sqlite metrics" }).id,
    "agentmemory"
  );
  assert.equal(
    classifyNodeDomain({ type: "concept", name: "Samsung Galaxy Z Fold 3 termux" }).id,
    "mobile_nodes"
  );
  assert.equal(
    classifyNodeDomain({ type: "file", name: "lib/main_screen.dart" }).id,
    "flutter_ui"
  );
  assert.equal(
    classifyNodeDomain({ type: "song", name: "Hollywood Tonight" }).id,
    "macos_audio"
  );
  assert.equal(
    classifyNodeDomain({ type: "tool", name: "git npm cli" }).id,
    "dev_tooling"
  );

  assert.equal(determineSemanticRelation({ type: "file", name: "router/smart-router.mjs" }), "modifies");
  assert.equal(determineSemanticRelation({ type: "file", name: "SKILL.md" }), "imports");
  assert.equal(determineSemanticRelation({ type: "file", name: "package.json" }), "depends_on");
  assert.equal(determineSemanticRelation({ type: "error", name: "xcodebuild not found" }), "causes");
  assert.equal(isXmlEntityCorrupted("foo &amp;bar"), true);
  assert.equal(
    getErrorFingerprint({ type: "error", name: "xcodebuild: error: unable to find utility" })?.fingerprint,
    "error_fp:xcodebuild_not_found"
  );
});

test("evaluateVerifyInvariants and runVerifyJson enforce non-destructive v4.7.1 verification gates", async () => {
  assert.equal(VERSION, "4.7.1");
  // Backward-compatible fallback when budgetExhausted is omitted
  assert.equal(
    evaluateVerifyInvariants(
      { unlinkedCount: 0, globalDeg0Count: 0, incompleteRecords: 0, auditReducible: 0, truncated: true },
      false
    ).verified,
    true
  );
  assert.equal(
    evaluateVerifyInvariants(
      { unlinkedCount: 0, globalDeg0Count: 0, incompleteRecords: 0, auditReducible: 0, truncated: true },
      true
    ).verified,
    false
  );
  // v4.3 separation: pageTruncated (500-node cursor) passes strict if budgetExhausted is false
  const pagedWithinBudget = evaluateVerifyInvariants(
    {
      unlinkedCount: 0,
      globalDeg0Count: 0,
      incompleteRecords: 0,
      auditReducible: 0,
      truncated: true,
      budgetExhausted: false
    },
    true
  );
  assert.equal(pagedWithinBudget.verified, true);
  assert.equal(pagedWithinBudget.checks.untruncated, false);
  assert.equal(pagedWithinBudget.checks.budgetWithinLimit, true);
  assert.equal(pagedWithinBudget.checks.strictBudgetOk, true);

  assert.equal(
    evaluateVerifyInvariants(
      {
        unlinkedCount: 0,
        globalDeg0Count: 0,
        incompleteRecords: 0,
        auditReducible: 0,
        truncated: false,
        budgetExhausted: true
      },
      true
    ).verified,
    false
  );
  assert.equal(
    evaluateVerifyInvariants(
      { unlinkedCount: 1, globalDeg0Count: 0, incompleteRecords: 0, auditReducible: 0, truncated: false },
      false
    ).verified,
    false
  );
  const viewOnlyHealthy = evaluateVerifyInvariants(
    {
      unlinkedCount: 80,
      trulyIsolatedViewCount: 0,
      globalDeg0Count: 0,
      selfLoopCount: 0,
      incompleteRecords: 0,
      auditReducible: 0,
      truncated: true,
      budgetExhausted: false
    },
    true
  );
  assert.equal(viewOnlyHealthy.verified, true);
  assert.equal(viewOnlyHealthy.checks.viewLinked, false);
  assert.equal(viewOnlyHealthy.checks.noTrulyIsolatedInView, true);
  assert.equal(viewOnlyHealthy.checks.noSelfLoops, true);

  const hasSelfLoop = evaluateVerifyInvariants(
    {
      unlinkedCount: 0,
      trulyIsolatedViewCount: 0,
      globalDeg0Count: 0,
      selfLoopCount: 1,
      incompleteRecords: 0,
      auditReducible: 0,
      truncated: false,
      budgetExhausted: false
    },
    true
  );
  assert.equal(hasSelfLoop.verified, false);
  assert.equal(hasSelfLoop.checks.noSelfLoops, false);

  const hasTrulyIso = evaluateVerifyInvariants(
    {
      unlinkedCount: 1,
      trulyIsolatedViewCount: 1,
      globalDeg0Count: 0,
      selfLoopCount: 0,
      incompleteRecords: 0,
      auditReducible: 0,
      truncated: false,
      budgetExhausted: false
    },
    true
  );
  assert.equal(hasTrulyIso.verified, false);
  assert.equal(hasTrulyIso.checks.noTrulyIsolatedInView, false);

  const mockNodes = [
    { id: "n1", type: "project", name: "AgentMemory" },
    { id: "n2", type: "file", name: "router/smart-router.mjs" }
  ];
  const mockEdges = [
    { id: "e1", sourceNodeId: "n1", targetNodeId: "n2", type: "uses", isLatest: true }
  ];
  const mockEngine = {
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") return mockNodes;
      if (bucket === "mem:graph:edges") return mockEdges;
      return [];
    }
  };
  const makeMockFetch = (indexPayload, queryOverrides = {}) => async (url) => {
    if (url.endsWith("/agentmemory/graph/query")) {
      return {
        ok: true,
        async json() {
          return {
            nodes: mockNodes,
            edges: mockEdges,
            totalNodes: 2,
            totalEdges: 1,
            truncated: false,
            ...queryOverrides
          };
        }
      };
    }
    if (url.endsWith("/agentmemory/graph/index")) {
      return {
        ok: true,
        async json() {
          return indexPayload;
        }
      };
    }
    if (url.endsWith("/agentmemory/graph/stats")) {
      return {
        ok: true,
        async json() {
          return { coverage: "complete" };
        }
      };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  for (const [indexPayload, queryOverrides] of [
    [{ ready: true, state: "ready", coverage: "complete", incompleteRecords: 0 }, { truncated: false }],
    [{ ready: true, state: "ready", control: { incompleteRecords: 0 } }, { totalNodes: 600, truncated: true }]
  ]) {
    const report = await runVerifyJson(
      {
        engine: mockEngine,
        secret: "mock-secret",
        baseUrl: "http://mock.local",
        fetchImpl: makeMockFetch(indexPayload, queryOverrides),
        maintenanceLockPath: path.join(os.tmpdir(), "nonexistent-lock-file.lock")
      },
      { strict: true }
    );

    assert.equal(report.status, "verified");
    assert.equal(report.version, "4.7.1");
    assert.equal(report.invariants.unlinkedCount, 0);
    assert.equal(report.invariants.trulyIsolatedViewCount, 0);
    assert.equal(report.invariants.viewOnlyUnlinkedCount, 0);
    assert.equal(report.invariants.selfLoopCount, 0);
    assert.equal(report.invariants.globalDeg0Count, 0);
    assert.equal(report.invariants.incompleteRecords, 0);
    assert.equal(report.invariants.auditReducible, 0);
    assert.equal(report.invariants.pageTruncated, Boolean(queryOverrides.truncated));
    assert.equal(report.invariants.budgetExhausted, false);
    assert.equal(report.invariants.indexSchema, null);
    assert.equal(report.invariants.singleScopeBytes, null);
    assert.ok(report.invariants.estimatedReads <= report.invariants.maxReads);
    assert.equal(report.checks.indexComplete, true);
    assert.equal(report.checks.budgetWithinLimit, true);
    assert.equal(report.checks.strictBudgetOk, true);
  }

  const schema3Report = await runVerifyJson(
    {
      engine: {
        ...mockEngine,
        async kvGet(bucket, key) {
          if (bucket === "mem:graph:retrieval-control" && key === "current") {
            return { buildId: "b3", schema: 3 };
          }
          return null;
        }
      },
      secret: "mock-secret",
      baseUrl: "http://mock.local",
      fetchImpl: makeMockFetch({ ready: true, state: "ready", singleScopeBytes: 524288, incompleteRecords: 0 }),
      maintenanceLockPath: path.join(os.tmpdir(), "nonexistent-lock-file.lock")
    },
    { strict: true }
  );
  assert.equal(schema3Report.invariants.indexSchema, 3);
  assert.equal(schema3Report.invariants.singleScopeBytes, 524288);
});

test("CLI --help prints v4.7.1 usage and unknown flags exit non-zero without touching live DB", async () => {
  const isolatedDataDir = path.join(os.tmpdir(), `agm-isolated-${process.pid}`);
  const isolatedEnv = {
    ...process.env,
    AGENTMEMORY_DATA_DIR: isolatedDataDir,
    AGENTMEMORY_SECRET: ""
  };

  const { stdout } = await execFileAsync(process.execPath, [GRAPH_LINKER_PATH, "--help"], {
    env: isolatedEnv
  });
  assert.match(stdout, /AgentMemory Graph Linker v4\.7\.1/);
  assert.match(stdout, /--maintain/);
  assert.match(stdout, /--force-view-links/);
  assert.match(stdout, /--clean-self-loops/);
  assert.match(stdout, /--verify-json/);
  assert.match(stdout, /--simulate-budget/);
  assert.match(stdout, /--compact-edges/);
  assert.match(stdout, /--global/);
  assert.match(stdout, /--reclaim-dead/);
  assert.match(stdout, /--graveyard-compact/);
  assert.match(stdout, /--suggest-merges/);
  assert.match(stdout, /--auto-safe/);
  assert.match(stdout, /--merge-plan/);
  assert.match(stdout, /--suggest-links/);
  assert.match(stdout, /--pair-mode/);
  assert.match(stdout, /--apply-temporal/);
  assert.match(stdout, /--apply-and-compact/);
  assert.match(stdout, /--quiet/);
  assert.equal(stdout.trim(), USAGE_TEXT.trim());

  await assert.rejects(
    execFileAsync(process.execPath, [GRAPH_LINKER_PATH, "--not-a-valid-flag"], {
      env: isolatedEnv
    }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /Unknown flag: --not-a-valid-flag/);
      assert.match(err.stderr, /AgentMemory Graph Linker v4\.7\.1/);
      return true;
    }
  );
});

test("v4.3 CLI helpers parse flag values in any order and filter SDK OTel stdout chatter", () => {
  const argv = ["--apply-and-compact", "--target-reads", "3700", "--merges", "m.json", "--auto-safe", "bundle.json"];
  assert.equal(parseFlagString(argv, "--merges"), "m.json");
  assert.equal(parseFlagString(argv, "--links"), null);
  assert.equal(findPositionalPayloadArg(argv), "bundle.json");
  assert.equal(
    findPositionalPayloadArg(["--merge-plan", "--auto-safe", "--min-score", "0.7"]),
    null
  );

  const captured = [];
  const origLog = console.log;
  const origDebug = console.debug;
  const origWarn = console.warn;
  console.log = (...parts) => captured.push(["log", parts.join(" ")]);
  console.debug = (...parts) => captured.push(["debug", parts.join(" ")]);
  console.warn = (...parts) => captured.push(["warn", parts.join(" ")]);

  const restore = installSdkLogGuard({ suppressSdkStdout: true, verbose: false });
  try {
    console.debug("[iii] Worker registered with ID: abc");
    console.log("[OTel] Connected to engine");
    console.warn("[iii] Worker metrics disabled: OpenTelemetry not initialized.");
    console.log('{"ok":true}');
  } finally {
    restore();
    console.log = origLog;
    console.debug = origDebug;
    console.warn = origWarn;
  }

  assert.deepEqual(captured, [["log", '{"ok":true}']]);
});

test("v4.3 applyDistContentPatches patches all 10 0.9.33 anchors, upgrades v4.1 lock guards, and is idempotent", () => {
  const rawDistSnippet = [
    "const reader = createGraphIndexReader(state, { maxReads: 2048, maxBytes: 4 * 1024 * 1024 });",
    'function parseAttrs(raw) {\n\tconst attrs = {};\n\tconst attrRegex = /([A-Za-z_][\\w:-]*)="([^"]*)"/g;\n\tlet m;\n\twhile ((m = attrRegex.exec(raw)) !== null) attrs[m[1]] = m[2];\n\treturn attrs;\n}',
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
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) aliases.push(propMatch[1]);",
    "\t}",
    '\tconst relRegex = /<relationship\\s+type="([^"]+)"\\s+source="([^"]+)"\\s+target="([^"]+)"\\s+weight="([^"]+)"(?:\\s+valid_from="([^"]*)")?(?:\\s+valid_to="([^"]*)")?[^>]*>([\\s\\S]*?)<\\/relationship>/g;',
    "\twhile ((match = relRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst sourceName = match[2];",
    "\t\tconst targetName = match[3];",
    "\t}",
    "}",
    "const MAX_HEURISTIC_EDGES_PER_OBS = 12;",
    "const nodeFor = (type, name, obsId) => {\n\t\tconst trimmed = name.trim();\n\t\tif (!trimmed) return null;",
    "\t\tfor (let i = 0; i + 1 < fileNodes.length; i++) link(fileNodes[i], fileNodes[i + 1]);\n\t}\n\treturn {\n\t\tnodes,\n\t\tedges\n\t};",
    '\tsdk.registerFunction("mem::graph-extract", async (data) => {\n\t\tconst kv = await pinGraphState(state);\n\t\tif (!data.observations || data.observations.length === 0) return {\n\t\t\tsuccess: false,\n\t\t\terror: "No observations provided"\n\t\t};',
    '\t\t\t\tconst parsed = parseGraphXml(await provider.compress(GRAPH_EXTRACTION_SYSTEM, prompt), obsIds);\n\t\t\t\tnodes = nodes.concat(parsed.nodes);\n\t\t\t\tedges = edges.concat(parsed.edges);',
    '\t\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds, {\n\t\t\t\tnodesExtracted: nodes.length,\n\t\t\t\tedgesExtracted: edges.length\n\t\t\t});',
    '\t\ttry {\n\t\t\tconst compressed = (await kv.list(KV.observations(data.sessionId))).filter((o) => o.title);\n\t\t\tif (compressed.length > 0) fireVoid("mem::graph-extract", { observations: compressed });\n\t\t} catch (err) {'
  ].join("\n");

  const first = applyDistContentPatches(rawDistSnippet);
  assert.equal(first.changed, true);
  for (const [k, st] of Object.entries(first.filePatches)) {
    if (k === "extractBatchLockGuard") {
      assert.equal(st, "pattern_not_found", "extractBatchLockGuard is 0.9.40+ only");
      continue;
    }
    assert.notEqual(st, "pattern_not_found", `expected patch ${k} to match`);
    assert.notEqual(st, "already_patched", `expected fresh patch on ${k}`);
  }
  assert.match(first.content, /MAX_HEURISTIC_EDGES_PER_OBS = 4;/);
  assert.match(first.content, /obsIds\.slice\(-32\)/);
  assert.match(first.content, /const decodeTemporalXml = \(raw\) =>/);
  assert.match(first.content, /const homeLockFile = join\(homedir\(\), "\.agentmemory", "maintenance\.lock"\);/);

  const second = applyDistContentPatches(first.content);
  assert.equal(second.changed, false);
  for (const [k, st] of Object.entries(second.filePatches)) {
    if (k === "extractBatchLockGuard") continue;
    assert.equal(st, "already_patched", `expected idempotent status on ${k}`);
  }

  const v41Locked = [
    '\t\tconst isDirectXml = data.observations.some((o) => o && o.title === "DIRECT_GRAPH_XML");',
    '\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    '\t\tif (!isDirectXml && existsSync(lockFile)) return { success: true, nodesAdded: 0, edgesAdded: 0, skipped: "maintenance_locked" };',
    "\t\ttry {",
    '\t\t\tconst lockFile = join(process.env["AGENTMEMORY_DATA_DIR"] || join(homedir(), ".agentmemory"), "maintenance.lock");',
    "\t\t\tif (!existsSync(lockFile)) {",
    '\t\t\t\tconst gmKey = "graph_wm:" + data.sessionId;'
  ].join("\n");
  const upgraded = applyDistContentPatches(v41Locked);
  assert.equal(upgraded.changed, true);
  assert.equal(upgraded.filePatches.graphExtractLockGuard, "upgraded_graph_extract_lock_dual_path");
  assert.equal(upgraded.filePatches.sessionStoppedWatermark, "upgraded_session_stopped_watermark_dual_path");
});

test("v4.3 createApplyRetrievalRecord deletes record:* and empty non-inventory roots while preserving inventory roots", async () => {
  const dataStore = new Map();
  const ctrlStore = new Map();
  const ops = [];

  const apply = createApplyRetrievalRecord({
    kvGet: async (bucket, key) =>
      bucket === "mem:graph:retrieval-data" ? dataStore.get(key) ?? null : ctrlStore.get(key) ?? null,
    kvSet: async (bucket, key, val) => {
      ops.push(["set", bucket, key]);
      if (bucket === "mem:graph:retrieval-data") dataStore.set(key, structuredClone(val));
      else ctrlStore.set(key, structuredClone(val));
    },
    kvDelete: async (bucket, key) => {
      ops.push(["del", bucket, key]);
      if (bucket === "mem:graph:retrieval-data") dataStore.delete(key);
      else ctrlStore.delete(key);
    }
  });

  const buildId = "b_test";
  const initialControl = {
    buildId,
    revision: 0,
    nodes: 0,
    edges: 0,
    historyEdges: 0,
    incompleteRecords: 0,
    nodesByType: {},
    edgesByType: {}
  };

  const nodeObj = {
    id: "gn_del_1",
    type: "concept",
    name: "ZxQ",
    properties: {},
    sourceObservationIds: [],
    createdAt: "2026-11-24T00:00:00Z"
  };

  const { next: ctrlAfterInsert } = await apply(initialControl, "node", "gn_del_1", nodeObj);
  const recKey = recordKey(buildId, "node", "gn_del_1");
  const invRootKey = rootKey(buildId, token("nodes", ""));
  const nameRootKey = rootKey(buildId, token("name", "ZxQ"));
  assert.ok(dataStore.has(recKey));
  assert.equal(dataStore.get(invRootKey)?.count, 1);
  assert.equal(dataStore.get(nameRootKey)?.count, 1);

  await apply(ctrlAfterInsert, "node", "gn_del_1", null);
  assert.equal(dataStore.has(recKey), false, "deleted record must not leave a tombstone");
  assert.equal(dataStore.has(nameRootKey), false, "empty non-inventory root must be deleted");
  assert.deepEqual(dataStore.get(invRootKey), { head: null, count: 0 });
  assert.ok(ops.some(([op, b, k]) => op === "del" && b === "mem:graph:retrieval-data" && k === recKey));
});

test("v4.3 reclaimDeadRetrievalAndOrphanKeys cleans graveyard + verified .bin tombstones/roots + orphans safely", async () => {
  const buildId = "b_reclaim";
  const invPosting = Array.from(INVENTORY_POSTINGS)[0];
  const invRootKey = rootKey(buildId, invPosting);
  const deadGraveRecKey = recordKey(buildId, "node", "gn_dead_grave");
  const deadBinEdgeKey = recordKey(buildId, "edge", "ge_dead_bin");
  const deadEmptyRootKey = rootKey(buildId, "dead_posting_123");
  const nowActiveRootKey = rootKey(buildId, "revived_posting_456");

  const retrievalData = new Map([
    [deadGraveRecKey, { row: null, postings: [] }],
    [deadBinEdgeKey, { row: null, postings: [] }],
    [deadEmptyRootKey, { head: null, count: 0 }],
    // In live KV this root became active again, even though stale .bin had count=0 -> must NOT delete
    [nowActiveRootKey, { head: "entry_1", count: 1 }],
    [invRootKey, { head: null, count: 0 }]
  ]);
  const nodeDegrees = new Map([
    ["gn_live", 1],
    ["gn_orphan_deg", 2]
  ]);
  const nameIndex = new Map([
    ["concept|LiveNode", "gn_live"],
    ["concept|OrphanName", "gn_dead"]
  ]);
  const edgeKeys = new Map([
    ["gn_live|gn_live|uses", "ge_live"],
    ["gn_live|gn_dead|uses", "ge_dead"]
  ]);

  const engine = {
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") return [{ id: "gn_live", type: "concept", name: "LiveNode" }];
      if (bucket === "mem:graph:edges") {
        return [{ id: "ge_live", sourceNodeId: "gn_live", targetNodeId: "gn_live", type: "uses", isLatest: true }];
      }
      return [];
    },
    async kvListKeys(bucket) {
      if (bucket === "mem:graph:node-degree") return Array.from(nodeDegrees.keys());
      if (bucket === "mem:graph:name-index") return Array.from(nameIndex.keys());
      if (bucket === "mem:graph:edge-key") return Array.from(edgeKeys.keys());
      if (bucket === "mem:graph:retrieval-data") {
        throw new Error("payload_too_large: 102MB exceeds 64MiB");
      }
      return [];
    },
    async kvGet(bucket, key) {
      if (bucket === "mem:graph:retrieval-control") return { buildId };
      if (bucket === "mem:graph:retrieval-data") return retrievalData.get(key) ?? null;
      return null;
    },
    async kvDelete(bucket, key) {
      if (bucket === "mem:graph:retrieval-data") retrievalData.delete(key);
      if (bucket === "mem:graph:node-degree") nodeDegrees.delete(key);
      if (bucket === "mem:graph:name-index") nameIndex.delete(key);
      if (bucket === "mem:graph:edge-key") edgeKeys.delete(key);
    }
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-reclaim-test-"));
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  const binPath = path.join(tmpDir, "mem%3Agraph%3Aretrieval-data.bin");
  try {
    fs.writeFileSync(
      graveyardPath,
      JSON.stringify({ kind: "node", node: { id: "gn_dead_grave", type: "concept", name: "DeadGrave", sourceObservationIds: [] } }) + "\n"
    );
    const staleSnapshot = {
      [deadBinEdgeKey]: { row: null, postings: [] },
      [deadEmptyRootKey]: { head: null, count: 0 },
      [nowActiveRootKey]: { head: null, count: 0 },
      [invRootKey]: { head: null, count: 0 }
    };
    const binBuf = Buffer.concat([Buffer.from(JSON.stringify(staleSnapshot)), Buffer.from([0, 1, 2, 3, 4, 5, 6, 7])]);
    fs.writeFileSync(binPath, binBuf);

    const dryReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: true,
      graveyardPath,
      retrievalDataFilePath: binPath
    });
    assert.equal(dryReport.status, "dry_run");
    assert.equal(dryReport.storeFileScanned, true);
    assert.equal(dryReport.totalKeysDeleted, 0);
    assert.equal(dryReport.tombstoneNodesFound, 1);
    assert.equal(dryReport.tombstoneEdgesFound, 1);
    assert.equal(dryReport.emptyRootsFound, 1);
    assert.equal(dryReport.orphanNodeDegreesFound, 1);
    assert.equal(dryReport.orphanNameIndexFound, 1);
    assert.equal(dryReport.orphanEdgeKeysFound, 1);

    const liveReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: false,
      graveyardPath,
      retrievalDataFilePath: binPath
    });
    assert.equal(liveReport.status, "reclaimed");
    assert.equal(liveReport.totalKeysDeleted, 6);
    assert.equal(retrievalData.has(deadGraveRecKey), false);
    assert.equal(retrievalData.has(deadBinEdgeKey), false);
    assert.equal(retrievalData.has(deadEmptyRootKey), false);
    assert.equal(retrievalData.has(nowActiveRootKey), true, "active root in live KV must be spared");
    assert.equal(retrievalData.has(invRootKey), true, "inventory root must never be deleted");
    assert.equal(nodeDegrees.has("gn_orphan_deg"), false);
    assert.equal(nameIndex.has("concept|OrphanName"), false);
    assert.equal(edgeKeys.has("gn_live|gn_dead|uses"), false);
    assert.equal(nodeDegrees.has("gn_live"), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.3 compactGraveyardFile archives old entries to gzip and restoreGraveyardEntries restores edges from archive", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-graveyard-test-"));
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  const oldDate = new Date(Date.now() - 25 * 24 * 60 * 60 * 1000).toISOString();
  const recentDate = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();

  const oldEdgeEntry = {
    kind: "edge",
    archivedAt: oldDate,
    reason: "edge_compacted_budget",
    edge: { id: "ge_old_arch", sourceNodeId: "n1", targetNodeId: "n2", type: "related_to", weight: 0.4, isLatest: true }
  };
  const recentNodeEntry = {
    kind: "node",
    archivedAt: recentDate,
    reason: "manual_delete",
    node: { id: "gn_recent", type: "concept", name: "RecentNode", properties: {}, sourceObservationIds: [] }
  };

  try {
    fs.writeFileSync(
      graveyardPath,
      [JSON.stringify(oldEdgeEntry), JSON.stringify(recentNodeEntry)].join("\n") + "\n"
    );

    const compacted = compactGraveyardFile({ graveyardPath, days: 14, dryRun: false });
    assert.equal(compacted.status, "compacted");
    assert.equal(compacted.archivedCount, 1);
    assert.equal(compacted.hotKeptCount, 1);
    const archives = listGraveyardArchivePaths(tmpDir);
    assert.equal(archives.length, 1);
    assert.match(archives[0], /\.jsonl\.gz$/);

    const stores = {
      "mem:graph:nodes": new Map([
        ["n1", { id: "n1", type: "project", name: "Hub", properties: {}, sourceObservationIds: [] }],
        ["n2", { id: "n2", type: "concept", name: "Leaf", properties: {}, sourceObservationIds: [] }]
      ]),
      "mem:graph:edges": new Map(),
      "mem:graph:edge-key": new Map(),
      "mem:graph:node-degree": new Map()
    };
    const mockEngine = {
      async kvList(b) {
        return Array.from((stores[b] || new Map()).values());
      },
      async kvGet(b) {
        if (b === "mem:graph:retrieval-control") return { buildId: "b_arch", nodes: 2, edges: 0 };
        return null;
      },
      async kvSet(b, k, v) {
        if (!stores[b]) stores[b] = new Map();
        stores[b].set(k, v);
      },
      async applyRetrievalRecord(ctrl, kind, id, val) {
        return { next: { ...ctrl, edges: kind === "edge" && val ? (ctrl.edges || 0) + 1 : ctrl.edges } };
      }
    };

    const notFoundWithoutFlag = await restoreGraveyardEntries(
      { engine: mockEngine, graveyardPath, rebuildSnapshot: async () => {} },
      "ge_old_arch",
      { fromArchive: false }
    );
    assert.equal(notFoundWithoutFlag.status, "not_found_in_graveyard");

    const restored = await restoreGraveyardEntries(
      { engine: mockEngine, graveyardPath, rebuildSnapshot: async () => {} },
      "ge_old_arch",
      { fromArchive: true, skipSnapshot: true }
    );
    assert.equal(restored.status, "restored");
    assert.equal(restored.restoredEdgesCount, 1);
    assert.ok(stores["mem:graph:edges"].has("ge_old_arch"));
    assert.equal(stores["mem:graph:edge-key"].get("n1|n2|related_to"), "ge_old_arch");
    assert.equal(stores["mem:graph:node-degree"].get("n1"), 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.3 inspectAndHealLogs strips engine.log OTel noise and detects 404/413/payload_too_large", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-logs-test-"));
  const engineLog = path.join(tmpDir, "engine.log");
  const routerLog = path.join(tmpDir, "smart-router.log");
  const cursorPath = path.join(tmpDir, "cursor.json");

  try {
    fs.writeFileSync(
      engineLog,
      [
        "WARN iii::telemetry with_parent_headers invalid context",
        "ERROR OpenTelemetry layer not found in worker"
      ].join("\n") + "\n"
    );
    fs.writeFileSync(
      routerLog,
      [
        "[Router] Gemini 2.5 returned 404 (cooling down)",
        "[Router] Groq returned 413 (cooling down): payload_too_large",
        "finish_reason: length truncated"
      ].join("\n") + "\n"
    );

    const first = await inspectAndHealLogs("mock-secret", {
      resetCursor: true,
      logPaths: [engineLog, routerLog],
      cursorPath
    });
    assert.ok(first.detectedIssues.includes("router_dead_model_404"));
    assert.ok(first.detectedIssues.includes("router_groq_413"));
    assert.ok(first.detectedIssues.includes("ipc_payload_too_large"));
    assert.ok(first.detectedIssues.includes("truncated_openai_reply"));
    assert.ok(first.autoHealedActions.includes("verified_smart_router_v4.3_finish_reason_length_failover"));

    const engineFileReport = first.files.find((f) => f.file === "engine.log");
    assert.deepEqual(engineFileReport?.issuesFound, []);

    const second = await inspectAndHealLogs("mock-secret", {
      logPaths: [engineLog, routerLog],
      cursorPath
    });
    assert.equal(second.totalUnreadBytesRead, 0);
    assert.equal(second.skippedUnchangedFiles, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.4 isGraphScope and retrievalDataScope handle 64-shard schema 3 and schema 2 compatibility", () => {
  assert.equal(RETRIEVAL_DATA_SHARD_COUNT, 64);

  // Canonical scopes + all 64 shards
  assert.equal(isGraphScope("mem:graph:nodes"), true);
  assert.equal(isGraphScope("mem:graph:retrieval-data"), true);
  assert.equal(isGraphScope("mem:graph:retrieval-control"), true);
  for (let i = 0; i < 64; i++) {
    const hex = i.toString(16).padStart(2, "0");
    const shard = retrievalDataShardScope(i);
    assert.equal(shard, `mem:graph:retrieval-data:shard:${hex}`);
    assert.equal(isGraphScope(shard), true);
  }

  // Invalid shard suffixes and non-graph scopes
  for (const bad of [
    "mem:graph:retrieval-data:shard:zz",
    "mem:graph:retrieval-data:shard:0",
    "mem:graph:retrieval-data:shard:000",
    "mem:graph:retrieval-data:shard:AA",
    "mem:graph:retrieval-data:shard:00:extra",
    "mem:graph:retrieval-data:other",
    "mem:obs:123",
    "",
    null,
    42
  ]) {
    assert.equal(isGraphScope(bad), false, `expected false for ${String(bad)}`);
  }

  // Schema 2 & omitted/null schema route to legacy unsharded scope
  for (const ctrl of [null, undefined, {}, { schema: null }, { schema: undefined }, { schema: 2 }]) {
    assert.equal(retrievalDataScope(ctrl, "b:record:node:deadbeef"), "mem:graph:retrieval-data");
  }

  // Schema 3 deterministic modulo-64 routing by last 2 hex chars
  const s3 = { buildId: "b_s3", schema: 3 };
  assert.equal(retrievalDataScope(s3, "b_s3:record:node:abcdef00"), "mem:graph:retrieval-data:shard:00");
  assert.equal(retrievalDataScope(s3, "b_s3:record:node:abcdef3f"), "mem:graph:retrieval-data:shard:3f");
  assert.equal(retrievalDataScope(s3, "b_s3:record:node:abcdef40"), "mem:graph:retrieval-data:shard:00");
  assert.equal(retrievalDataScope(s3, "b_s3:root:deadbeefff"), "mem:graph:retrieval-data:shard:3f");
  assert.equal(retrievalDataScope(s3, "b_s3:entry:p1:1234a5"), "mem:graph:retrieval-data:shard:25");

  // Schema 4 & 5 compact routing via base64url last character modulo 64
  for (const s of [4, 5]) {
    assert.equal(retrievalDataScope({ schema: s }, "prefix:rn:AAAAAAAAAAAAAAAAAAAAAA"), "mem:graph:retrieval-data:shard:00");
    assert.equal(retrievalDataScope({ schema: s }, "prefix:o:BBBBBBBBBBBBBBBBBBBBBA"), "mem:graph:retrieval-data:shard:00");
    assert.equal(retrievalDataScope({ schema: s }, "prefix:e:post:CCCCCCCCCCCCCCCCCCCCC_"), "mem:graph:retrieval-data:shard:3f");
    assert.equal(retrievalDataScope({ schema: s }, `prefix:rn:${"A".repeat(21)}${SHORT_DIGEST_ALPHABET[25]}`), "mem:graph:retrieval-data:shard:19");
    assert.throws(() => retrievalDataScope({ schema: s }, "bad!"), new RegExp(`Invalid graph retrieval data key for schema ${s}`));
    assert.throws(() => retrievalDataScope({ schema: s }, ""), new RegExp(`Invalid graph retrieval data key for schema ${s}`));
  }

  // Invalid keys under schema 3 and unsupported schema numbers must throw
  assert.throws(() => retrievalDataScope(s3, "invalid-key-zz"), /Invalid graph retrieval data key for schema 3/);
  assert.throws(() => retrievalDataScope(s3, "x"), /Invalid graph retrieval data key for schema 3/);
  assert.throws(() => retrievalDataScope(s3, undefined), /Invalid graph retrieval data key for schema 3/);
  assert.throws(() => retrievalDataScope({ schema: 6 }, "abcdef00"), /Unsupported graph retrieval index schema: 6/);
  assert.throws(() => retrievalDataScope({ schema: 1 }, "abcdef00"), /Unsupported graph retrieval index schema: 1/);
});

test("v4.4 createApplyRetrievalRecord routes schema 3 reads/writes/deletes across shards and preserves schema", async () => {
  const shardStores = new Map();
  const ctrlStore = new Map();
  const ops = [];
  const controlSchema3 = {
    buildId: "b_s3_apply",
    schema: 3,
    revision: 0,
    nodes: 0,
    edges: 0,
    historyEdges: 0,
    incompleteRecords: 0,
    nodesByType: {},
    edgesByType: {}
  };

  const getBucketMap = (bucket) => {
    if (!shardStores.has(bucket)) shardStores.set(bucket, new Map());
    return shardStores.get(bucket);
  };

  const apply = createApplyRetrievalRecord({
    kvGet: async (bucket, key) => {
      ops.push(["get", bucket, key]);
      if (bucket === "mem:graph:retrieval-control") return ctrlStore.get(key) ?? null;
      assert.notEqual(bucket, "mem:graph:retrieval-data", "schema 3 must never read unsharded scope");
      assert.equal(bucket, retrievalDataScope(controlSchema3, key));
      return shardStores.get(bucket)?.get(key) ?? null;
    },
    kvSet: async (bucket, key, val) => {
      ops.push(["set", bucket, key]);
      if (bucket === "mem:graph:retrieval-control") {
        ctrlStore.set(key, structuredClone(val));
        return;
      }
      assert.notEqual(bucket, "mem:graph:retrieval-data", "schema 3 must never write unsharded scope");
      assert.equal(bucket, retrievalDataScope(controlSchema3, key));
      getBucketMap(bucket).set(key, structuredClone(val));
    },
    kvDelete: async (bucket, key) => {
      ops.push(["del", bucket, key]);
      if (bucket === "mem:graph:retrieval-control") {
        ctrlStore.delete(key);
        return;
      }
      assert.notEqual(bucket, "mem:graph:retrieval-data", "schema 3 must never delete unsharded scope");
      assert.equal(bucket, retrievalDataScope(controlSchema3, key));
      shardStores.get(bucket)?.delete(key);
    }
  });

  const nodeObj = {
    id: "gn_s3_1",
    type: "concept",
    name: "ShardTestAlpha",
    properties: {},
    sourceObservationIds: ["obs_s3_1"],
    createdAt: "2026-11-29T00:00:00Z"
  };

  const { next: ctrlAfterInsert } = await apply(controlSchema3, "node", "gn_s3_1", nodeObj);
  assert.equal(ctrlAfterInsert.schema, 3);
  assert.equal(ctrlAfterInsert.nodes, 1);

  const recKey = recordKey(controlSchema3.buildId, "node", "gn_s3_1");
  const invRootKey = rootKey(controlSchema3.buildId, token("nodes", ""));
  const nameRootKey = rootKey(controlSchema3.buildId, token("name", "ShardTestAlpha"));
  const recBucket = retrievalDataScope(controlSchema3, recKey);
  const invBucket = retrievalDataScope(controlSchema3, invRootKey);
  const nameBucket = retrievalDataScope(controlSchema3, nameRootKey);

  assert.ok(shardStores.size >= 2, `expected writes across multiple shards, got ${shardStores.size}`);
  assert.ok(shardStores.get(recBucket)?.has(recKey));
  assert.equal(shardStores.get(invBucket)?.get(invRootKey)?.count, 1);
  assert.equal(shardStores.get(nameBucket)?.get(nameRootKey)?.count, 1);

  const { next: ctrlAfterDelete } = await apply(ctrlAfterInsert, "node", "gn_s3_1", null);
  assert.equal(ctrlAfterDelete.schema, 3);
  assert.equal(ctrlAfterDelete.nodes, 0);
  assert.equal(shardStores.get(recBucket)?.has(recKey), false, "deleted record must not leave tombstone");
  assert.equal(shardStores.get(nameBucket)?.has(nameRootKey), false, "empty non-inventory root must be deleted");
  assert.deepEqual(shardStores.get(invBucket)?.get(invRootKey), { head: null, count: 0 });
  assert.ok(ops.some(([op, b, k]) => op === "del" && b === recBucket && k === recKey));
});

test("v4.4 reclaimDeadRetrievalAndOrphanKeys and resolveRetrievalDataBinPaths handle multi-shard schema 3 stores", async () => {
  const buildId = "b_reclaim_s3";
  const control = { buildId, schema: 3 };
  const scopeFor = (k) => retrievalDataScope(control, k);

  const invPosting = Array.from(INVENTORY_POSTINGS)[0];
  const invRootKey = rootKey(buildId, invPosting);
  const deadGraveRecKey = recordKey(buildId, "node", "gn_dead_grave_s3");
  const deadBinEdgeKey = recordKey(buildId, "edge", "ge_dead_bin_s3");
  const deadEmptyRootKey = `${buildId}:root:dead_posting_00`;
  const nowActiveRootKey = `${buildId}:root:revived_posting_01`;

  const shardStores = new Map();
  const putShard = (k, val) => {
    const b = scopeFor(k);
    if (!shardStores.has(b)) shardStores.set(b, new Map());
    shardStores.get(b).set(k, val);
  };
  putShard(deadGraveRecKey, { row: null, postings: [] });
  putShard(deadBinEdgeKey, { row: null, postings: [] });
  putShard(deadEmptyRootKey, { head: null, count: 0 });
  putShard(nowActiveRootKey, { head: "entry_s3_1", count: 1 });
  putShard(invRootKey, { head: null, count: 0 });

  const nodeDegrees = new Map([
    ["gn_live", 1],
    ["gn_orphan_deg", 2]
  ]);
  const nameIndex = new Map([
    ["concept|LiveNode", "gn_live"],
    ["concept|OrphanName", "gn_dead"]
  ]);
  const edgeKeys = new Map([
    ["gn_live|gn_live|uses", "ge_live"],
    ["gn_live|gn_dead|uses", "ge_dead"]
  ]);

  const generationId = "11111111-2222-3333-4444-555555555555";
  const engine = {
    generationId,
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") return [{ id: "gn_live", type: "concept", name: "LiveNode" }];
      if (bucket === "mem:graph:edges") {
        return [{ id: "ge_live", sourceNodeId: "gn_live", targetNodeId: "gn_live", type: "uses", isLatest: true }];
      }
      return [];
    },
    async kvListKeys(bucket) {
      if (bucket === "mem:graph:node-degree") return Array.from(nodeDegrees.keys());
      if (bucket === "mem:graph:name-index") return Array.from(nameIndex.keys());
      if (bucket === "mem:graph:edge-key") return Array.from(edgeKeys.keys());
      return [];
    },
    async kvGet(bucket, key) {
      if (bucket === "mem:graph:retrieval-control") return control;
      if (bucket.startsWith("mem:graph:retrieval-data:shard:")) {
        assert.equal(bucket, scopeFor(key));
        return shardStores.get(bucket)?.get(key) ?? null;
      }
      assert.notEqual(bucket, "mem:graph:retrieval-data", "schema 3 must never probe unsharded scope");
      return null;
    },
    async kvDelete(bucket, key) {
      if (bucket.startsWith("mem:graph:retrieval-data:shard:")) {
        assert.equal(bucket, scopeFor(key));
        shardStores.get(bucket)?.delete(key);
      }
      assert.notEqual(bucket, "mem:graph:retrieval-data", "schema 3 must never delete unsharded scope");
      if (bucket === "mem:graph:node-degree") nodeDegrees.delete(key);
      if (bucket === "mem:graph:name-index") nameIndex.delete(key);
      if (bucket === "mem:graph:edge-key") edgeKeys.delete(key);
    }
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-reclaim-s3-test-"));
  const stateStoreDir = path.join(tmpDir, "state_store.db");
  fs.mkdirSync(stateStoreDir, { recursive: true });
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  const prevDataDir = process.env.AGENTMEMORY_DATA_DIR;
  try {
    fs.writeFileSync(
      graveyardPath,
      JSON.stringify({
        kind: "node",
        node: { id: "gn_dead_grave_s3", type: "concept", name: "DeadGraveS3", sourceObservationIds: [] }
      }) + "\n"
    );

    const shardSnapshots = new Map();
    const addToSnapshot = (k, val) => {
      const hex = scopeFor(k).slice(-2);
      if (!shardSnapshots.has(hex)) shardSnapshots.set(hex, {});
      shardSnapshots.get(hex)[k] = val;
    };
    addToSnapshot(deadBinEdgeKey, { row: null, postings: [] });
    addToSnapshot(deadEmptyRootKey, { head: null, count: 0 });
    addToSnapshot(nowActiveRootKey, { head: null, count: 0 });
    addToSnapshot(invRootKey, { head: null, count: 0 });

    const genSuffix = `%3Ageneration%3A${encodeURIComponent(generationId)}`;
    for (const [hex, obj] of shardSnapshots.entries()) {
      const binFile = path.join(stateStoreDir, `mem%3Agraph%3Aretrieval-data%3Ashard%3A${hex}${genSuffix}.bin`);
      fs.writeFileSync(binFile, Buffer.concat([Buffer.from(JSON.stringify(obj)), Buffer.from([0, 1, 2, 3])]));
    }
    assert.ok(shardSnapshots.size >= 2);

    process.env.AGENTMEMORY_DATA_DIR = tmpDir;
    const discovered = resolveRetrievalDataBinPaths(control, { scanStateStoreFile: true, generationId });
    assert.equal(discovered.length, shardSnapshots.size);
    assert.deepEqual(
      resolveRetrievalDataBinPaths(control, {
        retrievalDataFilePaths: [discovered[0], path.join(tmpDir, "missing.bin")]
      }),
      [discovered[0]]
    );
    const legacyBin = path.join(stateStoreDir, "mem%3Agraph%3Aretrieval-data.bin");
    fs.writeFileSync(legacyBin, Buffer.from("{}"));
    assert.deepEqual(
      resolveRetrievalDataBinPaths({ buildId, schema: 2 }, { scanStateStoreFile: true }),
      [legacyBin]
    );
    assert.deepEqual(resolveRetrievalDataBinPaths(control, { scanStateStoreFile: false }), []);

    const dryReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: true,
      graveyardPath,
      scanStateStoreFile: true
    });
    assert.equal(dryReport.status, "dry_run");
    assert.equal(dryReport.indexSchema, 3);
    assert.equal(dryReport.storeFileScanned, true);
    assert.ok(dryReport.shardFilesScanned >= 2);
    assert.equal(dryReport.totalKeysDeleted, 0);
    assert.equal(dryReport.tombstoneNodesFound, 1);
    assert.equal(dryReport.tombstoneEdgesFound, 1);
    assert.equal(dryReport.emptyRootsFound, 1);

    const liveReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: false,
      graveyardPath,
      scanStateStoreFile: true
    });
    assert.equal(liveReport.status, "reclaimed");
    assert.equal(liveReport.indexSchema, 3);
    assert.equal(liveReport.storeFileScanned, true);
    assert.ok(liveReport.shardFilesScanned >= 2);
    assert.equal(liveReport.totalKeysDeleted, 6);
    assert.equal(shardStores.get(scopeFor(deadGraveRecKey))?.has(deadGraveRecKey), false);
    assert.equal(shardStores.get(scopeFor(deadBinEdgeKey))?.has(deadBinEdgeKey), false);
    assert.equal(shardStores.get(scopeFor(deadEmptyRootKey))?.has(deadEmptyRootKey), false);
    assert.equal(shardStores.get(scopeFor(nowActiveRootKey))?.has(nowActiveRootKey), true, "active root in live KV must be spared");
    assert.equal(shardStores.get(scopeFor(invRootKey))?.has(invRootKey), true, "inventory root must never be deleted");
    assert.equal(nodeDegrees.has("gn_orphan_deg"), false);
    assert.equal(nameIndex.has("concept|OrphanName"), false);
    assert.equal(edgeKeys.has("gn_live|gn_dead|uses"), false);
  } finally {
    if (prevDataDir === undefined) delete process.env.AGENTMEMORY_DATA_DIR;
    else process.env.AGENTMEMORY_DATA_DIR = prevDataDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.5 schema 5 compact keys, derived postings, and 64-shard routing", () => {
  const ctrl5 = { buildId: "build_alpha_0935", schema: 5 };
  const prefix = keyPrefix(ctrl5);
  assert.match(prefix, /^[A-Za-z0-9_-]{10}$/);

  const nodeRec = recordKey(ctrl5, "node", "gn_compact_1");
  const edgeRec = recordKey(ctrl5, "edge", "ge_compact_1");
  const histRec = recordKey(ctrl5, "history", "gh_compact_1");
  assert.match(nodeRec, new RegExp(`^${prefix}:rn:[A-Za-z0-9_-]{22}$`));
  assert.match(edgeRec, new RegExp(`^${prefix}:re:[A-Za-z0-9_-]{22}$`));
  assert.match(histRec, new RegExp(`^${prefix}:rh:[A-Za-z0-9_-]{22}$`));

  const nameTok5 = token("name", "CompactTest", 5);
  assert.match(nameTok5, /^[A-Za-z0-9_-]{22}$/);
  assert.match(rootKey(ctrl5, nameTok5), new RegExp(`^${prefix}:o:${nameTok5}$`));
  assert.match(entryKey(ctrl5, nameTok5, "AAAAAAAAAAAAAAAAAAAAAA"), new RegExp(`^${prefix}:e:${nameTok5}:AAAAAAAAAAAAAAAAAAAAAA$`));

  const inv5 = getInventoryPostings(5);
  assert.equal(inv5.size, 3);
  for (const p of inv5) {
    assert.match(p, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(INVENTORY_POSTINGS.has(p), false);
  }

  const proj = projectRecord("node", "gn_compact_1", {
    id: "gn_compact_1",
    type: "concept",
    name: "CompactTest",
    properties: {},
    sourceObservationIds: ["obs_1"],
    createdAt: "2026-12-07T00:00:00Z"
  }, 5);
  const rec5 = storedRecord(5, proj);
  assert.equal("postings" in rec5, false, "schema 5 records must omit stored .postings");
  assert.equal(rec5.incomplete, false);
  assert.deepEqual(storedPostings(5, "node", rec5), proj.postings);
});

test("v4.5 createApplyRetrievalRecord schema 5 uses inline postings, overflows >32 to linked list, and omits record.postings", async () => {
  const shardStores = new Map();
  const ctrlStore = new Map();
  const controlSchema5 = {
    buildId: "b_s5_inline",
    schema: 5,
    revision: 0,
    nodes: 0,
    edges: 0,
    historyEdges: 0,
    incompleteRecords: 0,
    nodesByType: {},
    edgesByType: {}
  };

  const apply = createApplyRetrievalRecord({
    kvGet: async (bucket, key) => {
      if (bucket === "mem:graph:retrieval-control") return ctrlStore.get(key) ?? null;
      assert.equal(bucket, retrievalDataScope(controlSchema5, key));
      return shardStores.get(bucket)?.get(key) ?? null;
    },
    kvSet: async (bucket, key, val) => {
      if (bucket === "mem:graph:retrieval-control") {
        ctrlStore.set(key, structuredClone(val));
        return;
      }
      assert.equal(bucket, retrievalDataScope(controlSchema5, key));
      if (!shardStores.has(bucket)) shardStores.set(bucket, new Map());
      shardStores.get(bucket).set(key, structuredClone(val));
    },
    kvDelete: async (bucket, key) => {
      if (bucket === "mem:graph:retrieval-control") {
        ctrlStore.delete(key);
        return;
      }
      assert.equal(bucket, retrievalDataScope(controlSchema5, key));
      shardStores.get(bucket)?.delete(key);
    }
  });

  const sharedPosting = token("name", "SharedHub", 5);
  const sharedRootKey = rootKey(controlSchema5, sharedPosting);
  const sharedRootBucket = retrievalDataScope(controlSchema5, sharedRootKey);
  const prefix = keyPrefix(controlSchema5);

  let ctrl = controlSchema5;
  for (let i = 0; i < INLINE_POSTING_IDS; i++) {
    const id = `gn_s5_${String(i).padStart(2, "0")}`;
    const res = await apply(ctrl, "node", id, {
      id,
      type: "concept",
      name: "SharedHub",
      properties: {},
      sourceObservationIds: [`obs_${i}`],
      createdAt: "2026-12-07T00:00:00Z"
    });
    ctrl = res.next;
    assert.equal(ctrl.schema, 5);
  }
  assert.equal(ctrl.nodes, 32);

  // First 32 IDs stay inline on root.ids with zero entry keys written for sharedPosting
  const inlineRoot = shardStores.get(sharedRootBucket)?.get(sharedRootKey);
  assert.equal(inlineRoot.head, null);
  assert.equal(inlineRoot.count, 32);
  assert.equal(inlineRoot.ids.length, 32);
  for (const map of shardStores.values()) {
    for (const k of map.keys()) {
      assert.equal(k.startsWith(`${prefix}:e:${sharedPosting}:`), false);
    }
  }

  // Every stored record must omit .postings under schema 5
  const sampleRecKey = recordKey(controlSchema5, "node", "gn_s5_05");
  const sampleRec = shardStores.get(retrievalDataScope(controlSchema5, sampleRecKey))?.get(sampleRecKey);
  assert.equal("postings" in sampleRec, false);
  assert.equal(sampleRec.row.name, "SharedHub");

  // 33rd node overflows to linked list entry while keeping 32 inline IDs
  const overflowRes = await apply(ctrl, "node", "gn_s5_32", {
    id: "gn_s5_32",
    type: "concept",
    name: "SharedHub",
    properties: {},
    sourceObservationIds: ["obs_32"],
    createdAt: "2026-12-07T00:00:00Z"
  });
  ctrl = overflowRes.next;
  assert.equal(ctrl.nodes, 33);
  const overflowRoot = shardStores.get(sharedRootBucket)?.get(sharedRootKey);
  assert.ok(overflowRoot.head !== null);
  assert.equal(overflowRoot.count, 33);
  assert.equal(overflowRoot.ids.length, 32);
  const overflowEntryKey = entryKey(controlSchema5, sharedPosting, overflowRoot.head);
  const overflowEntry = shardStores.get(retrievalDataScope(controlSchema5, overflowEntryKey))?.get(overflowEntryKey);
  assert.equal(overflowEntry.id, "gn_s5_32");

  // Deleting an inline ID shrinks root.ids while preserving linked head; deleting overflow clears head
  ctrl = (await apply(ctrl, "node", "gn_s5_05", null)).next;
  const afterInlineDel = shardStores.get(sharedRootBucket)?.get(sharedRootKey);
  assert.equal(afterInlineDel.count, 32);
  assert.equal(afterInlineDel.ids.length, 31);
  assert.ok(afterInlineDel.head !== null);

  ctrl = (await apply(ctrl, "node", "gn_s5_32", null)).next;
  const afterOverflowDel = shardStores.get(sharedRootBucket)?.get(sharedRootKey);
  assert.equal(afterOverflowDel.head, null);
  assert.equal(afterOverflowDel.count, 31);
  assert.equal(afterOverflowDel.ids.length, 31);
  assert.equal(shardStores.get(retrievalDataScope(controlSchema5, overflowEntryKey))?.has(overflowEntryKey), false);

  // Deleting a unique node deletes its record and empty non-inventory root completely
  ctrl = (await apply(ctrl, "node", "gn_s5_leaf", {
    id: "gn_s5_leaf",
    type: "concept",
    name: "UniqueLeaf",
    properties: {},
    sourceObservationIds: ["obs_leaf"],
    createdAt: "2026-12-07T00:00:00Z"
  })).next;
  const leafRootKey = rootKey(controlSchema5, token("name", "UniqueLeaf", 5));
  const leafRootBucket = retrievalDataScope(controlSchema5, leafRootKey);
  assert.equal(shardStores.get(leafRootBucket)?.get(leafRootKey)?.count, 1);
  ctrl = (await apply(ctrl, "node", "gn_s5_leaf", null)).next;
  assert.equal(shardStores.get(leafRootBucket)?.has(leafRootKey), false);
});

test("v4.5 reclaimDeadRetrievalAndOrphanKeys and resolveRetrievalDataBinPaths handle compacted schema 5 shards", async () => {
  const buildId = "b_reclaim_s5";
  const control = { buildId, schema: 5 };
  const scopeFor = (k) => retrievalDataScope(control, k);
  const prefix = keyPrefix(control);

  const invPosting = Array.from(getInventoryPostings(5))[0];
  const invRootKey = rootKey(control, invPosting);
  const deadGraveRecKey = recordKey(control, "node", "gn_dead_grave_s5");
  const deadBinEdgeKey = recordKey(control, "edge", "ge_dead_bin_s5");
  const deadEmptyRootKey = rootKey(control, token("name", "DeadS5Empty", 5));
  const nowActiveRootKey = rootKey(control, token("name", "LiveS5Inline", 5));

  const shardStores = new Map();
  const putShard = (k, val) => {
    const b = scopeFor(k);
    if (!shardStores.has(b)) shardStores.set(b, new Map());
    shardStores.get(b).set(k, val);
  };
  // Schema 5 tombstones omit .postings
  putShard(deadGraveRecKey, { row: null, incomplete: false });
  putShard(deadBinEdgeKey, { row: null, incomplete: true });
  putShard(deadEmptyRootKey, { head: null, count: 0 });
  putShard(nowActiveRootKey, { head: null, count: 1, ids: ["gn_live"] });
  putShard(invRootKey, { head: null, count: 0 });

  const nodeDegrees = new Map([["gn_live", 1], ["gn_orphan_s5", 2]]);
  const nameIndex = new Map([["concept|LiveNode", "gn_live"], ["concept|OrphanS5", "gn_dead"]]);
  const edgeKeys = new Map([["gn_live|gn_live|uses", "ge_live"], ["gn_live|gn_dead|uses", "ge_dead"]]);

  const generationId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const engine = {
    generationId,
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") return [{ id: "gn_live", type: "concept", name: "LiveNode" }];
      if (bucket === "mem:graph:edges") {
        return [{ id: "ge_live", sourceNodeId: "gn_live", targetNodeId: "gn_live", type: "uses", isLatest: true }];
      }
      return [];
    },
    async kvListKeys(bucket) {
      if (bucket === "mem:graph:node-degree") return Array.from(nodeDegrees.keys());
      if (bucket === "mem:graph:name-index") return Array.from(nameIndex.keys());
      if (bucket === "mem:graph:edge-key") return Array.from(edgeKeys.keys());
      return [];
    },
    async kvGet(bucket, key) {
      if (bucket === "mem:graph:retrieval-control") return control;
      if (bucket.startsWith("mem:graph:retrieval-data:shard:")) {
        assert.equal(bucket, scopeFor(key));
        return shardStores.get(bucket)?.get(key) ?? null;
      }
      return null;
    },
    async kvDelete(bucket, key) {
      if (bucket.startsWith("mem:graph:retrieval-data:shard:")) {
        assert.equal(bucket, scopeFor(key));
        shardStores.get(bucket)?.delete(key);
      }
      if (bucket === "mem:graph:node-degree") nodeDegrees.delete(key);
      if (bucket === "mem:graph:name-index") nameIndex.delete(key);
      if (bucket === "mem:graph:edge-key") edgeKeys.delete(key);
    }
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-reclaim-s5-test-"));
  const stateStoreDir = path.join(tmpDir, "state_store.db");
  fs.mkdirSync(stateStoreDir, { recursive: true });
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  const prevDataDir = process.env.AGENTMEMORY_DATA_DIR;
  try {
    fs.writeFileSync(
      graveyardPath,
      JSON.stringify({
        kind: "node",
        node: { id: "gn_dead_grave_s5", type: "concept", name: "DeadGraveS5", sourceObservationIds: [] }
      }) + "\n"
    );

    const shardSnapshots = new Map();
    const addToSnapshot = (k, val) => {
      assert.ok(k.startsWith(`${prefix}:`));
      const hex = scopeFor(k).slice(-2);
      if (!shardSnapshots.has(hex)) shardSnapshots.set(hex, {});
      shardSnapshots.get(hex)[k] = val;
    };
    addToSnapshot(deadBinEdgeKey, { row: null, incomplete: true });
    addToSnapshot(deadEmptyRootKey, { head: null, count: 0 });
    addToSnapshot(nowActiveRootKey, { head: null, count: 0 });
    addToSnapshot(invRootKey, { head: null, count: 0 });

    const genSuffix = `%3Ageneration%3A${encodeURIComponent(generationId)}`;
    for (const [hex, obj] of shardSnapshots.entries()) {
      const binFile = path.join(stateStoreDir, `mem%3Agraph%3Aretrieval-data%3Ashard%3A${hex}${genSuffix}.bin`);
      fs.writeFileSync(binFile, Buffer.concat([Buffer.from(JSON.stringify(obj)), Buffer.from([0, 1, 2, 3])]));
    }

    process.env.AGENTMEMORY_DATA_DIR = tmpDir;
    const discovered = resolveRetrievalDataBinPaths(control, { scanStateStoreFile: true, generationId });
    assert.equal(discovered.length, shardSnapshots.size);

    const dryReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: true,
      graveyardPath,
      scanStateStoreFile: true
    });
    assert.equal(dryReport.indexSchema, 5);
    assert.equal(dryReport.tombstoneNodesFound, 1);
    assert.equal(dryReport.tombstoneEdgesFound, 1);
    assert.equal(dryReport.emptyRootsFound, 1);
    assert.equal(dryReport.totalKeysDeleted, 0);

    const liveReport = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: false,
      graveyardPath,
      scanStateStoreFile: true
    });
    assert.equal(liveReport.status, "reclaimed");
    assert.equal(liveReport.indexSchema, 5);
    assert.equal(liveReport.totalKeysDeleted, 6);
    assert.equal(shardStores.get(scopeFor(deadGraveRecKey))?.has(deadGraveRecKey), false);
    assert.equal(shardStores.get(scopeFor(deadBinEdgeKey))?.has(deadBinEdgeKey), false);
    assert.equal(shardStores.get(scopeFor(deadEmptyRootKey))?.has(deadEmptyRootKey), false);
    assert.equal(shardStores.get(scopeFor(nowActiveRootKey))?.has(nowActiveRootKey), true);
    assert.equal(shardStores.get(scopeFor(invRootKey))?.has(invRootKey), true);
    assert.equal(nodeDegrees.has("gn_orphan_s5"), false);
    assert.equal(nameIndex.has("concept|OrphanS5"), false);
    assert.equal(edgeKeys.has("gn_live|gn_dead|uses"), false);
  } finally {
    if (prevDataDir === undefined) delete process.env.AGENTMEMORY_DATA_DIR;
    else process.env.AGENTMEMORY_DATA_DIR = prevDataDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.5.3 runMaintainCycle supports zero-mutation dry-run, closed-loop maintenance, selective beautify, and finally lock release", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-maintain-test-"));
  const lockPath = path.join(tmpDir, ".graph-linker-maintenance.lock");
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  const mockEngine = { async kvList() { return []; }, async kvGet() { return null; } };

  try {
    let liveMutatedCalls = 0;
    const dryDeps = {
      engine: mockEngine,
      secret: "mock-secret",
      baseUrl: "http://mock.local",
      graveyardPath,
      maintenanceLockPath: lockPath,
      applyPatchesFn: () => { liveMutatedCalls += 1; },
      dedupFn: async () => { liveMutatedCalls += 1; return {}; },
      removeSelfLoopsFn: async (_d, opts) => {
        if (!opts?.dryRun) liveMutatedCalls += 1;
        return { status: opts?.dryRun ? "dry_run" : "clean", selfLoopsFound: 2, removedCount: 0 };
      },
      mergePlanFn: async () => { liveMutatedCalls += 1; return {}; },
      beautifyFn: async () => { liveMutatedCalls += 1; return {}; },
      compactEdgesFn: async () => { liveMutatedCalls += 1; return {}; },
      verifyFn: async () => ({
        status: "verified",
        invariants: { globalDeg0Count: 1 },
        checks: { strictBudgetOk: true }
      }),
      budgetSimFn: async () => ({
        estimatedReads: 3900,
        maxReads: 4096,
        wouldTruncate: false,
        headroomReads: 196,
        candidateCount: 2
      }),
      reclaimFn: async (_e, opts) => ({
        status: opts.dryRun ? "dry_run" : "reclaimed",
        totalKeysDeleted: 0,
        tombstoneNodesFound: 1
      }),
      autoSafeScanFn: async () => ({
        autoSafePlan: [{ keep: "n1", merge: "n2" }]
      }),
      compactGraveyardFn: () => ({ status: "dry_run", archivedCount: 3 })
    };

    const dryReport = await runMaintainCycle(dryDeps, {
      dryRun: true,
      compactGraveyard: true,
      graveyardDays: 1
    });
    assert.equal(dryReport.status, "dry_run");
    assert.equal(dryReport.version, "4.7.1");
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.forceViewLinks, false);
    assert.equal(dryReport.selfLoopsFound, 2);
    assert.equal(dryReport.globalDeg0Before, 1);
    assert.equal(dryReport.autoSafeCandidateCount, 1);
    assert.equal(dryReport.reclaimPreview.status, "dry_run");
    assert.equal(dryReport.graveyardPreview.status, "dry_run");
    assert.equal(liveMutatedCalls, 0);
    assert.equal(fs.existsSync(lockPath), false);

    let beautifyCalls = 0;
    let lastBeautifyOpts = null;
    let verifySawLock = null;
    const callOrder = [];
    const liveDeps = {
      engine: mockEngine,
      secret: "mock-secret",
      baseUrl: "http://mock.local",
      graveyardPath,
      maintenanceLockPath: lockPath,
      rebuildFn: async () => {},
      applyPatchesFn: () => { callOrder.push("patches"); },
      dedupFn: async () => {
        callOrder.push("dedup");
        assert.equal(fs.existsSync(lockPath), true, "lock must be held during dedup");
        return { mergedCount: 1 };
      },
      removeSelfLoopsFn: async (_d, opts) => {
        callOrder.push("selfLoops");
        assert.equal(opts.dryRun, false);
        assert.equal(opts.skipSnapshot, true);
        return { status: "clean", selfLoopsFound: 0, removedCount: 0 };
      },
      autoSafeScanFn: async () => ({
        autoSafePlan: [{ keep: "k1", merge: "m1" }]
      }),
      mergePlanFn: async () => {
        callOrder.push("autoSafeMerges");
        return { mergedCount: 1 };
      },
      queryGraphFn: async () => ({ unlinked: [{ id: "u_leaf" }] }),
      beautifyFn: async (_secret, opts) => {
        beautifyCalls += 1;
        lastBeautifyOpts = opts;
        callOrder.push(`beautify_${beautifyCalls}`);
        assert.equal(opts.quiet, true);
        assert.equal(opts.skipLock, true);
        assert.equal(fs.existsSync(lockPath), true, "lock must remain held during beautify");
        return { createdEdges: 1 };
      },
      budgetSimFn: async () => ({
        estimatedReads: 4200,
        maxReads: 4096,
        wouldTruncate: true,
        headroomReads: -104,
        candidateCount: 4
      }),
      compactEdgesFn: async () => {
        callOrder.push("compactEdges");
        return {
          status: "compacted",
          compactedCount: 3,
          estimatedReadsBefore: 4200,
          estimatedReadsAfter: 3800,
          compactedEdges: [{ id: "ge_1" }],
          hotHubsAfter: [{ id: "h1" }]
        };
      },
      reclaimFn: async (_e, opts) => {
        callOrder.push("reclaim");
        assert.equal(opts.dryRun, false);
        return { status: "reclaimed", totalKeysDeleted: 5 };
      },
      compactGraveyardFn: (opts) => {
        callOrder.push("graveyardCompact");
        assert.equal(opts.days, 1);
        assert.equal(opts.dryRun, false);
        return { status: "compacted", archivedCount: 2 };
      },
      verifyFn: async () => {
        verifySawLock = fs.existsSync(lockPath);
        callOrder.push("verify");
        return { status: "verified" };
      }
    };

    // Default run with 0 globalDeg0 nodes must skip beautify completely
    const liveReport = await runMaintainCycle(liveDeps, {
      dryRun: false,
      compactGraveyard: true,
      graveyardDays: 1,
      targetMaxReads: 3750
    });
    assert.equal(liveReport.status, "maintained");
    assert.equal(liveReport.version, "4.7.1");
    assert.equal(liveReport.forceViewLinks, false);
    assert.equal(liveReport.lockReleased, true);
    assert.equal(liveReport.steps.selfLoops.status, "clean");
    assert.equal(liveReport.steps.beautifyPass1, null);
    assert.equal(liveReport.steps.beautifySweep, null);
    assert.equal(liveReport.steps.compaction.compactedCount, 3);
    assert.equal(liveReport.steps.compaction.estimatedReadsBefore, 4200);
    assert.equal(liveReport.steps.compaction.estimatedReadsAfter, 3800);
    assert.equal("compactedEdges" in liveReport.steps.compaction, false);
    assert.equal("hotHubsAfter" in liveReport.steps.compaction, false);
    assert.equal(verifySawLock, false, "maintenance lock must be released before final verification");
    assert.equal(beautifyCalls, 0);
    assert.deepEqual(callOrder, [
      "patches",
      "dedup",
      "selfLoops",
      "autoSafeMerges",
      "compactEdges",
      "reclaim",
      "graveyardCompact",
      "verify"
    ]);
    assert.equal(fs.existsSync(lockPath), false);

    // Run WITH a genuinely isolated globalDeg===0 node calls beautifyPass1 once with forceViewLinks: false
    beautifyCalls = 0;
    const isolatedEngine = {
      async kvList(bucket) {
        if (bucket === "mem:graph:nodes") {
          return [{ id: "iso_1", type: "concept", name: "IsolatedNode" }];
        }
        return [];
      },
      async kvGet() { return null; }
    };
    const isoReport = await runMaintainCycle(
      { ...liveDeps, engine: isolatedEngine },
      { dryRun: false, compactGraveyard: false, autoSafe: false, targetMaxReads: 3750 }
    );
    assert.equal(beautifyCalls, 1);
    assert.equal(lastBeautifyOpts.forceViewLinks, false);
    assert.equal(lastBeautifyOpts.engine, isolatedEngine);
    assert.ok(isoReport.steps.beautifyPass1);
    assert.equal(isoReport.steps.beautifySweep, null);

    // Explicit forceViewLinks: true + full: true runs beautify_1, post-compact beautify_2, and keeps verbose arrays
    beautifyCalls = 0;
    callOrder.length = 0;
    const fullReport = await runMaintainCycle(liveDeps, {
      dryRun: false,
      compactGraveyard: true,
      graveyardDays: 1,
      targetMaxReads: 3750,
      forceViewLinks: true,
      full: true
    });
    assert.equal(beautifyCalls, 2, "forceViewLinks runs both beautifyPass1 and post-compact beautifySweep");
    assert.deepEqual(fullReport.steps.compaction.compactedEdges, [{ id: "ge_1" }]);
    assert.deepEqual(fullReport.steps.compaction.hotHubsAfter, [{ id: "h1" }]);
    assert.deepEqual(callOrder, [
      "patches",
      "dedup",
      "selfLoops",
      "autoSafeMerges",
      "beautify_1",
      "compactEdges",
      "beautify_2",
      "reclaim",
      "graveyardCompact",
      "verify"
    ]);
    assert.equal(fs.existsSync(lockPath), false);

    await assert.rejects(
      runMaintainCycle(
        {
          ...liveDeps,
          dedupFn: async () => {
            assert.equal(fs.existsSync(lockPath), true);
            throw new Error("simulated dedup failure");
          }
        },
        { dryRun: false }
      ),
      /simulated dedup failure/
    );
    assert.equal(fs.existsSync(lockPath), false, "finally must remove lock even on error");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.5.3 removeSelfLoopEdges detects, archives to graveyard, and cleans self-loops across KV layers", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-selfloop-test-"));
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  const buckets = new Map([
    ["mem:graph:nodes", new Map([
      ["n1", { id: "n1", type: "file", name: "conversation logs" }],
      ["n2", { id: "n2", type: "concept", name: "log analysis" }]
    ])],
    ["mem:graph:edges", new Map([
      ["e_self", { id: "e_self", sourceNodeId: "n1", targetNodeId: "n1", type: "reads", weight: 0.9 }],
      ["e_real", { id: "e_real", sourceNodeId: "n1", targetNodeId: "n2", type: "uses", weight: 0.8 }]
    ])],
    ["mem:graph:edge-key", new Map([
      ["n1|n1|reads", "e_self"],
      ["n1|n2|uses", "e_real"]
    ])],
    ["mem:graph:edge-history", new Map([["e_self", { v: 1 }]])],
    ["mem:graph:node-degree", new Map([["n1", 3], ["n2", 1]])],
    ["mem:graph:retrieval-control", new Map([["current", { buildId: "b1", edges: 2 }]])]
  ]);
  const unlinkedIds = [];
  let rebuildCount = 0;
  const mockEngine = {
    async kvList(bucket) {
      return Array.from(buckets.get(bucket)?.values() || []);
    },
    async kvGet(bucket, key) {
      return buckets.get(bucket)?.get(key) ?? null;
    },
    async kvSet(bucket, key, val) {
      if (!buckets.has(bucket)) buckets.set(bucket, new Map());
      buckets.get(bucket).set(key, structuredClone(val));
    },
    async kvDelete(bucket, key) {
      buckets.get(bucket)?.delete(key);
    },
    async applyRetrievalRecord(ctrl, kind, id, record) {
      assert.equal(kind, "edge");
      assert.equal(record, null);
      unlinkedIds.push(id);
      return { next: { ...ctrl, edges: Math.max(0, (ctrl.edges || 1) - 1) } };
    }
  };

  try {
    const dryRes = await removeSelfLoopEdges(
      { engine: mockEngine, secret: "s", graveyardPath, rebuildSnapshot: async () => { rebuildCount += 1; } },
      { dryRun: true, graveyardPath }
    );
    assert.equal(dryRes.status, "dry_run");
    assert.equal(dryRes.selfLoopsFound, 1);
    assert.equal(dryRes.removedCount, 0);
    assert.equal(buckets.get("mem:graph:edges").has("e_self"), true);
    assert.equal(rebuildCount, 0);

    const liveRes = await removeSelfLoopEdges(
      { engine: mockEngine, secret: "s", graveyardPath, rebuildSnapshot: async () => { rebuildCount += 1; } },
      { dryRun: false, graveyardPath }
    );
    assert.equal(liveRes.status, "self_loops_removed");
    assert.equal(liveRes.removedCount, 1);
    assert.equal(liveRes.affectedNodesCount, 1);
    assert.equal(rebuildCount, 1);
    assert.deepEqual(unlinkedIds, ["e_self"]);
    assert.equal(buckets.get("mem:graph:edges").has("e_self"), false);
    assert.equal(buckets.get("mem:graph:edges").has("e_real"), true);
    assert.equal(buckets.get("mem:graph:edge-key").has("n1|n1|reads"), false);
    assert.equal(buckets.get("mem:graph:edge-key").get("n1|n2|uses"), "e_real");
    assert.equal(buckets.get("mem:graph:edge-history").has("e_self"), false);
    assert.equal(buckets.get("mem:graph:node-degree").get("n1"), 1);
    assert.equal(fs.existsSync(graveyardPath), true);
    const archived = JSON.parse(fs.readFileSync(graveyardPath, "utf8").trim());
    assert.equal(archived.kind, "edge");
    assert.equal(archived.reason, "self_loop_removed");
    assert.equal(archived.edge.id, "e_self");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.5.3 pickAnchorForIsolatedNode and runBeautify skip viewOnlyUnlinked by default and avoid w=0.9 uses", async () => {
  const connected = [
    { id: "c1", type: "concept", name: "Smart Router cooldown", _domainId: "ai_models", sourceObservationIds: ["obs_shared"] },
    { id: "c2", type: "concept", name: "Gradle build cache", _domainId: "flutter_ui", sourceObservationIds: ["obs_other"] }
  ];
  const obsToNodes = new Map([["obs_shared", new Set([connected[0]])]]);
  const projDeg = new Map([["c1", 2], ["c2", 1]]);

  const p1 = pickAnchorForIsolatedNode(
    { id: "iso_obs", type: "concept", name: "quota tracking", sourceObservationIds: ["obs_shared"] },
    connected,
    obsToNodes,
    projDeg,
    { id: "dev_tooling", anchor: { name: "/Users/crydamoure/.claude/skills", type: "file" } }
  );
  assert.equal(p1.matchReason, "shared_observation");
  assert.equal(p1.anchor.id, "c1");
  assert.equal(p1.type, "related_to");
  assert.equal(p1.weight, 0.4);

  const p2 = pickAnchorForIsolatedNode(
    { id: "iso_tok", type: "concept", name: "Gradle optimization", sourceObservationIds: ["obs_none"] },
    connected,
    obsToNodes,
    projDeg,
    { id: "flutter_ui", anchor: { name: "flutter-expert", type: "concept" } }
  );
  assert.equal(p2.matchReason, "same_domain_token_overlap");
  assert.equal(p2.anchor.id, "c2");
  assert.equal(p2.type, "related_to");
  assert.equal(p2.weight, 0.35);

  const p3 = pickAnchorForIsolatedNode(
    { id: "iso_fb", type: "concept", name: "completely unrelated xyz", sourceObservationIds: [] },
    connected,
    obsToNodes,
    projDeg,
    { id: "ai_models", anchor: { name: "Smart AI Router", type: "pattern" }, subAnchor: { name: "OpenAI chat completions API", type: "concept" } }
  );
  assert.equal(p3.matchReason, "domain_anchor_fallback");
  assert.equal(p3.anchor.name, "Smart AI Router");
  assert.equal(p3.type, "related_to");
  assert.equal(p3.weight, 0.35);

  // Case A: viewOnlyUnlinked exists in view (degree 0 in view, degree >= 1 globally), zero truly isolated nodes
  const viewOnlyEngine = {
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") {
        return [
          { id: "v1", type: "concept", name: "ViewOnlyNode", sourceObservationIds: ["obs_1"] },
          { id: "out1", type: "concept", name: "OutOfViewPartner", sourceObservationIds: ["obs_1"] }
        ];
      }
      if (bucket === "mem:graph:edges") {
        return [{ id: "e_ext", sourceNodeId: "v1", targetNodeId: "out1", type: "depends_on", weight: 0.9 }];
      }
      return [];
    }
  };
  let injectedRels = [];
  let rebuildCalls = 0;
  const noOpReport = await runBeautify("mock-secret", {
    quiet: true,
    skipLock: true,
    engine: viewOnlyEngine,
    applyPatchesFn: () => {},
    queryGraphFn: async () => ({
      nodes: [{ id: "v1", type: "concept", name: "ViewOnlyNode", degree: 0 }],
      edges: [],
      unlinked: [{ id: "v1", type: "concept", name: "ViewOnlyNode", degree: 0 }],
      degrees: { v1: 0 }
    }),
    applyDirectXmlLinksFn: async (_s, _e, rels) => {
      injectedRels.push(...rels);
      return { edgesAdded: rels.length };
    },
    rebuildSnapshotFn: async () => { rebuildCalls += 1; }
  });
  assert.equal(noOpReport.version, "4.7.1");
  assert.equal(noOpReport.forceViewLinks, false);
  assert.equal(noOpReport.trulyIsolatedViewCount, 0);
  assert.equal(noOpReport.viewOnlyUnlinkedCount, 1);
  assert.equal(noOpReport.globalIsolatedBefore, 0);
  assert.equal(noOpReport.globalIsolatedLinked, 0);
  assert.equal(injectedRels.length, 0);
  assert.equal(rebuildCalls, 0);

  // Case B: engine also has one truly isolated node; ONLY the truly isolated node gets linked (related_to, w<=0.4)
  const mixedEngine = {
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") {
        return [
          { id: "v1", type: "concept", name: "ViewOnlyNode", sourceObservationIds: ["obs_1"] },
          { id: "out1", type: "concept", name: "OutOfViewPartner", sourceObservationIds: ["obs_1"] },
          { id: "iso1", type: "concept", name: "LonelyConcept", sourceObservationIds: ["obs_1"] }
        ];
      }
      if (bucket === "mem:graph:edges") {
        return [{ id: "e_ext", sourceNodeId: "v1", targetNodeId: "out1", type: "depends_on", weight: 0.9 }];
      }
      return [];
    }
  };
  injectedRels = [];
  rebuildCalls = 0;
  const isoReport = await runBeautify("mock-secret", {
    quiet: true,
    skipLock: true,
    engine: mixedEngine,
    applyPatchesFn: () => {},
    queryGraphFn: async () => ({
      nodes: [
        { id: "v1", type: "concept", name: "ViewOnlyNode", degree: 0 },
        { id: "iso1", type: "concept", name: "LonelyConcept", degree: 0 }
      ],
      edges: [],
      unlinked: [
        { id: "v1", type: "concept", name: "ViewOnlyNode", degree: 0 },
        { id: "iso1", type: "concept", name: "LonelyConcept", degree: 0 }
      ],
      degrees: { v1: 0, iso1: 0 }
    }),
    applyDirectXmlLinksFn: async (_s, _e, rels) => {
      injectedRels.push(...rels);
      return { edgesAdded: rels.length };
    },
    rebuildSnapshotFn: async () => { rebuildCalls += 1; }
  });
  assert.equal(isoReport.globalIsolatedBefore, 1);
  assert.equal(isoReport.globalIsolatedLinked, 1);
  assert.equal(isoReport.matchBreakdown.shared_observation, 1);
  assert.equal(injectedRels.length, 1);
  assert.equal(injectedRels[0].source, "LonelyConcept");
  assert.equal(injectedRels[0].type, "related_to");
  assert.ok(injectedRels[0].weight <= 0.4);
  assert.equal(rebuildCalls, 1);
});

test("v4.5.4 applyDistContentPatches patches 0.9.39 const budget maxReads, kv reader, and preserves await nameSession", () => {
  const raw0939 = [
    "async function backfillPromotedEdges(kv, ids, promoted, edges) {",
    "\tconst reader = await createGraphIndexReader(kv, {",
    "\t\tmaxReads: 2048,",
    "\t\tmaxBytes: 4 * 1024 * 1024",
    "\t});",
    "}",
    "async function queryGraphIndex(state, data) {",
    "\ttry {",
    "\t\tconst budget = {",
    "\t\t\tmaxReads: 2048,",
    "\t\t\tmaxBytes: 4 * 1024 * 1024",
    "\t\t};",
    "\t\tlet reader = await createGraphIndexReader(state, budget);",
    "\t} catch {}",
    "}",
    "\t\ttry {",
    "\t\t\tconst compressed = (await kv.list(KV.observations(data.sessionId))).filter((o) => o.title);",
    '\t\t\tif (compressed.length > 0) fireVoid("mem::graph-extract", { observations: compressed });',
    "\t\t\tawait nameSession(kv, data.sessionId);",
    "\t\t} catch (err) {"
  ].join("\n");

  const pass1 = applyDistContentPatches(raw0939);
  assert.equal(pass1.changed, true);
  assert.equal(pass1.filePatches.maxReads4096, "re_patched_after_upgrade");
  assert.equal(pass1.filePatches.sessionStoppedWatermark, "patched_session_stopped_watermark");
  assert.equal(pass1.content.includes("maxReads: 2048"), false);
  assert.equal((pass1.content.match(/maxReads: 4096/g) || []).length, 2);
  assert.equal((pass1.content.match(/8 \* 1024 \* 1024/g) || []).length, 2);
  assert.ok(pass1.content.includes("await nameSession(kv, data.sessionId);"));
  assert.ok(pass1.content.includes("if (!existsSync(lockFile) && !existsSync(homeLockFile)) {"));

  const pass2 = applyDistContentPatches(pass1.content);
  assert.equal(pass2.changed, false);
  assert.equal(pass2.filePatches.maxReads4096, "already_patched");
  assert.equal(pass2.filePatches.sessionStoppedWatermark, "already_patched");
});

test("v4.5.4 runVerifyJson separates fromSnapshot top-500 overview from inventory_page read budget", async () => {
  // Build a super-hub whose degree alone exceeds 4096 reads if wrongly simulated, plus a clean inventory leaf
  const nodes = [{ id: "hub", type: "project", name: "SuperHub", sourceObservationIds: ["o1"] }];
  const edges = [];
  for (let i = 0; i < 2200; i++) {
    const id = `n_${i}`;
    nodes.push({ id, type: "concept", name: `Node_${i}`, sourceObservationIds: ["o1"] });
    edges.push({ id: `e_${i}`, sourceNodeId: "hub", targetNodeId: id, type: "uses", weight: 0.9, isLatest: true });
  }
  const mockEngine = {
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") return nodes;
      if (bucket === "mem:graph:edges") return edges;
      return [];
    },
    async kvGet(bucket, key) {
      if (bucket === "mem:graph:retrieval-control" && key === "current") {
        return { buildId: "b5", schema: 5, status: "ready", snapshotStale: false };
      }
      return null;
    }
  };

  // Case A: default overview returns fromSnapshot:true (super-hub), overview:false returns inventory page within budget
  const seenBodies = [];
  const fetchDual = async (url, init = {}) => {
    if (url.endsWith("/agentmemory/graph/query")) {
      const body = JSON.parse(init.body || "{}");
      seenBodies.push(body);
      if (body.overview === false) {
        return {
          ok: true,
          async json() {
            return {
              fromSnapshot: false,
              truncated: true,
              nodes: [nodes[1]],
              edges: [],
              totalNodes: nodes.length,
              totalEdges: edges.length
            };
          }
        };
      }
      return {
        ok: true,
        async json() {
          return {
            fromSnapshot: true,
            truncated: true,
            nodes: [nodes[0], nodes[1]],
            edges: [edges[0]],
            degrees: { hub: 2200, n_0: 1 },
            totalNodes: nodes.length,
            totalEdges: edges.length
          };
        }
      };
    }
    if (url.endsWith("/agentmemory/graph/index")) {
      return { ok: true, async json() { return { ready: true, state: "ready", incompleteRecords: 0 }; } };
    }
    return { ok: true, async json() { return { coverage: "complete" }; } };
  };

  const reportA = await runVerifyJson(
    {
      engine: mockEngine,
      secret: "s",
      baseUrl: "http://mock.local",
      fetchImpl: fetchDual,
      maintenanceLockPath: path.join(os.tmpdir(), "nonexistent-lock-v454.lock")
    },
    { strict: true }
  );
  assert.equal(reportA.status, "verified");
  assert.equal(reportA.invariants.fromSnapshot, true);
  assert.equal(reportA.invariants.snapshotStale, false);
  assert.equal(reportA.invariants.budgetSource, "inventory_page");
  assert.equal(reportA.invariants.budgetExhausted, false);
  assert.ok(reportA.invariants.estimatedReads < 100);
  assert.equal(seenBodies.some((b) => b.overview === false), true);

  // Case B: fetch always returns fromSnapshot:true — snapshot-served overview must NOT fail strict budget
  const fetchSnapOnly = async (url) => {
    if (url.endsWith("/agentmemory/graph/query")) {
      return {
        ok: true,
        async json() {
          return {
            fromSnapshot: true,
            truncated: true,
            nodes: [nodes[0], nodes[1]],
            edges: [edges[0]],
            degrees: { hub: 2200, n_0: 1 },
            totalNodes: nodes.length,
            totalEdges: edges.length
          };
        }
      };
    }
    if (url.endsWith("/agentmemory/graph/index")) {
      return { ok: true, async json() { return { ready: true, state: "ready", incompleteRecords: 0 }; } };
    }
    return { ok: true, async json() { return { coverage: "complete" }; } };
  };
  const reportB = await runVerifyJson(
    {
      engine: mockEngine,
      secret: "s",
      baseUrl: "http://mock.local",
      fetchImpl: fetchSnapOnly,
      maintenanceLockPath: path.join(os.tmpdir(), "nonexistent-lock-v454.lock")
    },
    { strict: true }
  );
  assert.equal(reportB.status, "verified");
  assert.equal(reportB.invariants.fromSnapshot, true);
  assert.equal(reportB.invariants.budgetSource, "snapshot");
  assert.equal(reportB.invariants.budgetExhausted, false);
  assert.equal(typeof clearSnapshotStaleControl, "function");
});

test("v4.5.5 applyDistContentPatches patches all 5 updated 0.9.40 anchors, preserves nameSession, is idempotent, and recognizes mem:graph:coverage", () => {
  assert.equal(isGraphScope("mem:graph:coverage"), true);

  const raw0940 = [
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
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) aliases.push(propMatch[1]);",
    "\t}",
    '\tconst relRegex = /<relationship\\s+type="([^"]+)"\\s+source="([^"]+)"\\s+target="([^"]+)"\\s+weight="([^"]+)"(?:\\s+valid_from="([^"]*)")?(?:\\s+valid_to="([^"]*)")?[^>]*>([\\s\\S]*?)<\\/relationship>/g;',
    "\twhile ((match = relRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst sourceName = match[2];",
    "\t\tconst targetName = match[3];",
    "\t}",
    "}",
    "async function extractBatch(kv, observations, prompt, hardDeadline) {",
    "\t\tif (prompt !== void 0) try {",
    "\t\t\tconst parsed = await llmPass(prompt, obsIds, hardDeadline);",
    "\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\tedges = edges.concat(parsed.edges);",
    "\t\t\toutcome = \"llm\";",
    "\t\t} catch (err) {}",
    "\t\tawait recordAudit(kv, \"observe\", \"mem::graph-extract\", obsIds, {",
    "\t\t\tnodesExtracted: counts.nodes,",
    "\t\t\tedgesExtracted: counts.edges",
    "\t\t});",
    "}",
    '\tsdk.registerFunction("mem::graph-extract", async (data) => {',
    "\t\tif (Array.isArray(data?.observations) && data.observations.length > 0) return extractAll(await pinGraphState(state), data.observations.map(withCleanFields), {});",
    '\t\tif (typeof data?.sessionId === "string" && data.sessionId) return extractSession(data.sessionId, {});',
    "\t});",
    '\t\tfireVoid("mem::graph-extract", { sessionId: data.sessionId });',
    "\t\ttry {",
    "\t\t\tawait nameSession(kv, data.sessionId);"
  ].join("\n");

  const pass1 = applyDistContentPatches(raw0940);
  assert.equal(pass1.changed, true);
  assert.equal(pass1.filePatches.parseTemporalXmlDecode, "patched_temporal_xml_entity_decode");
  assert.equal(pass1.filePatches.graphExtractLockGuard, "patched_graph_extract_lock");
  assert.equal(pass1.filePatches.llmNoOrphans, "patched_llm_no_orphans");
  assert.equal(pass1.filePatches.graphExtractAuditCap, "patched_graph_extract_audit_cap_32");
  assert.equal(pass1.filePatches.sessionStoppedWatermark, "patched_session_stopped_watermark");

  assert.ok(pass1.content.includes('const xml = answerText(response, "temporal_graph");'));
  assert.ok(pass1.content.includes("const decodeTemporalXml = (raw) => {"));
  assert.ok(pass1.content.includes("skipped: \"maintenance_locked\""));
  assert.ok(pass1.content.includes("const isDirectXmlBatch ="));
  assert.ok(pass1.content.includes("obsIds.slice(-32)"));
  assert.ok(pass1.content.includes("totalObsCount: obsIds.length"));
  assert.ok(pass1.content.includes("await nameSession(kv, data.sessionId);"));

  const pass2 = applyDistContentPatches(pass1.content);
  assert.equal(pass2.changed, false);
  assert.equal(pass2.filePatches.parseTemporalXmlDecode, "already_patched");
  assert.equal(pass2.filePatches.graphExtractLockGuard, "already_patched");
  assert.equal(pass2.filePatches.llmNoOrphans, "already_patched");
  assert.equal(pass2.filePatches.graphExtractAuditCap, "already_patched");
  assert.equal(pass2.filePatches.sessionStoppedWatermark, "already_patched");
});

test("v4.5.6 applyDistContentPatches patches mid-flight extractBatch/extractAll lock guards (patch #11), leaves import untouched, and is idempotent", () => {
  const raw0940Batch = [
    "async function extractBatch(kv, observations, prompt, hardDeadline) {",
    "\t\tconst { newNodeCount, newEdgeCount } = await persistGraphDelta(kv, nodes, edges);",
    "}",
    "async function extractAll(kv, observations, options, onStored) {",
    "\t\tfor (const batch of batches) {",
    "\t\t\tif ((done > 0 || mayStopFirst) && deadline !== void 0 && Date.now() >= deadline) break;",
    "\t\t\ttry {",
    "\t\t\t\tconst result = await extractBatch(kv, batch.observations, batch.prompt, hardDeadline);",
    "\t\t\t\tawait onStored?.(batch.observations, result.outcome);",
    "\t\t\t} catch (err) { break; }",
    "\t\t}",
    "}",
    "async function importGraphify(kv, parsed) {",
    "\t\t\tconst { newNodeCount, newEdgeCount } = await persistGraphDelta(kv, parsed.nodes, parsed.edges);",
    "}"
  ].join("\n");

  const pass1 = applyDistContentPatches(raw0940Batch);
  assert.equal(pass1.changed, true);
  assert.equal(pass1.filePatches.extractBatchLockGuard, "patched_extract_batch_lock_guard");
  assert.ok(pass1.content.includes('outcome: "maintenance_locked"'));
  assert.ok(pass1.content.includes("isDirectXmlPersist"));
  assert.ok(pass1.content.includes("isDirectXmlLoop"));
  assert.ok(pass1.content.includes('if (result.outcome === "maintenance_locked") break;'));
  assert.ok(
    pass1.content.includes(
      "const { newNodeCount, newEdgeCount } = await persistGraphDelta(kv, parsed.nodes, parsed.edges);"
    ),
    "graphify import persistGraphDelta call must stay untouched"
  );

  const pass2 = applyDistContentPatches(pass1.content);
  assert.equal(pass2.changed, false);
  assert.equal(pass2.filePatches.extractBatchLockGuard, "already_patched");
});

test("v4.5.6 createApplyRetrievalRecord enforces optimistic concurrency and aborts before clobbering concurrent daemon writes", async () => {
  const shardStores = new Map();
  const ctrlStore = new Map();
  let writes = 0;

  const baseCtrl = {
    buildId: "b_s5_occ",
    schema: 5,
    status: "ready",
    revision: 10,
    nodes: 1,
    edges: 0,
    historyEdges: 0,
    incompleteRecords: 0,
    nodesByType: { concept: 1 },
    edgesByType: {}
  };
  ctrlStore.set("current", structuredClone(baseCtrl));

  const apply = createApplyRetrievalRecord({
    kvGet: async (bucket, key) => {
      if (bucket === "mem:graph:retrieval-control") return ctrlStore.get(key) ?? null;
      return shardStores.get(bucket)?.get(key) ?? null;
    },
    kvSet: async (bucket, key, val) => {
      writes += 1;
      if (bucket === "mem:graph:retrieval-control") {
        ctrlStore.set(key, structuredClone(val));
        return;
      }
      if (!shardStores.has(bucket)) shardStores.set(bucket, new Map());
      shardStores.get(bucket).set(key, structuredClone(val));
    },
    kvDelete: async (bucket, key) => {
      writes += 1;
      if (bucket === "mem:graph:retrieval-control") ctrlStore.delete(key);
      else shardStores.get(bucket)?.delete(key);
    }
  });

  // Simulate daemon bumping revision mid-maintenance
  ctrlStore.set("current", { ...baseCtrl, revision: 11, nodes: 2 });
  await assert.rejects(
    apply(baseCtrl, "node", "gn_race", {
      id: "gn_race",
      type: "concept",
      name: "RaceNode",
      properties: {},
      sourceObservationIds: [],
      createdAt: "2026-12-24T00:00:00Z"
    }),
    (err) => err instanceof GraphIndexConflictError && err.code === "concurrent_graph_index_mutation"
  );
  assert.equal(writes, 0, "must abort before any shard or control writes on revision conflict");
  assert.equal(ctrlStore.get("current").revision, 11, "daemon revision must remain un-clobbered");

  // Pending / batchPending / paused / buildId mismatch all fail fast
  assert.throws(
    () => assertControlUnchanged(baseCtrl, { ...baseCtrl, pending: { kind: "node", id: "n1" } }),
    /concurrent_graph_index_mutation/
  );
  assert.throws(
    () => assertControlUnchanged(baseCtrl, { ...baseCtrl, batchPending: true }),
    /concurrent_graph_index_mutation/
  );
  assert.throws(
    () => assertControlUnchanged(baseCtrl, { ...baseCtrl, status: "paused" }),
    /concurrent_graph_index_mutation/
  );
  assert.throws(
    () => assertControlUnchanged(baseCtrl, { ...baseCtrl, buildId: "other_build" }),
    /concurrent_graph_index_mutation/
  );
});

test("v4.5.6 waitForGraphIndexQuiescence waits for stability, detects inventory drift, and releases lock on failure in runMaintainCycle", async () => {
  const buildCtrl = {
    buildId: "b_s5_quiet",
    schema: 5,
    status: "ready",
    revision: 42,
    nodes: 100,
    edges: 250
  };
  const nKey = rootKey(buildCtrl, token("nodes", "", 5));
  const eKey = rootKey(buildCtrl, token("edges", "", 5));
  const nScope = retrievalDataScope(buildCtrl, nKey);
  const eScope = retrievalDataScope(buildCtrl, eKey);

  // Case A: transient daemon pending -> revision bump -> stabilizes after 3 identical clean samples
  const sequence = [
    { ...buildCtrl, revision: 41, pending: { kind: "node", id: "n1" } },
    { ...buildCtrl, revision: 42 },
    { ...buildCtrl, revision: 42 },
    { ...buildCtrl, revision: 42 }
  ];
  let idx = 0;
  const stableRes = await waitForGraphIndexQuiescence(
    {
      async kvGet(scope, key) {
        if (scope === "mem:graph:retrieval-control" && key === "current") {
          return sequence[Math.min(idx++, sequence.length - 1)];
        }
        if (scope === nScope && key === nKey) return { head: null, count: 100 };
        if (scope === eScope && key === eKey) return { head: null, count: 250 };
        return null;
      }
    },
    { stableSamples: 3, pollIntervalMs: 0, timeoutMs: 1000, sleepFn: async () => {} }
  );
  assert.equal(stableRes.quiescent, true);
  assert.equal(stableRes.samples, 4);
  assert.equal(stableRes.revision, 42);
  assert.equal(stableRes.inventoryChecked, true);

  // Case B: continuously changing revision aborts with graph_index_busy_concurrent_writer
  let rev = 1;
  await assert.rejects(
    waitForGraphIndexQuiescence(
      {
        async kvGet(scope, key) {
          if (scope === "mem:graph:retrieval-control" && key === "current") {
            return { ...buildCtrl, revision: rev++ };
          }
          return null;
        }
      },
      { stableSamples: 3, pollIntervalMs: 0, maxAttempts: 5, sleepFn: async () => {} }
    ),
    (err) => err instanceof GraphIndexConflictError && err.code === "graph_index_busy_concurrent_writer"
  );

  // Case C: drifted nodes root count aborts with graph_index_inventory_drift
  await assert.rejects(
    waitForGraphIndexQuiescence(
      {
        async kvGet(scope, key) {
          if (scope === "mem:graph:retrieval-control" && key === "current") return buildCtrl;
          if (scope === nScope && key === nKey) return { head: null, count: 179 };
          if (scope === eScope && key === eKey) return { head: null, count: 250 };
          return null;
        }
      },
      { stableSamples: 2, pollIntervalMs: 0, sleepFn: async () => {} }
    ),
    (err) => err instanceof GraphIndexConflictError && err.code === "graph_index_inventory_drift"
  );

  // Case D: runMaintainCycle runs quiescence under lock and releases lock cleanly if quiescence rejects
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-quiesce-maintain-"));
  const lockPath = path.join(tmpDir, "maintenance.lock");
  let dedupCalled = false;
  let quiescenceSawLock = false;
  try {
    await assert.rejects(
      runMaintainCycle(
        {
          engine: { async kvList() { return []; }, async kvGet() { return null; } },
          secret: "s",
          maintenanceLockPath: lockPath,
          applyPatchesFn: () => {},
          quiescenceFn: async () => {
            quiescenceSawLock = fs.existsSync(lockPath);
            throw new GraphIndexConflictError("busy", "graph_index_busy_concurrent_writer");
          },
          dedupFn: async () => {
            dedupCalled = true;
            return {};
          }
        },
        { dryRun: false }
      ),
      /busy/
    );
    assert.equal(quiescenceSawLock, true, "quiescence preflight must run after acquiring lock");
    assert.equal(dedupCalled, false, "dedup must never execute when quiescence preflight fails");
    assert.equal(fs.existsSync(lockPath), false, "finally must release lock when quiescence aborts");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.5.7 inspectIndexIntegrity checks inventory parity + coverage sessions, runMaintainCycle reports deltaSummary, and compactGraveyardFile computes incremental archive savings", async () => {
  const buildCtrl = {
    buildId: "b_s5_int",
    schema: 5,
    status: "ready",
    revision: 7,
    nodes: 500,
    edges: 1200
  };
  const nKey = rootKey(buildCtrl, token("nodes", "", 5));
  const eKey = rootKey(buildCtrl, token("edges", "", 5));
  const nScope = retrievalDataScope(buildCtrl, nKey);
  const eScope = retrievalDataScope(buildCtrl, eKey);

  // 1. Clean parity + 3 coverage sessions
  const cleanIntegrity = await inspectIndexIntegrity({
    async kvGet(scope, key) {
      if (scope === "mem:graph:retrieval-control" && key === "current") return buildCtrl;
      if (scope === nScope && key === nKey) return { head: null, count: 500 };
      if (scope === eScope && key === eKey) return { head: null, count: 1200 };
      return null;
    },
    async kvListKeys(scope) {
      return scope === "mem:graph:coverage" ? ["sess_1", "sess_2", "sess_3"] : [];
    }
  });
  assert.equal(cleanIntegrity.inventoryCountMatch, true);
  assert.equal(cleanIntegrity.nodesRootDelta, 0);
  assert.equal(cleanIntegrity.edgesRootDelta, 0);
  assert.equal(cleanIntegrity.coverageSessionsCount, 3);

  // 2. Drifted nodes root fails evaluateVerifyInvariants immediately
  const driftedIntegrity = await inspectIndexIntegrity({
    async kvGet(scope, key) {
      if (scope === "mem:graph:retrieval-control" && key === "current") return buildCtrl;
      if (scope === nScope && key === nKey) return { head: null, count: 579 };
      if (scope === eScope && key === eKey) return { head: null, count: 1200 };
      return null;
    }
  });
  assert.equal(driftedIntegrity.inventoryCountMatch, false);
  assert.equal(driftedIntegrity.nodesRootDelta, 79);
  const invCheck = evaluateVerifyInvariants(
    {
      unlinkedCount: 0,
      trulyIsolatedViewCount: 0,
      globalDeg0Count: 0,
      selfLoopCount: 0,
      incompleteRecords: 0,
      inventoryCountMatch: false,
      auditReducible: 0,
      truncated: false,
      budgetExhausted: false
    },
    true
  );
  assert.equal(invCheck.verified, false);
  assert.equal(invCheck.checks.inventoryConsistent, false);

  // 3. runMaintainCycle includes accurate Before/After deltaSummary
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-v457-test-"));
  const lockPath = path.join(tmpDir, "maintenance.lock");
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  try {
    const report = await runMaintainCycle(
      {
        engine: { async kvList() { return []; }, async kvGet() { return null; } },
        secret: "s",
        maintenanceLockPath: lockPath,
        graveyardPath,
        applyPatchesFn: () => {},
        quiescenceFn: async () => ({ quiescent: true, nodes: 1000, edges: 2500 }),
        dedupFn: async () => ({
          mergedDuplicateNodesCount: 12,
          deletedRedundantEdgesCount: 30,
          totalStoreNodes: 988,
          totalStoreEdges: 2470
        }),
        removeSelfLoopsFn: async () => ({ removedCount: 2 }),
        autoSafeScanFn: async () => ({ autoSafePlan: [{ keep: "a", merge: "b" }] }),
        mergePlanFn: async () => ({
          mergedCount: 1,
          deletedRedundantEdgesCount: 4,
          totalStoreNodes: 987,
          totalStoreEdges: 2464
        }),
        budgetSimFn: async () => ({ estimatedReads: 3900, maxReads: 4096, wouldTruncate: false }),
        compactEdgesFn: async () => ({ compactedCount: 5 }),
        reclaimFn: async () => ({ totalKeysDeleted: 9 }),
        verifyFn: async () => ({
          status: "verified",
          invariants: {
            totalStoreNodes: 987,
            totalStoreEdges: 2459,
            estimatedReads: 3400,
            maxReads: 4096,
            headroomReads: 696
          }
        })
      },
      { dryRun: false, targetMaxReads: 3750 }
    );
    assert.equal(report.version, "4.7.1");
    assert.equal(report.deltaSummary.nodesBefore, 1000);
    assert.equal(report.deltaSummary.nodesAfter, 987);
    assert.equal(report.deltaSummary.nodesDelta, -13);
    assert.equal(report.deltaSummary.edgesBefore, 2500);
    assert.equal(report.deltaSummary.edgesAfter, 2459);
    assert.equal(report.deltaSummary.edgesDelta, -41);
    assert.equal(report.deltaSummary.duplicatesMerged, 12);
    assert.equal(report.deltaSummary.autoSafeMerged, 1);
    assert.equal(report.deltaSummary.selfLoopsRemoved, 2);
    assert.equal(report.deltaSummary.redundantEdgesDeleted, 34);
    assert.equal(report.deltaSummary.compactedEdgesCount, 5);
    assert.equal(report.deltaSummary.deadKeysReclaimed, 9);
    assert.equal(report.deltaSummary.readsBeforeCompaction, 3900);
    assert.equal(report.deltaSummary.readsAfter, 3400);
    assert.equal(report.deltaSummary.headroomReadsAfter, 696);
    assert.equal(typeof report.deltaSummary.durationMs, "number");

    // 4. compactGraveyardFile incremental savings stay positive when appending to existing monthly .jsonl.gz
    const oldBatch1 = Array.from({ length: 120 }, (_, i) =>
      JSON.stringify({
        archivedAt: "2026-11-01T00:00:00.000Z",
        kind: "node",
        node: { id: `gn_old_${i}`, name: `HistoricalDuplicateEntity_${i}_payload_repeated_text` }
      })
    );
    fs.writeFileSync(graveyardPath, oldBatch1.join("\n") + "\n", "utf8");
    const firstCompact = compactGraveyardFile({ graveyardPath, days: 1, dryRun: false });
    assert.equal(firstCompact.archivedCount, 120);
    assert.ok(firstCompact.savingsPercent > 50, `expected >50% savings on initial archive, got ${firstCompact.savingsPercent}`);

    const oldBatch2 = Array.from({ length: 40 }, (_, i) =>
      JSON.stringify({
        archivedAt: "2026-11-02T00:00:00.000Z",
        kind: "node",
        node: { id: `gn_old2_${i}`, name: `SecondBatchHistoricalDuplicate_${i}_payload_repeated_text` }
      })
    );
    const freshHot = JSON.stringify({
      archivedAt: new Date().toISOString(),
      kind: "node",
      node: { id: "gn_hot", name: "RecentHotEntry" }
    });
    fs.writeFileSync(graveyardPath, [...oldBatch2, freshHot].join("\n") + "\n", "utf8");
    const secondCompact = compactGraveyardFile({ graveyardPath, days: 1, dryRun: false });
    assert.equal(secondCompact.archivedCount, 40);
    assert.ok(secondCompact.archiveBytesBefore > 0);
    assert.ok(secondCompact.hotBytesSaved > 0);
    assert.ok(
      secondCompact.savingsPercent > 0,
      `incremental savings must be positive even when monthly archive already exists, got ${secondCompact.savingsPercent}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.7.0 brain-scratch detection, safe manifest reclamation, transient-pending retries, router log alarms, and maintain prune-before-beautify", async () => {
  // 1. Antigravity brain scratch is pruned; workspace scratch repo is preserved
  assert.equal(
    isTransientScratchNode({
      name: "/Users/dev/.gemini/antigravity/brain/aa21f072-60c4-4f8f-8633-0912b16929d5/scratch/tmp.mjs"
    }),
    true
  );
  assert.equal(
    isTransientScratchNode({
      name: "/Users/dev/.gemini/antigravity/scratch/agentmemory-graph-linker/install.sh"
    }),
    false
  );

  // 2. reclaimDeadRetrievalAndOrphanKeys deletes mem:graph:index-manifest ONLY when migration state === "ready" or absent
  const manifestKeys = new Map([
    ["job1:page:0", { ids: ["n1"] }],
    ["job1:page:1", { ids: ["n2"] }]
  ]);
  let migrationJob = { jobId: "job1", state: "paused" };
  const manifestEngine = {
    async kvList() { return []; },
    async kvListKeys(bucket) {
      if (bucket === "mem:graph:index-manifest") return Array.from(manifestKeys.keys());
      return [];
    },
    async kvGet(bucket, key) {
      if (bucket === "mem:graph:retrieval-control" && key === "current") return { buildId: "b5", schema: 5 };
      if (bucket === "mem:graph:index-migration" && key === "current") return migrationJob;
      return null;
    },
    async kvDelete(bucket, key) {
      if (bucket === "mem:graph:index-manifest") manifestKeys.delete(key);
    }
  };
  const whilePaused = await reclaimDeadRetrievalAndOrphanKeys(manifestEngine, {
    dryRun: false,
    scanStateStoreFile: false,
    graveyardPath: path.join(os.tmpdir(), "nonexistent-graveyard-v470.jsonl")
  });
  assert.equal(whilePaused.orphanManifestKeysFound, 0);
  assert.equal(manifestKeys.size, 2, "must not touch manifest keys while migration is paused/building");

  migrationJob = { jobId: "job1", state: "ready" };
  const whenReady = await reclaimDeadRetrievalAndOrphanKeys(manifestEngine, {
    dryRun: false,
    scanStateStoreFile: false,
    graveyardPath: path.join(os.tmpdir(), "nonexistent-graveyard-v470.jsonl")
  });
  assert.equal(whenReady.orphanManifestKeysFound, 2);
  assert.equal(whenReady.totalKeysDeleted, 2);
  assert.equal(manifestKeys.size, 0);

  // 3. fetchGraphIndexWithRetry & queryGraph absorb transient 0.9.40 control.pending blips
  let indexAttempts = 0;
  const recoveredIndex = await fetchGraphIndexWithRetry("mock-secret", {
    baseUrl: "http://mock.local",
    retries: 3,
    delayMs: 0,
    fetchImpl: async () => {
      indexAttempts += 1;
      return {
        ok: true,
        async json() {
          return indexAttempts < 3
            ? { state: "paused", ready: false, control: { status: "ready", pending: true } }
            : { state: "ready", ready: true, control: { status: "ready" } };
        }
      };
    }
  });
  assert.equal(indexAttempts, 3);
  assert.equal(recoveredIndex.state, "ready");
  assert.equal(recoveredIndex.ready, true);

  let queryAttempts = 0;
  const recoveredQuery = await queryGraph("mock-secret", 500, {
    baseUrl: "http://mock.local",
    retries: 2,
    retryDelayMs: 0,
    fetchImpl: async () => {
      queryAttempts += 1;
      return {
        ok: true,
        async json() {
          return queryAttempts === 1
            ? { nodes: [], edges: [], warning: "Graph index is unavailable. Run agentmemory graph-index status" }
            : { nodes: [{ id: "n1", name: "Alpha", type: "concept" }], edges: [] };
        }
      };
    }
  });
  assert.equal(queryAttempts, 2);
  assert.equal(recoveredQuery.nodes.length, 1);

  // 4. inspectAndHealLogs detects router 503/timeout/fallback storms & skips resume on transient pause
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-v470-logs-"));
  const routerLog = path.join(tmpDir, "smart-router.log");
  const daemonLog = path.join(tmpDir, "agentmemory.log");
  const cursorPath = path.join(tmpDir, "cursor.json");
  const lockPath = path.join(tmpDir, "maintenance.lock");
  let resumeCalled = false;
  try {
    fs.writeFileSync(
      routerLog,
      [
        "[Router] Gemma 4 31B returned 503 (cooldown 60s, streak 1): unavailable",
        "[Router] Gemma 4 26B unreachable (This operation was aborted), cooldown 60s",
        "[Router] Gemma 4 31B unreachable (This operation was aborted), cooldown 180s",
        "[Router] Gemini 3.1 unreachable (This operation was aborted), cooldown 60s",
        "[Router] All remote/local LLM targets cooling down -> using Zero-Fail Local Extractive Fallback!",
        "[Router] All remote/local LLM targets cooling down -> using Zero-Fail Local Extractive Fallback!",
        "[Router] All remote/local LLM targets cooling down -> using Zero-Fail Local Extractive Fallback!"
      ].join("\n") + "\n"
    );
    fs.writeFileSync(daemonLog, "graph index paused waiting for pending commit\n");

    const logReport = await inspectAndHealLogs("mock-secret", {
      resetCursor: true,
      logPaths: [routerLog, daemonLog],
      cursorPath,
      baseUrl: "http://mock.local",
      fetchImpl: async (url) => {
        if (url.endsWith("/agentmemory/graph/index/resume")) {
          resumeCalled = true;
          return { ok: true, async json() { return { resumed: true }; } };
        }
        return { ok: true, async json() { return { state: "ready", ready: true }; } };
      }
    });
    assert.ok(logReport.detectedIssues.includes("router_upstream_503"));
    assert.ok(logReport.detectedIssues.includes("router_timeout_storm"));
    assert.ok(logReport.detectedIssues.includes("router_extractive_fallback_storm"));
    assert.equal(resumeCalled, false, "must NOT call /graph/index/resume when transient pause already recovered");

    // 5. runMaintainCycle executes prune BEFORE beautifyPass1 and reports prunedScratchCount & orphanManifestReclaimed
    const order = [];
    const maintainReport = await runMaintainCycle(
      {
        engine: {
          async kvList(bucket) {
            if (bucket === "mem:graph:nodes") {
              return [{ id: "orphaned_neighbor", type: "concept", name: "NeighborOrphanedByPrune" }];
            }
            return [];
          },
          async kvGet() { return null; }
        },
        secret: "mock-secret",
        maintenanceLockPath: lockPath,
        applyPatchesFn: () => { order.push("patches"); },
        quiescenceFn: async () => ({ quiescent: true, nodes: 10, edges: 20 }),
        dedupFn: async () => { order.push("dedup"); return { mergedDuplicateNodesCount: 0 }; },
        removeSelfLoopsFn: async () => { order.push("selfLoops"); return { removedCount: 0 }; },
        autoSafeScanFn: async () => ({ autoSafePlan: [] }),
        pruneFn: async (_eng, opts) => {
          order.push("prune");
          assert.equal(opts.includeStale, false);
          assert.equal(opts.includeHallucinations, true);
          return { status: "pruned_to_cold_graveyard", prunedNodesCount: 1, prunedEdgesCount: 1 };
        },
        beautifyFn: async () => {
          order.push("beautify");
          return { globalIsolatedLinked: 1 };
        },
        budgetSimFn: async () => ({ estimatedReads: 200, maxReads: 4096, wouldTruncate: false }),
        reclaimFn: async () => {
          order.push("reclaim");
          return { status: "reclaimed", orphanManifestKeysFound: 1325, totalKeysDeleted: 1325 };
        },
        verifyFn: async () => {
          order.push("verify");
          return {
            status: "verified",
            invariants: { totalStoreNodes: 9, totalStoreEdges: 20, estimatedReads: 200, maxReads: 4096, headroomReads: 3896 }
          };
        }
      },
      { dryRun: false, targetMaxReads: 3750 }
    );
    assert.equal(maintainReport.status, "maintained");
    assert.deepEqual(order, ["patches", "dedup", "selfLoops", "prune", "beautify", "reclaim", "verify"]);
    assert.equal(maintainReport.deltaSummary.prunedScratchCount, 1);
    assert.equal(maintainReport.deltaSummary.orphanManifestReclaimed, 1325);
    assert.equal(maintainReport.steps.prune.prunedNodesCount, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.7.1 (Break of Dawn) recognizes mem:graph:sources and patches all 11 0.9.41 anchors idempotently", () => {
  assert.equal(isGraphScope("mem:graph:sources"), true);

  const raw0941 = [
    "async function readUnrankedAdjacency(kv, ids) {",
    "\tconst reader = await createGraphIndexReader(kv, {",
    "\t\tmaxReads: 2048,",
    "\t\tmaxBytes: GRAPH_OVERVIEW_BYTES",
    "\t});",
    "}",
    "const reader2 = await createGraphIndexReader(kv, {",
    "\tmaxReads: 2048,",
    "\tmaxBytes: 8 * 1024 * 1024",
    "});",
    "const budget = {",
    "\tmaxReads: 2048,",
    "\tmaxBytes: GRAPH_OVERVIEW_BYTES",
    "};",
    "function parseAttrs(raw) {",
    "\tconst attrs = {};",
    "\tattrs[key] = decodeXmlText(doubleQuoted ?? singleQuoted);",
    "\treturn attrs;",
    "}",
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
    '\t\tconst propsBlock = match[3] ?? "";',
    "\t\tconst properties = {};",
    "\t\tconst aliases = [];",
    '\t\tconst propRegex = /<property\\s+key="([^"]+)">([^<]*)<\\/property>/g;',
    "\t\tlet propMatch;",
    "\t\twhile ((propMatch = propRegex.exec(propsBlock)) !== null) properties[propMatch[1]] = propMatch[2];",
    '\t\tconst aliasRegex = /<alias>([^<]+)<\\/alias>/g;',
    "\t\twhile ((propMatch = aliasRegex.exec(propsBlock)) !== null) if (!rejectedEntityReason(propMatch[1], type)) aliases.push(propMatch[1]);",
    "\t}",
    '\tconst relRegex = /<relationship\\s+type="([^"]+)"\\s+source="([^"]+)"\\s+target="([^"]+)"\\s+weight="([^"]+)"(?:\\s+valid_from="([^"]*)")?(?:\\s+valid_to="([^"]*)")?[^>]*>([\\s\\S]*?)<\\/relationship>/g;',
    "\twhile ((match = relRegex.exec(xml)) !== null) {",
    "\t\tconst type = match[1];",
    "\t\tconst sourceName = match[2];",
    "\t\tconst targetName = match[3];",
    "\t}",
    "}",
    "const MAX_HEURISTIC_EDGES_PER_OBS = 12;",
    "const nodeFor = (type, name, obsId) => {\n\t\tconst trimmed = name.trim();\n\t\tif (!trimmed) return null;",
    "function extractGraphHeuristics(observations, ambiguous = /* @__PURE__ */ new Set(), deferConceptFolding = false) {",
    "\tconst { rows, ...result } = collectHeuristicNodes(observations, ambiguous, deferConceptFolding);",
    "\treturn {",
    "\t\t...result,",
    "\t\tedges: heuristicEdges(rows)",
    "\t};",
    "}",
    "async function extractBatch(kv, batch, prompt, repeated, sessionAmbiguity, hardDeadline) {",
    '\t\t\tconst parsed = await llmPass(prompt, obsIds.map((id) => repeated.has(id) ? "" : id), nodes, conceptAliases, hardDeadline);',
    "\t\t\tnodes = nodes.concat(parsed.nodes);",
    "\t\t\tedges = edges.concat(parsed.edges);",
    "\t\tconst { newNodeCount, newEdgeCount, heuristicCount = 0 } = extracted ? await persistGraphDelta(kv, nodes, edges, {",
    "\t\t\tfromModel: prompt !== void 0",
    "\t\t}) : { newNodeCount: 0, newEdgeCount: 0, heuristicCount: 0 };",
    '\t\tawait recordAudit(kv, "observe", "mem::graph-extract", obsIds, {',
    "\t\t\tnodesExtracted: counts.nodes,",
    "\t\t\tedgesExtracted: counts.edges,",
    "\t\t\tnodesRejected: rejected",
    "\t\t});",
    "}",
    "async function extractAll(kv, observations, options, onStored) {",
    "\t\tfor (const batch of batches) {",
    "\t\t\tif ((done > 0 || mayStopFirst) && deadline !== void 0 && Date.now() >= deadline) break;",
    "\t\t\ttry {",
    "\t\t\t\tconst result = await extractBatch(kv, batch.observations, batch.prompt, repeated, ambiguous, hardDeadline);",
    "\t\t\t} catch (err) { break; }",
    "\t\t}",
    "}",
    '\tsdk.registerFunction("mem::graph-extract", async (data) => {',
    "\t\tif (Array.isArray(data?.observations) && data.observations.length > 0) return extractAll(await pinGraphState(state), data.observations.map(withCleanFields), {});",
    '\t\tif (typeof data?.sessionId === "string" && data.sessionId) return extractSession(data.sessionId, {});',
    "\t});",
    '\t\tif (isGraphAutoExtractEnabled()) fireVoid("mem::graph-extract", { sessionId: data.sessionId });',
    "\t\ttry {",
    "\t\t\tawait nameSession(kv, data.sessionId);"
  ].join("\n");

  const pass1 = applyDistContentPatches(raw0941);
  assert.equal(pass1.changed, true);
  assert.equal(pass1.filePatches.maxReads4096, "re_patched_after_upgrade");
  assert.equal(pass1.filePatches.parseAttrsXmlDecode, "already_patched");
  assert.equal(pass1.filePatches.parseTemporalXmlDecode, "patched_temporal_xml_entity_decode");
  assert.equal(pass1.filePatches.heuristicNoiseFilter, "patched_heuristic_noise_filter");
  assert.equal(pass1.filePatches.heuristicNoOrphans, "patched_heuristic_no_orphans");
  assert.equal(pass1.filePatches.heuristicEdgeCap4, "patched_heuristic_edge_cap_4");
  assert.equal(pass1.filePatches.graphExtractLockGuard, "patched_graph_extract_lock");
  assert.equal(pass1.filePatches.llmNoOrphans, "patched_llm_no_orphans");
  assert.equal(pass1.filePatches.graphExtractAuditCap, "patched_graph_extract_audit_cap_32");
  assert.equal(pass1.filePatches.sessionStoppedWatermark, "patched_session_stopped_watermark");
  assert.equal(pass1.filePatches.extractBatchLockGuard, "patched_extract_batch_lock_guard");

  assert.equal(pass1.content.includes("maxReads: 2048"), false);
  assert.equal((pass1.content.match(/maxReads: 4096/g) || []).length, 3);
  assert.ok(pass1.content.includes("if (isGraphAutoExtractEnabled()) {"));
  assert.ok(pass1.content.includes("await nameSession(kv, data.sessionId);"));
  assert.ok(pass1.content.includes("nodesRejected: rejected,"));
  assert.ok(pass1.content.includes('rejected: {}, outcome: "maintenance_locked"'));

  const pass2 = applyDistContentPatches(pass1.content);
  assert.equal(pass2.changed, false);
  for (const [k, st] of Object.entries(pass2.filePatches)) {
    assert.equal(st, "already_patched", `expected idempotent already_patched on ${k}`);
  }
});

test("v4.7.1 0.9.41 name-index normalization preserves concept/library folded keys and project prefixes in reclaim-dead", async () => {
  assert.equal(normalizeEntityKeyName("  Touch\u2013Bar\u200b  "), "touch-bar");
  assert.equal(canonicalNameIndexKey("concept", "Touch\u2013Bar"), "concept|touch-bar");
  assert.equal(canonicalNameIndexKey("library", "AgentMemory"), "library|agentmemory");
  assert.equal(canonicalNameIndexKey("concept", "   "), "concept|   ");
  assert.equal(canonicalNameIndexKey("file", "/src/App.swift"), "file|/src/App.swift");
  assert.equal(canonicalNameIndexKey("function", "BuildGraph"), "function|BuildGraph");

  const projNode = { id: "gn_proj", type: "concept", name: "Touch Bar", project: "my-app" };
  assert.deepEqual(new Set(expectedNameIndexKeysForNode(projNode)), new Set([
    "concept|touch bar",
    "concept|Touch Bar",
    "6:my-app:concept|touch bar",
    "6:my-app:concept|Touch Bar"
  ]));
  assert.deepEqual(
    new Set(
      expectedEdgeKeysForEdge({
        sourceNodeId: "gn_a",
        targetNodeId: "gn_b",
        type: "uses",
        project: "my-app"
      })
    ),
    new Set(["gn_a|gn_b|uses", "6:my-app:gn_a|gn_b|uses"])
  );

  const buildId = "b_0941_norm";
  const nodes = [
    { id: "gn_tb", type: "concept", name: "Touch Bar" },
    { id: "gn_dash", type: "concept", name: "Real\u2013Time" },
    { id: "gn_lib", type: "library", name: "AgentMemory", project: "my-app" },
    { id: "gn_file", type: "file", name: "/src/App.swift" }
  ];
  const edges = [
    { id: "ge_1", sourceNodeId: "gn_tb", targetNodeId: "gn_lib", type: "uses", isLatest: true, project: "my-app" }
  ];
  const nameIndex = new Map([
    // Valid 0.9.41 normalized + legacy raw + project-scoped keys (all MUST be spared)
    ["concept|touch bar", "gn_tb"],
    ["concept|Touch Bar", "gn_tb"],
    ["concept|real-time", "gn_dash"],
    ["concept|Real\u2013Time", "gn_dash"],
    ["library|agentmemory", "gn_lib"],
    ["library|AgentMemory", "gn_lib"],
    ["6:my-app:library|agentmemory", "gn_lib"],
    ["file|/src/App.swift", "gn_file"],
    // True orphans (MUST be reclaimed)
    ["concept|deleted-concept", "gn_dead_1"],
    ["file|/src/app.swift", "gn_dead_case_file"]
  ]);
  const edgeKeys = new Map([
    ["gn_tb|gn_lib|uses", "ge_1"],
    ["6:my-app:gn_tb|gn_lib|uses", "ge_1"],
    ["gn_tb|gn_dead|uses", "ge_dead"]
  ]);

  const engine = {
    async kvList(bucket) {
      if (bucket === "mem:graph:nodes") return nodes;
      if (bucket === "mem:graph:edges") return edges;
      return [];
    },
    async kvListKeys(bucket) {
      if (bucket === "mem:graph:name-index") return Array.from(nameIndex.keys());
      if (bucket === "mem:graph:edge-key") return Array.from(edgeKeys.keys());
      return [];
    },
    async kvGet(bucket) {
      if (bucket === "mem:graph:retrieval-control") return { buildId, schema: 5 };
      return null;
    },
    async kvDelete(bucket, key) {
      if (bucket === "mem:graph:name-index") nameIndex.delete(key);
      if (bucket === "mem:graph:edge-key") edgeKeys.delete(key);
    }
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-0941-reclaim-"));
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  try {
    const dry = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: true,
      graveyardPath,
      includeArchives: false
    });
    assert.equal(dry.orphanNameIndexFound, 2);
    assert.equal(dry.orphanEdgeKeysFound, 1);

    const live = await reclaimDeadRetrievalAndOrphanKeys(engine, {
      dryRun: false,
      graveyardPath,
      includeArchives: false
    });
    assert.equal(live.orphanNameIndexFound, 2);
    assert.equal(live.orphanEdgeKeysFound, 1);
    assert.equal(nameIndex.has("concept|touch bar"), true);
    assert.equal(nameIndex.has("concept|Touch Bar"), true);
    assert.equal(nameIndex.has("concept|real-time"), true);
    assert.equal(nameIndex.has("library|agentmemory"), true);
    assert.equal(nameIndex.has("6:my-app:library|agentmemory"), true);
    assert.equal(nameIndex.has("file|/src/App.swift"), true);
    assert.equal(nameIndex.has("concept|deleted-concept"), false);
    assert.equal(nameIndex.has("file|/src/app.swift"), false);
    assert.equal(edgeKeys.has("gn_tb|gn_lib|uses"), true);
    assert.equal(edgeKeys.has("6:my-app:gn_tb|gn_lib|uses"), true);
    assert.equal(edgeKeys.has("gn_tb|gn_dead|uses"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.7.1 releaseDeletedNodesNameIndexKeys and updateNodeNameIndexKeys preserve shared canonical keys", async () => {
  const keepNode = { id: "gn_keep", type: "concept", name: "Touch Bar" };
  const dupNode = { id: "gn_dup", type: "concept", name: "TOUCH BAR" };
  const soleNode = { id: "gn_sole", type: "concept", name: "Unique Thing" };

  const nameIndex = new Map([
    ["concept|touch bar", "gn_dup"],
    ["concept|Touch Bar", "gn_keep"],
    ["concept|TOUCH BAR", "gn_dup"],
    ["concept|unique thing", "gn_sole"],
    ["concept|Unique Thing", "gn_sole"]
  ]);
  const membership = new Map([
    [JSON.stringify(["mem:graph:name-index", "concept|touch bar"]), { ids: ["gn_keep", "gn_dup"] }],
    [JSON.stringify(["mem:graph:name-index", "concept|TOUCH BAR"]), { ids: ["gn_dup"] }],
    [JSON.stringify(["mem:graph:name-index", "concept|unique thing"]), { ids: ["gn_sole"] }],
    [JSON.stringify(["mem:graph:name-index", "concept|Unique Thing"]), { ids: ["gn_sole"] }]
  ]);

  const engine = {
    async kvSet(bucket, key, value) {
      if (bucket === "mem:graph:name-index") nameIndex.set(key, value);
    },
    async kvDelete(bucket, key) {
      if (bucket === "mem:graph:name-index") nameIndex.delete(key);
      if (bucket === "mem:graph:membership") membership.delete(key);
    }
  };

  const survivingOwners = buildNameIndexOwnerMap([keepNode]);
  await releaseDeletedNodesNameIndexKeys(engine, [dupNode, soleNode], survivingOwners);

  // Shared canonical key must be re-pointed to surviving keepNode, NOT deleted
  assert.equal(nameIndex.get("concept|touch bar"), "gn_keep");
  assert.equal(nameIndex.get("concept|Touch Bar"), "gn_keep");
  // Deleted node's unique raw key and sole node's both keys + memberships must be cleaned
  assert.equal(nameIndex.has("concept|TOUCH BAR"), false);
  assert.equal(nameIndex.has("concept|unique thing"), false);
  assert.equal(nameIndex.has("concept|Unique Thing"), false);
  assert.equal(membership.has(JSON.stringify(["mem:graph:name-index", "concept|TOUCH BAR"])), false);
  assert.equal(membership.has(JSON.stringify(["mem:graph:name-index", "concept|unique thing"])), false);
  assert.equal(membership.has(JSON.stringify(["mem:graph:name-index", "concept|Unique Thing"])), false);

  // Case-only rename keeps canonical key and updates raw key cleanly
  const renamedKeep = { ...keepNode, name: "TouchBar" };
  await updateNodeNameIndexKeys(engine, keepNode, renamedKeep, survivingOwners);
  assert.equal(nameIndex.has("concept|touch bar"), false);
  assert.equal(nameIndex.has("concept|Touch Bar"), false);
  assert.equal(nameIndex.get("concept|touchbar"), "gn_keep");
  assert.equal(nameIndex.get("concept|TouchBar"), "gn_keep");
});
