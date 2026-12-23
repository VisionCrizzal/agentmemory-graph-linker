import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  MAX_GRAPH_READS,
  MIN_SAFE_DEGREE,
  estimateSubgraphReadCost,
  runBudgetSimulation,
  compactRedundantEdges,
  clearSnapshotStaleControl,
  buildGraphSnapshotPayload,
  rebuildSnapshotFromKv,
  triggerSnapshotRebuild
} from "../skill/agentmemory-graph-linker/scripts/edge-compactor.mjs";

function createMockEngine({ nodes = [], edges = [], control = { nodes: nodes.length, edges: edges.length } } = {}) {
  const store = new Map();
  const calls = {
    kvSet: [],
    kvDelete: [],
    applyRetrievalRecord: []
  };

  store.set("mem:graph:nodes", new Map(nodes.map((n) => [n.id, structuredClone(n)])));
  store.set("mem:graph:edges", new Map(edges.map((e) => [e.id, structuredClone(e)])));
  store.set(
    "mem:graph:edge-key",
    new Map(edges.map((e) => [`${e.sourceNodeId}|${e.targetNodeId}|${e.type}`, e.id]))
  );
  store.set(
    "mem:graph:edge-history",
    new Map(edges.map((e) => [e.id, [{ edgeId: e.id, type: e.type }]]))
  );
  store.set("mem:graph:node-degree", new Map());
  store.set("mem:graph:retrieval-control", new Map([["current", structuredClone(control)]]));

  return {
    store,
    calls,
    async kvList(bucket) {
      const m = store.get(bucket);
      return m ? Array.from(m.values()) : [];
    },
    async kvGet(bucket, key) {
      return store.get(bucket)?.get(key) ?? null;
    },
    async kvSet(bucket, key, val) {
      calls.kvSet.push([bucket, key, val]);
      if (!store.has(bucket)) store.set(bucket, new Map());
      store.get(bucket).set(key, structuredClone(val));
    },
    async kvDelete(bucket, key) {
      calls.kvDelete.push([bucket, key]);
      store.get(bucket)?.delete(key);
    },
    async applyRetrievalRecord(ctrl, kind, id, record) {
      calls.applyRetrievalRecord.push([kind, id, record]);
      const next = {
        ...(ctrl || {}),
        edges: Math.max(0, (ctrl?.edges ?? edges.length) - (record === null && kind === "edge" ? 1 : 0))
      };
      return { next };
    }
  };
}

test("estimateSubgraphReadCost calculates exact GraphIndexReader budget math and detects truncation", () => {
  const n1 = { id: "n1", name: "hub", type: "project" };
  const n2 = { id: "n2", name: "leafA", type: "concept" };
  const n3 = { id: "n3", name: "leafB", type: "file" };

  // Global degrees: n1=3, n2=2, n3=1 (e3 links n2-n3, plus n1-n2 strong, n1-n2 weak, n1-n3 weak -> wait: let's make distinct edges)
  const edges = [
    { id: "e1", sourceNodeId: "n1", targetNodeId: "n2", type: "fixes", weight: 0.9 },
    { id: "e2", sourceNodeId: "n1", targetNodeId: "n2", type: "related_to", weight: 0.4 },
    { id: "e3", sourceNodeId: "n1", targetNodeId: "n3", type: "related_to", weight: 0.4 }
  ];
  // pageNodes = [n1, n2] -> 2 unique nodes
  // globalDeg(n1) = 3 -> 1 + 2*3 = 7
  // globalDeg(n2) = 2 -> 1 + 2*2 = 5
  // formula: 2 + 2 + 1 + 2 + (7 + 5) = 19
  const cost = estimateSubgraphReadCost([n1, n2, n1], edges);

  assert.equal(cost.maxReads, MAX_GRAPH_READS);
  assert.equal(cost.pageNodeCount, 2);
  assert.equal(cost.totalGlobalDegree, 5);
  assert.equal(cost.adjacencyReads, 12);
  assert.equal(cost.estimatedReads, 19);
  assert.equal(cost.wouldTruncate, false);
  assert.equal(cost.headroomReads, MAX_GRAPH_READS - 19);
  assert.equal(cost.hotHubs[0].id, "n1");
  assert.equal(cost.hotHubs[0].globalDeg, 3);
  assert.equal(cost.hotHubs[0].lowWeightHeuristicCount, 2);
  assert.equal(cost.hotHubs[0].strongEdgeCount, 1);

  const tightCost = estimateSubgraphReadCost([n1, n2], edges, { maxReads: 18 });
  assert.equal(tightCost.wouldTruncate, true);
  assert.equal(tightCost.headroomReads, -1);
});

