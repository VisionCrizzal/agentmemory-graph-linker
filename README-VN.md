# AgentMemory Knowledge Graph Linker, Semantic Planner, Edge Compactor & Smart AI Router (v4.7.1 — Break of Dawn)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Companion for AgentMemory](https://img.shields.io/badge/Companion%20For-rohitg00%2Fagentmemory-blue.svg)](https://github.com/rohitg00/agentmemory)

🌐 **Language / Ngôn ngữ:** [🇬🇧 English](./README.md) | **🇻🇳 Tiếng Việt**

> [!IMPORTANT]
> **Yêu cầu hệ sinh thái / Điều kiện tiên quyết:**
> Bộ công cụ này là skill bổ trợ thiết kế đặc thù cho dự án mã nguồn mở **[AgentMemory (`rohitg00/agentmemory`)](https://github.com/rohitg00/agentmemory)**.
> Skill tương tác trực tiếp với daemon `@agentmemory/agentmemory` (`0.9.35–0.9.41`, `iii 0.25.1`), kết nối WebSocket (`ws://127.0.0.1:49134`) và đồ thị tri thức (`http://localhost:3113/#graph`). Máy cần cài đặt và chạy [AgentMemory](https://github.com/rohitg00/agentmemory) trước khi sử dụng.

Bộ công cụ **Hybrid Neuro-Symbolic Antigravity Skill (`agentmemory-graph-linker` v4.7.1 — "Break of Dawn")** kèm **Task-Aware Smart AI Router (v4.5)** tối ưu cho **Gemini Helium & Gemini 4 Hydrogen** trên `@agentmemory/agentmemory@0.9.35–0.9.41` (64-shard nén gọn `schema: 5` + tương thích ngược `schema: 2/3/4`): tương thích trọn vẹn `0.9.41` (scope nguồn gốc `mem:graph:sources`, vá đủ 11 anchor mới gồm `GRAPH_OVERVIEW_BYTES`, `parseTemporalBlock`, `isGraphAutoExtractEnabled()` và `extractBatch`/`extractAll`), tích hợp tự dọn node nháp/ảo giác (`--prune`) ngay trong `--maintain` trước `beautify`, chốt chặn gộp sai URL `https?://` và thư mục con tương đối, tự thu hồi `mem:graph:index-manifest` tồn dư trong `--reclaim-dead`, tự retry vượt nhịp `pending` thoáng qua, nâng cấp **Smart Router v4.5**, bảng tóm tắt Trước → Sau `deltaSummary`, kiểm tra khớp bộ đếm inventory (`inventoryCountMatch`) & số phiên `mem:graph:coverage`, cùng bảo vệ chống xung đột ghi 3 lớp.

---

## ✨ Tính năng nổi bật (v4.7.1 — Break of Dawn)

1. **Chu Trình Bảo Trì Khép Kín (`--maintain`) & Cổng Kiểm Định Trung Thực (`--verify-json [--strict]`)**:
   - `--maintain [--dry-run] [--compact-graveyard --graveyard-days N] [--target-reads 3750] [--force-view-links] [--full]` chạy quy trình có khóa an toàn: vá `dist` -> khóa tạm -> chờ tĩnh & kiểm tra khớp đếm inventory (`waitForGraphIndexQuiescence`) -> `--dedup` -> `--clean-self-loops` (`removeSelfLoopEdges`) -> gộp `--auto-safe` -> tự dọn node nháp/ảo giác (`--prune`, không đụng node cũ hợp lệ) -> `runBeautify` có chọn lọc (chỉ chạy khi còn node `globalDeg === 0` trừ khi truyền `--force-view-links`) -> nén cạnh nếu vượt ngân sách -> `--reclaim-dead` (gồm cả dọn `mem:graph:index-manifest` cũ khi migration đã `"ready"`) -> nén Cold Graveyard -> nhả khóa trong `finally` -> `--verify-json --strict`, kèm bảng tóm tắt Trước → Sau `deltaSummary`.
   - `--verify-json [--strict]` tự retry hấp thụ nhịp `control.pending` thoáng qua (`fetchGraphIndexWithRetry` / `queryGraph`), tách riêng `trulyIsolatedViewCount` với `viewOnlyUnlinkedCount`, kiểm tra thêm `selfLoopCount === 0` (`checks.noSelfLoops`) và `inventoryCountMatch !== false` (`checks.inventoryConsistent`), hiển thị `coverageSessionsCount`, tách bạch tổng quan `fromSnapshot: true` với ngân sách đọc trang inventory (`overview: false`), xuất JSON (`status: "verified" | "failed"`, `version: "4.7.1"`) và đạt chuẩn khi mọi bất biến & ngân sách đọc (`4096`) hợp lệ.
2. **Mô Phỏng Ngân Sách Đọc & Nén Cạnh Trang/Toàn Cục (`--simulate-budget` & `--compact-edges [--global]`)**:
   - Tính toán chi phí đọc KV theo giới hạn `maxReads: 4096` (`8MB`), hỗ trợ `--global` để mô phỏng và dọn các cạnh heuristic `related_to` (`weight <= 0.45`) dư thừa trên các hub cũ ngoài trang top-500 vào `graveyard.jsonl` (`estimatedKvRecordsFreed`, mặc định dry-run; truyền `--apply` để thực thi).
   - Bảo vệ tuyệt đối `minDegree >= 2` và giữ nguyên các cạnh ngữ nghĩa mạnh (`fixes`, `depends_on`, `imports`, `modifies`, `uses` hoặc `weight >= 0.8`).
3. **Định Tuyến 64-Shard Schema 5 Nén Gọn, Thu Hồi Tombstone KV, Fallback Vượt Khung `64 MiB` & Gzip Thùng Rác Lạnh (`--reclaim-dead`, `--graveyard-compact`, `--restore`)**:
   - Hỗ trợ đầy đủ `@agentmemory/agentmemory@0.9.35` **schema 5** (digest `base64url` 22 ký tự, tiền tố `keyPrefix` 10 ký tự `:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`, danh sách posting nội tuyến `<= 32` ID / `<= 4096` byte tràn sang linked list, tự tính `storedPostings` không lưu `.postings` thừa trên record, và phân shard modulo 64 qua `SHORT_DIGEST_ALPHABET` trên `mem:graph:retrieval-data:shard:00..3f`), đồng thời giữ tương thích ngược hoàn toàn với schema 4, schema 3 và schema 2.
   - Xóa hẳn `record:*` và `root:*` rỗng (trừ `nodes`/`edges`/`historyEdges`) bằng `kvDelete` thay vì ghi đè tombstone `{ row: null, postings: [] }`; `--reclaim-dead` dùng `resolveRetrievalDataBinPaths` quét toàn bộ 64 file `.bin` shard (hoặc `.bin` cũ) để thu hồi sạch tombstone, root rỗng, `node-degree`/`name-index`/`edge-key` mồ côi và các trang `mem:graph:index-manifest` cũ sau khi migration xong mà không kích hoạt lỗi `payload_too_large` từ `state::list_keys`.
   - `listScopeWithFallback` tự chia chunk `state::get` khi vượt `64 MiB`; `applySemanticMergePlan` xóa đúng khóa tổ hợp `["adjacency", id]` & `["mem:graph:name-index", ...]` trong `mem:graph:membership`.
   - `--graveyard-compact [--days N]` nén log cũ trong `~/.agentmemory/graveyard.jsonl` thành `.jsonl.gz` theo tháng; `--restore` hỗ trợ khôi phục `kind: "edge"` và `--from-archive`.
4. **Chốt Chặn Ngữ Nghĩa An Toàn Cho Helium & Đồ Thị Bi-Temporal (`--suggest-merges`, `--merge-plan`, `--suggest-links`, `--apply-temporal`)**:
   - `--suggest-merges` tự lọc bỏ cặp lệch basename tệp, khác gốc đường dẫn/URL `https?://`/thư mục con tương đối, hoặc lệch số phiên bản mặc định (truyền `--include-noisy` nếu muốn xem lại) và loại `function`/`file`/`library` khỏi `plural_singular_safe`; `--merge-plan` kiểm tra `evaluateMergeSafetyGuard` (chặn `disjoint_file_basenames_blocked`, `conflicting_path_roots_blocked`, `numeric_version_mismatch_blocked` trừ khi có `--force`), giới hạn `node.aliases <= 10` và `sourceObservationIds <= 24`.
   - `--suggest-links` gom node rời rạc / ít cạnh kèm trích đoạn `mem:obs:*`; `--apply-temporal` chỉ cho phép nối các node đã tồn tại (`existingOnly: true`, chống model bịa node ảo trừ khi truyền `--allow-new-nodes`) và ghi nhận siêu dữ liệu thời gian (`tvalid`, `tvalidEnd`, `isLatest`, `supersededBy`).
5. **12-Tier Task-Aware Smart AI Router v4.5 (`router/smart-router.mjs`)**:
   - Tách luồng nhanh `<observation>` (`gemini-3.1-flash-lite-preview`, `gemini-flash-lite-latest`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`, `gemma-4-26b-a4b-it`, `gemma-4-31b-it`, ...) khỏi luồng chính xác `<summary>` / `<entities>` / `<temporal_graph>` (`gemini-4-hydrogen`, `gemini-3-flash-preview`, `gemini-3.8-flash`, `gemini-flash-latest`, `openai/gpt-oss-120b`, ...).
   - Giới hạn `8.500` ký tự cho Groq (`413`), giảm timeout Gemma 4 & Gemini 3.1 Flash Lite còn `14s`, áp dụng exponential backoff (`1m -> 3m -> 5m`) khi lỗi `503`/timeout liên tiếp, tự lọc cạnh self-loop & đường dẫn `brain/<uuid>/scratch`, nén log lỗi gọn 1 dòng, hỗ trợ `<temporal_graph>` + `<relationships/>`, và đọc `maintenance.lock` 2 đường dẫn.
6. **Tự Vá Runtime, Tối Ưu RAM `iii-engine` & Đọc Log Lọc Nhiễu OTel (`--optimize-ram`, `--heal`, `--logs`)**:
   - `applyDistContentPatches` vá đủ 11 điểm runtime (`maxReads: 4096`, giải mã XML trong `parseAttrs` & `parseTemporalGraphXml`, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, giới hạn `obsIds.slice(-32)` ở `mem::graph-extract` audit, khóa 2 đường dẫn `maintenance.lock` ở `mem::graph-extract` & `event::session::stopped`, và chốt chặn `maintenance.lock` ngay trong vòng batch `extractBatch` / `extractAll` ngăn daemon ghi song song lúc bảo trì).
   - `--logs` / `--heal` lọc nhiễu OTel ở `engine.log`, theo dõi thêm `agentmemory-watcher.error.log`, phát hiện `payload_too_large`, `404`, `413`, `router_upstream_503`, `router_timeout_storm`, `router_extractive_fallback_storm` qua con trỏ `~/.agentmemory/.log-heal-cursor.json` và không tự resume nhầm khi index chỉ tạm `pending`.

---

## 📂 Cấu trúc thư mục

```text
agentmemory-graph-linker/
├── LICENSE                                        # Giấy phép mã nguồn mở MIT
├── README.md                                      # Tài liệu tiếng Anh (Mặc định)
├── README-VN.md                                   # Tài liệu tiếng Việt
├── install.sh                                     # Script cài đặt tự động & vá hệ thống v4.7.1 (hỗ trợ --no-restart)
├── skill/
│   └── agentmemory-graph-linker/
│       ├── SKILL.md                               # Skill 2-Rail cho Gemini Helium & Hydrogen (v4.7.1)
│       ├── REFERENCE.md                           # Chi tiết ngân sách 4096, 5 tầng KV, schema 5/3/2, guardrail & changelog
│       └── scripts/
│           ├── graph-linker.mjs                   # CLI thực thi, --maintain, --clean-self-loops & verify gate (v4.7.1)
│           ├── edge-compactor.mjs                 # Mô phỏng ngân sách đọc & nén cạnh trang/toàn cục an toàn
│           └── semantic-planner.mjs               # Chấm điểm đồng nghĩa có chốt chặn, gộp alias & bi-temporal (v4.7.1)
├── router/
│   ├── smart-router.mjs                           # 12-Tier Task-Aware Smart AI Router v4.5 (đọc key từ ~/.agentmemory/.env)
│   └── com.agentmemory.smartrouter.plist.example  # Mẫu LaunchAgent tự chạy ngầm trên macOS
└── tests/
    ├── edge-compactor.test.mjs                    # Bộ test node:test cho mô phỏng ngân sách & nén cạnh
    ├── graph-linker.test.mjs                      # Bộ test node:test cho schema 5/4/3/2, vá dist, reclaim & CLI
    ├── semantic-planner.test.mjs                  # Bộ test node:test cho synonym scoring & gộp giới hạn
    └── smart-router.test.mjs                      # Bộ test node:test cho tiering, cooldowns, temporal XML & fallback
```

---

## 🚀 Cài đặt nhanh (1 lệnh)

```bash
git clone https://github.com/VisionCrizzal/agentmemory-graph-linker.git
cd agentmemory-graph-linker
bash install.sh
```

---

## 🛠️ Cách sử dụng

```bash
SCRIPT=~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs

# 1. Kiểm tra trạng thái đồ thị, các bất biến nền, hoặc chạy bảo trì khép kín 1 lệnh
node "$SCRIPT" --status
node "$SCRIPT" --verify-json [--strict]
node "$SCRIPT" --maintain [--target-reads N] [--limit N] [--compact-graveyard] [--graveyard-days N] [--no-auto-safe] [--no-strict] [--force-view-links] [--full] [--dry-run] [--quiet] [--minify]

# 2. Trích xuất ứng viên rút gọn & mô phỏng ngân sách (theo trang hoặc toàn cục --global)
node "$SCRIPT" --audit [--days 14]
node "$SCRIPT" --simulate-budget [--limit N] [--target-reads N] [--query-limit N] [--global]
node "$SCRIPT" --suggest-merges [--limit N] [--min-score S] [--same-type-only] [--auto-safe] [--clusters-only] [--include-noisy] [--full] [--minify]
node "$SCRIPT" --suggest-links [--limit N] [--pair-mode] [--full] [--minify]

# 3. Thực thi nguyên tử trên 5 tầng KV + pipeline gộp 1 lệnh
node "$SCRIPT" --lock "Manual refactoring"
node "$SCRIPT" --dedup [--auto-safe]
node "$SCRIPT" --clean-self-loops [--dry-run] [--quiet] [--json]
node "$SCRIPT" --merge-plan '<json_or_file>' [--auto-safe] [--force] [--dry-run]
node "$SCRIPT" --prune [--days 14] [--include-stale] [--include-hallucinations] [--no-hallucinations]
node "$SCRIPT" --apply-temporal '<json_or_file>' [--allow-new-nodes] [--dry-run]
node "$SCRIPT" --compact-edges [--apply] [--global] [--target-reads N] [--limit N] [--query-limit N] [--full]
node "$SCRIPT" --apply-and-compact ['<json_or_file>'] [--merges '<json_or_file>'] [--links '<json_or_file>'] [--auto-safe] [--force] [--allow-new-nodes] [--target-reads N] [--limit N] [--dry-run] [--strict]
node "$SCRIPT" --unlock

# 4. Đổi tên, nén/khôi phục Thùng Rác Lạnh, thu hồi tombstone KV & xóa node chỉ định
node "$SCRIPT" --rename "Tên Cũ hoặc gn_id" "Tên Mới Chuẩn" [--type <new_type>]
node "$SCRIPT" --restore --list [--from-archive]
node "$SCRIPT" --restore --last [--from-archive]
node "$SCRIPT" --restore "Tên Node hoặc gn_id hoặc ge_id" [--from-archive]
node "$SCRIPT" --graveyard-compact [--days 14] [--dry-run]
node "$SCRIPT" --reclaim-dead [--dry-run]
node "$SCRIPT" --rebuild-snapshot [--force-kv] [--quiet] [--json]
node "$SCRIPT" --delete "Tên Node 1" "gn_id_2"

# 5. Fallback liên kết 0 token, tối ưu RAM & bảo trì hệ thống/log
node "$SCRIPT" --beautify [--force-view-links] [--quiet] [--json]
node "$SCRIPT" --auto
node "$SCRIPT" --dump
node "$SCRIPT" --apply /path/to/links.json
node "$SCRIPT" --optimize-ram
node "$SCRIPT" --heal                              # alias: --drain
node "$SCRIPT" --logs [--reset-cursor]
node "$SCRIPT" --help                              # hoặc -h

# 6. Cổng kiểm định bắt buộc sau khi chỉnh sửa đồ thị
node "$SCRIPT" --verify-json --strict
```

---

## 📋 Changelog (Lịch sử phiên bản)

- **v4.7.1 — "Break of Dawn" (2027-01-01)**:
  - **Tương thích trọn vẹn `@agentmemory/agentmemory@0.9.41` (`mem:graph:sources` + cập nhật 11 anchor vá `dist`)**: Bổ sung scope nguồn gốc mới `mem:graph:sources` của `0.9.41` vào `GRAPH_SCOPES` / `isGraphScope`; cập nhật `applyDistContentPatches` cho toàn bộ chữ ký mới của `0.9.41` đồng thời giữ tương thích ngược `0.9.35–0.9.40` (`maxReads: 4096` với `GRAPH_OVERVIEW_BYTES`, tự nhận diện `decodeXmlText` gốc trong `parseAttrs`, giải mã XML cho `parseTemporalBlock`, chặn `brain/<uuid>/scratch` & lọc orphan ở wrapper `extractGraphHeuristics`, chữ ký 5 tham số `llmPass`, giới hạn `recordAudit` giữ nguyên `nodesRejected`, bọc khóa `event::session::stopped` tôn trọng `isGraphAutoExtractEnabled()` + `nameSession`, và khóa giữa chừng `extractBatch`/`extractAll` có `rejected: {}`); nâng `VERSION` / `PLANNER_VERSION` lên `"4.7.1"`.

- **v4.7.0 (2026-12-26)**:
  - **Tự dọn `--prune` trong `--maintain`, Chốt Chặn Gộp Sai URL/Subpath, Thu Hồi `index-manifest` Rác, Retry Nhịp `pending` & Smart Router v4.5**: Tích hợp `executePrune` (`includeStale: false`, gồm `brain/<uuid>/scratch`) vào `--maintain` ngay trước `beautifyPass1` (báo thêm `prunedScratchCount` & `orphanManifestReclaimed` trong `deltaSummary`); mở rộng `classifyPathRoot`/`hasConflictingPathRoots` chặn gộp nhầm khác URL path/origin và khác thư mục con tương đối; bổ sung dọn `mem:graph:index-manifest` thừa vào `--reclaim-dead` khi `migrationJob.state === "ready"`; bổ sung retry `fetchGraphIndexWithRetry` & `queryGraph` vượt nhịp `control.pending` thoáng qua của `0.9.40` trên `--status`, `--verify-json`, `--heal`, `--logs` (thêm log `agentmemory-watcher.error.log` & cảnh báo bão `503`/timeout/fallback); nâng cấp `smart-router.mjs` lên **v4.5** (đẩy `qwen/qwen3.8-27b` lên trước Gemma 4, timeout `14s` cho Gemma 4 & Flash Lite, exponential backoff `1m -> 3m -> 5m` cho `503`/timeout, lọc self-loop + `brain/<uuid>/scratch`, log lỗi gọn 1 dòng).

- **v4.5.7 (2026-12-24)**:
  - **Tóm tắt Trước → Sau `deltaSummary`, Giám sát Khớp Index & Sửa Thống Kê Nén Graveyard**: Bổ sung `deltaSummary` ngay đầu kết quả `--maintain` (`nodesBefore/After/Delta`, `edgesBefore/After/Delta`, `duplicatesMerged`, `autoSafeMerged`, `selfLoopsRemoved`, `readsAfter/maxReads`, `durationMs`) giúp báo cáo gọn dễ hiểu; bổ sung `inspectIndexIntegrity` đưa `inventoryCountMatch`, `nodesRootDelta`, `edgesRootDelta` và `coverageSessionsCount` vào `--status` & `--verify-json --strict` (`checks.inventoryConsistent`); sửa cách tính `savingsPercent` trong `--graveyard-compact` theo phần chênh lệch tăng thêm (`archiveDeltaBytes`) thay vì cộng dồn file `.jsonl.gz` cũ và bỏ ghi đè archive tháng không đổi; dọn nhánh `--clean-self-loops` bị lặp trong `main()`; nâng `VERSION` / `PLANNER_VERSION` lên `"4.5.7"`.
- **v4.5.6 (2026-12-24)**:
  - **Bảo vệ chống xung đột ghi 3 lớp & cầu chì chống tự ý rebuild index**: Bổ sung mẫu vá `dist` #11 (`extractBatchLockGuard`) chặn `maintenance.lock` ngay trong vòng lặp `extractAll` và trước `persistGraphDelta` của `extractBatch` (phủ cả `mem::graph-extract` lẫn `mem::graph-build` mà không đánh dấu nhầm `mem:graph:coverage`); bổ sung `waitForGraphIndexQuiescence` (đợi 3 mẫu `retrieval-control` ổn định + kiểm tra khớp bộ đếm inventory `nodes`/`edges`) trước khi ghi KV trong `--maintain`, `--dedup`, `--compact-edges --apply`, `--merge-plan`, `--apply-and-compact`; bổ sung kiểm tra xung đột lạc quan `assertControlUnchanged` (`GraphIndexConflictError`) trong `createApplyRetrievalRecord`, `removeSelfLoopEdges` và `compactRedundantEdges` chống ghi đè `retrieval-control` cũ; bổ sung Luật #5 trong `SKILL.md` cấm tuyệt đối tự kích `graph-index migrate` khi chưa được người dùng đồng ý; nâng `VERSION` / `PLANNER_VERSION` lên `"4.5.6"`.
- **v4.5.5 (2026-12-24)**:
  - **Tương thích `@agentmemory/agentmemory@0.9.40` (Cập nhật 5 mẫu vá `dist`, `mem:graph:coverage` & `selfLinksExcluded`)**: Cập nhật 5 anchor trong `applyDistContentPatches` cho `0.9.40` (`parseTemporalGraphXml` qua `answerText`, khóa `mem::graph-extract` nhận `{ observations | sessionId }`, lọc orphan ở `extractBatch` `llmPass`, giới hạn `obsIds.slice(-32)` ở audit `counts.nodes`/`counts.edges`, và bọc khóa `event::session::stopped` tôn trọng `mem:graph:coverage` + giữ nguyên `await nameSession`); thêm `mem:graph:coverage` vào `GRAPH_SCOPES` / `isGraphScope`, gắn `selfLinksExcluded: true` trong `buildGraphSnapshotPayload`, nâng `VERSION` / `PLANNER_VERSION` lên `"4.5.5"` (`53/53` unit test pass).
- **v4.5.4 (2026-12-21)**:
  - **Tương thích `@agentmemory/agentmemory@0.9.39` (Tổng quan Top-500 Snapshot, Dọn cờ `snapshotStale` & Fallback `--rebuild-snapshot`)**: Cập nhật `queryGraph`, `resolveGraphInputs`, `runVerifyJson`, `runMaintainCycle` và `buildSemanticLinkBatch` để đo ngân sách `GraphIndexReader` trên trang inventory (`overview: false`) thay vì nhầm sang 500 hub `fromSnapshot: true` của `0.9.39`; bổ sung `clearSnapshotStaleControl` và cơ chế dự phòng `rebuildSnapshotFromKv` (`--rebuild-snapshot`) chạy ngoài daemon mỗi khi `mem::graph-snapshot-rebuild` vượt ngưỡng timeout `6000ms` hoặc trần `25.000` node, giúp giao diện luôn hiển thị đúng Top 500 kết nối (`fromSnapshot: true`).
  - **Cập nhật mẫu vá `dist` cho `0.9.39` (`applyDistContentPatches`)**: Mở rộng `maxReads4096` vá luôn `const budget = { maxReads: 2048, ... }` và `createGraphIndexReader(kv, ...)` lên `4096` / `8 MiB`; cập nhật mẫu `event::session::stopped` giữ nguyên `await nameSession(kv, data.sessionId);`; nâng `VERSION` / `PLANNER_VERSION` lên `"4.5.4"` (`52/52` unit test pass).
- **v4.5.3 (2026-12-19)**:
  - **Sửa gốc `runBeautify` chống bịa cạnh `uses` `w=0.9` & `pickAnchorForIsolatedNode` (`graph-linker.mjs`)**: Ngừng ép nối các node `viewOnlyUnlinked` (`globalDeg >= 1`) mặc định (`--force-view-links` nếu muốn bật lại), chỉ nối node cô lập thật (`globalDeg === 0`) theo 3 mức ưu tiên (chung `observation` `related_to` `w=0.4` -> trùng từ khóa cùng domain `related_to` `w=0.35` -> anchor domain `related_to` `w=0.35`), không rebuild snapshot thừa khi không có thay đổi.
  - **Tự động dọn Self-Loop (`--clean-self-loops`) & Kiểm định trung thực (`--verify-json [--strict]`)**: Bổ sung `removeSelfLoopEdges` (sao lưu vào Cold Graveyard với `reason: "self_loop_removed"`, chạy tự động sau `--dedup` trong `--maintain`), tách `trulyIsolatedViewCount` với `viewOnlyUnlinkedCount` kèm `selfLoopCount` trong `evaluateVerifyInvariants`/`runVerifyJson`, bỏ `beautify` thừa trong `--maintain` khi `globalDeg0Count === 0`, và nâng `VERSION` / `PLANNER_VERSION` lên `"4.5.3"` (`48/48` unit test pass).
- **v4.5.2 (2026-12-19)**:
  - **Chu trình bảo trì khép kín 1 lệnh (`--maintain` / `runMaintainCycle`)**: Thực thi tự động vá -> khóa tạm -> `--dedup` -> `--auto-safe` merges -> `--beautify` -> nén cạnh khi chạm ngưỡng `--target-reads` (mặc định `3750`, tự ẩn `compactedEdges`/`hotHubsAfter` trừ khi truyền `--full`) + tự quét `beautifySweep` -> `--reclaim-dead` -> nén Cold Graveyard (`--compact-graveyard --graveyard-days N`) -> nhả khóa an toàn trong `finally` -> `--verify-json --strict` (hỗ trợ `--dry-run`).
  - **Chốt chặn chống gộp/bịa sai cho Gemini Helium & `SKILL.md` 2-Rail**: Xuất khẩu `evaluateMergeSafetyGuard` trong `semantic-planner.mjs` để chặn gộp nhầm khác basename tệp, khác gốc đường dẫn tuyệt đối (`/Users/<user>/...` vs `/Library/...`), hoặc lệch số phiên bản (`v0.9.36` vs `v0.9.37`) trừ khi có `--force`; lọc trước cặp nhiễu ở `--suggest-merges` (`--include-noisy` để xem lại); loại `function`/`file`/`library` khỏi `plural_singular_safe`; khóa `existingOnly: true` trong `applyTemporalLinks` trừ khi có `--allow-new-nodes`; viết lại `SKILL.md` theo 2 luồng chống nhảy bước và kiểm chứng tương thích `@agentmemory/agentmemory@0.9.35–0.9.37` (`46/46` unit test pass).
- **v4.5 (2026-12-07)**:
  - **Hỗ trợ 64-Shard Nén Gọn Schema 5 & Schema 4 cho `@agentmemory/agentmemory@0.9.35`**: Bổ sung băm `base64url` 22 ký tự, định tuyến `SHORT_DIGEST_ALPHABET` modulo 64 trong `retrievalDataScope(control, key)`, tiền tố `keyPrefix` 10 ký tự (`:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`), danh sách posting nội tuyến (`INLINE_POSTING_IDS = 32`, `INLINE_POSTING_BYTES = 4096`) kèm tràn sang linked list, xóa root khi `count === 0`, và suy diễn posting (`postingsOf`, `storedRecord`, `storedPostings`) không lưu `.postings` thừa trên record `schema: 5` — giữ tương thích ngược hoàn toàn với `schema: 2/3/4`.
  - **Thu hồi `.bin` Schema 5, Cài đặt Offline & Kiểm thử**: Mở rộng `resolveRetrievalDataBinPaths` (`schema >= 3`) và `reclaimDeadRetrievalAndOrphanKeys` cho tiền tố `:rn:`/`:re:`/`:rh:`/`:o:` + tombstone không có `.postings`; thêm cờ `--no-restart` vào `install.sh` để vá offline khi tạm dừng daemon; bổ sung bộ unit test `schema: 5` (40/40 pass) và nâng `VERSION` / `PLANNER_VERSION` lên `"4.5"`.
- *Các phiên bản cũ hơn (`v2.0–v4.4`): xem `git log`.*

---

## 📄 Bản quyền (License)

Dự án được phân phối dưới giấy phép mã nguồn mở [MIT License](./LICENSE) - xem chi tiết tại file [LICENSE](./LICENSE).