test("compactRedundantEdges (dryRun: true) respects minDegree >= 2, never orphans nodes, and never mutates mock KV", async () => {
  const nodes = [
    { id: "hub", name: "AgentMemory", type: "project" },
    { id: "safeNeighbor", name: "SmartRouter", type: "component" },
    { id: "deg2Neighbor", name: "FragileDeg2", type: "concept" },
    { id: "deg1Neighbor", name: "LeafDeg1", type: "concept" },
    { id: "aux1", name: "Aux1", type: "file" },
    { id: "aux2", name: "Aux2", type: "file" },
    { id: "aux3", name: "Aux3", type: "file" },
    { id: "weakOnlyHub", name: "WeakHubDeg5", type: "concept" }
  ];

  const edges = [
    // Hub strong + safe removable edges to safeNeighbor (safeNeighbor has deg=3 -> can drop 1, NOT 2)
    { id: "e-strong", sourceNodeId: "hub", targetNodeId: "safeNeighbor", type: "fixes", weight: 0.9 },
    { id: "e-safe-1", sourceNodeId: "hub", targetNodeId: "safeNeighbor", type: "related_to", weight: 0.4 },
    { id: "e-safe-2", sourceNodeId: "hub", targetNodeId: "safeNeighbor", type: "related_to", weight: 0.35 },
    // deg2Neighbor has degree 2 -> removing e-deg2 would drop it to 1 (< MIN_SAFE_DEGREE=2)
    { id: "e-deg2-a", sourceNodeId: "hub", targetNodeId: "deg2Neighbor", type: "related_to", weight: 0.4 },
    { id: "e-deg2-b", sourceNodeId: "deg2Neighbor", targetNodeId: "aux1", type: "imports", weight: 0.9 },
    // deg1Neighbor has degree 1 -> must NEVER be orphaned
    { id: "e-deg1", sourceNodeId: "hub", targetNodeId: "deg1Neighbor", type: "related_to", weight: 0.4 },
    // Extra edges so aux1, aux2, aux3 stay >= 2 and hub >= 6
    { id: "e-hub-aux1", sourceNodeId: "hub", targetNodeId: "aux1", type: "depends_on", weight: 0.85 },
    { id: "e-hub-aux2", sourceNodeId: "hub", targetNodeId: "aux2", type: "related_to", weight: 0.4 },
    { id: "e-aux2-aux3", sourceNodeId: "aux2", targetNodeId: "aux3", type: "uses", weight: 0.9 },
    { id: "e-hub-aux3", sourceNodeId: "hub", targetNodeId: "aux3", type: "related_to", weight: 0.4 },
    // weakOnlyHub has degree 4 (< 6) and NO strong edges -> its related_to edges should not qualify on weakOnlyHub alone,
    // wait: aux1/aux2/aux3 DO have strong edges, so test weakOnlyHub with two weak-only peers of degree 3
    { id: "e-weak-a", sourceNodeId: "weakOnlyHub", targetNodeId: "weakPeerA", type: "related_to", weight: 0.4 },
    { id: "e-weak-b", sourceNodeId: "weakOnlyHub", targetNodeId: "weakPeerB", type: "related_to", weight: 0.4 },
    { id: "e-weak-c", sourceNodeId: "weakOnlyHub", targetNodeId: "weakPeerC", type: "related_to", weight: 0.4 }
  ];

  // Add weakPeer nodes with deg=2 (only weak edges)
  nodes.push(
    { id: "weakPeerA", name: "WeakPeerA", type: "concept" },
    { id: "weakPeerB", name: "WeakPeerB", type: "concept" },
    { id: "weakPeerC", name: "WeakPeerC", type: "concept" }
  );
  edges.push(
    { id: "e-wp-ab", sourceNodeId: "weakPeerA", targetNodeId: "weakPeerB", type: "related_to", weight: 0.4 },
    { id: "e-wp-bc", sourceNodeId: "weakPeerB", targetNodeId: "weakPeerC", type: "related_to", weight: 0.4 },
    { id: "e-wp-ca", sourceNodeId: "weakPeerC", targetNodeId: "weakPeerA", type: "related_to", weight: 0.4 }
  );

  const engine = createMockEngine({ nodes, edges });
  const pageNodes = [nodes[0], nodes[1], nodes[2], nodes[3], nodes[7]];

  const result = await compactRedundantEdges(
    { engine, pageNodes },
    { dryRun: true, targetMaxReads: 10, limit: 50, minDegree: 1 } // minDegree: 1 should clamp to MIN_SAFE_DEGREE (2)
  );

  assert.equal(result.status, "dry_run");
  assert.equal(result.dryRun, true);
  assert.equal(result.minDegree, MIN_SAFE_DEGREE);
  assert.equal(result.compactedCount, 0);
  assert.equal(result.graveyardEntriesWritten, 0);

  // Zero KV mutations in dryRun mode
  assert.equal(engine.calls.kvSet.length, 0);
  assert.equal(engine.calls.kvDelete.length, 0);
  assert.equal(engine.calls.applyRetrievalRecord.length, 0);

  const plannedIds = new Set(result.plannedEdges.map((e) => e.edgeId));
  // Must NEVER compact strong edges, deg1 leaf edges, deg2 neighbor edges, or weak-only deg<6 clusters
  assert.equal(plannedIds.has("e-strong"), false);
  assert.equal(plannedIds.has("e-deg1"), false);
  assert.equal(plannedIds.has("e-deg2-a"), false);
  assert.equal(plannedIds.has("e-weak-a"), false);
  assert.equal(plannedIds.has("e-weak-b"), false);
  assert.equal(plannedIds.has("e-weak-c"), false);

  // At most one of e-safe-1 / e-safe-2 can be removed so safeNeighbor never falls below degree 2
  const safePairSelected = Number(plannedIds.has("e-safe-1")) + Number(plannedIds.has("e-safe-2"));
  assert.equal(safePairSelected, 1);

  // Verify global post-compaction degree invariant: no node that started >= 2 drops below 2, and deg1 stays 1
  const remainingEdges = edges.filter((e) => !plannedIds.has(e.id));
  const afterCost = estimateSubgraphReadCost(pageNodes, remainingEdges);
  assert.equal(afterCost.estimatedReads, result.estimatedReadsAfter);
  assert.ok(afterCost.estimatedReads < result.estimatedReadsBefore);
  for (const planned of result.plannedEdges) {
    assert.ok(planned.sourceDegAfter >= MIN_SAFE_DEGREE);
    assert.ok(planned.targetDegAfter >= MIN_SAFE_DEGREE);
  }
});

test("runBudgetSimulation and compactRedundantEdges (dryRun: false) work cleanly against mock KV and temp graveyard", async () => {
  const nodes = [
    { id: "h", name: "Hub", type: "project" },
    { id: "a", name: "NodeA", type: "file" },
    { id: "b", name: "NodeB", type: "file" },
    { id: "c", name: "NodeC", type: "file" }
  ];
  // Every node has degree >= 3 with a strong edge and a low-weight related_to edge
  const edges = [
    { id: "s1", sourceNodeId: "h", targetNodeId: "a", type: "imports", weight: 0.9 },
    { id: "s2", sourceNodeId: "h", targetNodeId: "b", type: "depends_on", weight: 0.9 },
    { id: "s3", sourceNodeId: "a", targetNodeId: "c", type: "uses", weight: 0.9 },
    { id: "s4", sourceNodeId: "b", targetNodeId: "c", type: "modifies", weight: 0.9 },
    { id: "w1", sourceNodeId: "h", targetNodeId: "a", type: "related_to", weight: 0.4 },
    { id: "w2", sourceNodeId: "h", targetNodeId: "b", type: "related_to", weight: 0.4 },
    { id: "w3", sourceNodeId: "h", targetNodeId: "c", type: "related_to", weight: 0.4 }
  ];

  const engine = createMockEngine({ nodes, edges });
  const sim = await runBudgetSimulation(
    {
      engine,
      queryGraph: async () => ({
        nodes,
        edges,
        totalNodes: nodes.length,
        totalEdges: edges.length,
        truncated: true
      })
    },
    { targetMaxReads: 30, limit: 10 }
  );

  assert.equal(sim.status, "simulated");
  assert.equal(sim.truncated, true);
  assert.ok(sim.candidateCount >= 1);
  assert.ok(sim.candidates.every((c) => c.type === "related_to" && c.weight <= 0.45));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-compactor-test-"));
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  let rebuilt = false;

  try {
    const compacted = await compactRedundantEdges(
      {
        engine,
        pageNodes: nodes,
        graveyardPath,
        rebuildSnapshot: async () => {
          rebuilt = true;
        }
      },
      { dryRun: false, targetMaxReads: 30, limit: 10, graveyardPath }
    );

    assert.equal(compacted.status, "compacted");
    assert.equal(compacted.dryRun, false);
    assert.equal(compacted.snapshotRebuilt, true);
    assert.equal(rebuilt, true);
    assert.ok(compacted.compactedCount >= 1);
    assert.equal(compacted.graveyardEntriesWritten, compacted.compactedCount);

    const lines = fs.readFileSync(graveyardPath, "utf8").trim().split("\n");
    assert.equal(lines.length, compacted.compactedCount);
    const firstRecord = JSON.parse(lines[0]);
    assert.equal(firstRecord.reason, "edge_compacted_budget");
    assert.equal(firstRecord.kind, "edge");
    assert.equal(engine.calls.applyRetrievalRecord.length, compacted.compactedCount);

    // Compact output & skipSnapshot option check
    rebuilt = false;
    const secondPass = await compactRedundantEdges(
      {
        engine,
        pageNodes: nodes,
        graveyardPath,
        rebuildSnapshot: async () => {
          rebuilt = true;
        }
      },
      { dryRun: false, targetMaxReads: 1, limit: 10, graveyardPath, skipSnapshot: true, compact: true }
    );
    assert.equal(secondPass.snapshotRebuilt, false);
    assert.equal(rebuilt, false);
    if (secondPass.compactedCount > 0) {
      assert.equal("hotHubsBefore" in secondPass, false);
      assert.equal("reason" in secondPass.compactedEdges[0], false);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.3 global compaction (--global) compacts redundant edges outside pageNodes while keeping minDegree >= 2", async () => {
  const nodes = [
    { id: "page_hub", name: "PageHub", type: "project", createdAt: "2026-11-24T00:00:00Z" },
    { id: "page_leaf", name: "PageLeaf", type: "file", createdAt: "2026-11-24T00:00:00Z" },
    { id: "old_hub", name: "OldHub", type: "project", createdAt: "2026-11-01T00:00:00Z" },
    { id: "old_a", name: "OldA", type: "concept", createdAt: "2026-11-01T00:00:00Z" },
    { id: "old_b", name: "OldB", type: "concept", createdAt: "2026-11-01T00:00:00Z" },
    { id: "old_c", name: "OldC", type: "concept", createdAt: "2026-11-01T00:00:00Z" }
  ];
  const edges = [
    { id: "ep1", sourceNodeId: "page_hub", targetNodeId: "page_leaf", type: "uses", weight: 0.9 },
    // Old cluster completely outside pageNodes: every node has strong edges >= 2 plus redundant related_to edges
    { id: "eo_s1", sourceNodeId: "old_hub", targetNodeId: "old_a", type: "uses", weight: 0.9 },
    { id: "eo_s2", sourceNodeId: "old_hub", targetNodeId: "old_b", type: "depends_on", weight: 0.9 },
    { id: "eo_s3", sourceNodeId: "old_hub", targetNodeId: "old_c", type: "imports", weight: 0.9 },
    { id: "eo_s4", sourceNodeId: "old_a", targetNodeId: "old_b", type: "fixes", weight: 0.9 },
    { id: "eo_s5", sourceNodeId: "old_b", targetNodeId: "old_c", type: "modifies", weight: 0.9 },
    { id: "eo_s6", sourceNodeId: "old_a", targetNodeId: "old_c", type: "uses", weight: 0.9 },
    { id: "eo_w1", sourceNodeId: "old_hub", targetNodeId: "old_a", type: "related_to", weight: 0.4 },
    { id: "eo_w2", sourceNodeId: "old_hub", targetNodeId: "old_b", type: "related_to", weight: 0.4 }
  ];

  const engine = createMockEngine({ nodes, edges });
  const pageNodes = [nodes[0], nodes[1]];

  const pageOnly = await runBudgetSimulation({ engine, pageNodes }, { global: false, targetMaxReads: 10 });
  assert.equal(pageOnly.scope, "page");
  assert.equal(pageOnly.candidateCount, 0);

  const globalSim = await runBudgetSimulation({ engine, pageNodes }, { global: true, targetMaxReads: 10 });
  assert.equal(globalSim.scope, "global");
  assert.equal(globalSim.candidateCount, 2);
  assert.equal(globalSim.estimatedKvRecordsFreed, 18);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agm-global-compact-"));
  const graveyardPath = path.join(tmpDir, "graveyard.jsonl");
  try {
    const applied = await compactRedundantEdges(
      { engine, pageNodes, graveyardPath, rebuildSnapshot: async () => {} },
      { dryRun: false, global: true, limit: 10, targetMaxReads: 10, graveyardPath, skipSnapshot: true }
    );
    assert.equal(applied.status, "compacted");
    assert.equal(applied.scope, "global");
    assert.equal(applied.compactedCount, 2);
    assert.equal(applied.estimatedKvRecordsFreed, 18);
    assert.ok(applied.compactedEdges.every((c) => ["eo_w1", "eo_w2"].includes(c.edgeId)));
    assert.equal(await engine.kvGet("mem:graph:edges", "ep1") !== null, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.5.4 runBudgetSimulation passes overview: false, avoids snapshot top-hub budget distortion, and clears snapshotStale on rebuild", async () => {
  const nodes = [
    { id: "old_hub", name: "OldSuperHub", type: "project", createdAt: "2026-10-01T00:00:00Z" },
    { id: "old_a", name: "OldA", type: "concept", createdAt: "2026-10-01T00:00:00Z" },
    { id: "old_b", name: "OldB", type: "concept", createdAt: "2026-10-01T00:00:00Z" },
    { id: "new_leaf", name: "NewLeaf", type: "concept", createdAt: "2026-12-21T00:00:00Z" }
  ];
  const edges = [
    { id: "e1", sourceNodeId: "old_hub", targetNodeId: "old_a", type: "related_to", weight: 0.4 },
    { id: "e2", sourceNodeId: "old_hub", targetNodeId: "old_b", type: "related_to", weight: 0.4 },
    { id: "e3", sourceNodeId: "old_a", targetNodeId: "old_b", type: "uses", weight: 0.9 },
    { id: "e4", sourceNodeId: "new_leaf", targetNodeId: "old_a", type: "uses", weight: 0.9 }
  ];
  const engine = createMockEngine({
    nodes,
    edges,
    control: { status: "ready", revision: 7, snapshotStale: true, nodes: nodes.length, edges: edges.length }
  });

  // 1. Verify queryGraph receives { overview: false }
  let seenOpts = null;
  const simInventory = await runBudgetSimulation(
    {
      engine,
      secret: "s",
      queryGraph: async (_s, _lim, opts) => {
        seenOpts = opts;
        return {
          data: { fromSnapshot: false, truncated: false, totalNodes: 4, totalEdges: 4 },
          nodes: [nodes[3]],
          edges: []
        };
      }
    },
    { queryLimit: 1, targetMaxReads: 3750 }
  );
  assert.deepEqual(seenOpts, { overview: false });
  assert.equal(simInventory.fromSnapshot, false);
  assert.equal(simInventory.pageNodesCount, 1);
  assert.equal(simInventory.hotHubs[0]?.id, "new_leaf");

  // 2. Defensive guard: if a wrapper ignores overview:false and still returns fromSnapshot:true,
  // fallback to LIFO inventory page rather than treating snapshot super-hubs as GraphIndexReader pageNodes
  const simFallback = await runBudgetSimulation(
    {
      engine,
      secret: "s",
      queryGraph: async () => ({
        data: { fromSnapshot: true, truncated: true, totalNodes: 4, totalEdges: 4 },
        nodes: [nodes[0]], // old_hub from snapshot
        edges: []
      })
    },
    { queryLimit: 1, targetMaxReads: 3750 }
  );
  assert.equal(simFallback.fromSnapshot, true);
  assert.equal(simFallback.hotHubs[0]?.id, "new_leaf", "must fall back to newest LIFO node, not snapshot hub");

  // 3. clearSnapshotStaleControl + triggerSnapshotRebuild clears snapshotStale & bumps revision
  let rebuilt = false;
  const ok = await triggerSnapshotRebuild({
    engine,
    secret: "s",
    rebuildSnapshot: async () => {
      rebuilt = true;
    }
  });
  assert.equal(ok, true);
  assert.equal(rebuilt, true);
  const ctrlAfter = await engine.kvGet("mem:graph:retrieval-control", "current");
  assert.equal("snapshotStale" in ctrlAfter, false);
  assert.equal(ctrlAfter.revision, 8);

  // Must not clear when pending or batchPending is active
  await engine.kvSet("mem:graph:retrieval-control", "current", {
    status: "ready",
    revision: 9,
    snapshotStale: true,
    batchPending: true
  });
  assert.equal(await clearSnapshotStaleControl(engine), false);
  assert.equal((await engine.kvGet("mem:graph:retrieval-control", "current")).snapshotStale, true);
});

test("v4.5.4 buildGraphSnapshotPayload & rebuildSnapshotFromKv recover from daemon 6000ms timeout / >25k ceiling", async () => {
  const nodes = [
    { id: "hub", name: "Hub", type: "project" },
    { id: "a", name: "Alpha", type: "concept" },
    { id: "b", name: "Beta", type: "concept" },
    { id: "stale_n", name: "Stale", type: "concept", stale: true }
  ];
  const edges = [
    { id: "e1", sourceNodeId: "hub", targetNodeId: "a", type: "uses", weight: 0.9, isLatest: true },
    { id: "e2", sourceNodeId: "hub", targetNodeId: "b", type: "uses", weight: 0.9, isLatest: true },
    { id: "e_self", sourceNodeId: "hub", targetNodeId: "hub", type: "uses", weight: 0.9, isLatest: true },
    { id: "e_old", sourceNodeId: "a", targetNodeId: "b", type: "uses", weight: 0.9, isLatest: false },
    { id: "e_dangling", sourceNodeId: "hub", targetNodeId: "stale_n", type: "related_to", weight: 0.4, isLatest: true }
  ];
  const control = {
    status: "ready",
    revision: 12,
    snapshotStale: true,
    nodes: 3,
    edges: 2,
    nodesByType: { project: 1, concept: 2 },
    edgesByType: { uses: 2 }
  };

  const payload = buildGraphSnapshotPayload(nodes, edges, { control, topLimit: 2 });
  assert.equal(payload.version, 1);
  assert.equal(payload.dirty, false);
  assert.equal(payload.selfLinksExcluded, true);
  assert.equal(payload.stats.totalNodes, 3);
  assert.equal(payload.stats.totalEdges, 2);
  assert.equal(payload.topNodes.length, 2);
  assert.equal(payload.topNodes[0].id, "hub");
  assert.equal(payload.topDegrees.hub, 2);
  assert.equal(payload.topEdges.length, 1);
  assert.equal(payload.topEdges[0].id, "e1");

  // Simulate daemon HTTP returning HTTP 200 with { success: false, error: "exceeded 6000ms budget" }
  const engine = createMockEngine({ nodes, edges, control });
  const okHttp = await triggerSnapshotRebuild({
    engine,
    secret: "s",
    baseUrl: "http://mock.local",
    fetch: async () => ({
      ok: true,
      async json() {
        return { success: false, error: "graph-snapshot-rebuild enumeration: exceeded 6000ms budget" };
      }
    })
  });
  assert.equal(okHttp, true);
  const storedSnap = await engine.kvGet("mem:graph:snapshot", "current");
  assert.equal(storedSnap.version, 1);
  assert.equal(storedSnap.dirty, false);
  assert.equal(storedSnap.selfLinksExcluded, true);
  assert.equal(storedSnap.stats.totalNodes, 3);
  assert.equal(storedSnap.stats.totalEdges, 2);
  assert.equal(storedSnap.topNodes.length, 3);
  assert.equal(storedSnap.topEdges.length, 2);
  const ctrlAfter = await engine.kvGet("mem:graph:retrieval-control", "current");
  assert.equal("snapshotStale" in ctrlAfter, false);
  assert.equal(ctrlAfter.revision, 13);

  // Direct rebuildSnapshotFromKv check
  const direct = await rebuildSnapshotFromKv(engine, { topLimit: 2 });
  assert.equal(direct.success, true);
  assert.equal(direct.source, "kv_fallback");
  assert.equal(direct.topNodes, 2);
  assert.equal(direct.maxTopDegree, 2);
});
