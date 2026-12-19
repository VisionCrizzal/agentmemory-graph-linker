# AgentMemory Knowledge Graph Linker, Semantic Planner, Edge Compactor & Smart AI Router (v4.5.3)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Companion for AgentMemory](https://img.shields.io/badge/Companion%20For-rohitg00%2Fagentmemory-blue.svg)](https://github.com/rohitg00/agentmemory)

🌐 **Language / Ngôn ngữ:** [🇬🇧 English](./README.md) | **🇻🇳 Tiếng Việt**

> [!IMPORTANT]
> **Yêu cầu hệ sinh thái / Điều kiện tiên quyết:**
> Bộ công cụ này là skill bổ trợ thiết kế đặc thù cho dự án mã nguồn mở **[AgentMemory (`rohitg00/agentmemory`)](https://github.com/rohitg00/agentmemory)**.
> Skill tương tác trực tiếp với daemon `@agentmemory/agentmemory` (`0.9.37` / `0.9.36` / `0.9.35` / `0.9.34` / `0.9.33` / `iii 0.25.1`), kết nối WebSocket (`ws://127.0.0.1:49134`) và đồ thị tri thức (`http://localhost:3113/#graph`). Máy cần cài đặt và chạy [AgentMemory](https://github.com/rohitg00/agentmemory) trước khi sử dụng.

Bộ công cụ **Hybrid Neuro-Symbolic Antigravity Skill (`agentmemory-graph-linker` v4.5.3)** kèm **Task-Aware Smart AI Router (v4.4)** tối ưu cho **Gemini Helium & Gemini 4 Hydrogen** trên `@agentmemory/agentmemory@0.9.35–0.9.37` (64-shard nén gọn `schema: 5` + tương thích ngược `schema: 2/3/4`): bổ sung chu trình bảo trì khép kín **`--maintain`** (`--dedup -> --clean-self-loops -> --auto-safe -> beautify chỉ nối node cô lập thật`), chốt chặn an toàn bằng code (`evaluateMergeSafetyGuard`, bảo vệ nút tồn tại trong `--apply-temporal`, tách `function`/`file`/`library` khỏi auto-safe số nhiều), bỏ ép nối bừa `uses` `w=0.9` trong `runBeautify`, tách `viewOnlyUnlinked` khỏi `trulyIsolated` trong `--verify-json [--strict]`, nén cạnh `--simulate-budget` / `--compact-edges --global` và xóa tombstone 64 shard (`--reclaim-dead`).

---

## ✨ Tính năng nổi bật (v4.5.3)

1. **Chu Trình Bảo Trì Khép Kín (`--maintain`) & Cổng Kiểm Định Trung Thực (`--verify-json [--strict]`)**:
   - `--maintain [--dry-run] [--compact-graveyard --graveyard-days N] [--target-reads 3750] [--force-view-links] [--full]` chạy quy trình có khóa an toàn: vá `dist` -> khóa tạm -> `--dedup` -> `--clean-self-loops` (`removeSelfLoopEdges`) -> gộp `--auto-safe` -> `runBeautify` có chọn lọc (chỉ chạy khi còn node `globalDeg === 0` trừ khi truyền `--force-view-links`) -> nén cạnh nếu vượt ngân sách -> `--reclaim-dead` -> nén Cold Graveyard -> nhả khóa trong `finally` -> `--verify-json --strict`.
   - `--verify-json [--strict]` tách riêng `trulyIsolatedViewCount` với `viewOnlyUnlinkedCount`, kiểm tra thêm `selfLoopCount === 0` (`checks.noSelfLoops`), xuất JSON (`status: "verified" | "failed"`, `version: "4.5.3"`) và đạt chuẩn khi mọi bất biến & ngân sách đọc (`4096`) hợp lệ.
2. **Mô Phỏng Ngân Sách Đọc & Nén Cạnh Trang/Toàn Cục (`--simulate-budget` & `--compact-edges [--global]`)**:
   - Tính toán chi phí đọc KV theo giới hạn `maxReads: 4096` (`8MB`), hỗ trợ `--global` để mô phỏng và dọn các cạnh heuristic `related_to` (`weight <= 0.45`) dư thừa trên các hub cũ ngoài trang top-500 vào `graveyard.jsonl` (`estimatedKvRecordsFreed`, mặc định dry-run; truyền `--apply` để thực thi).
   - Bảo vệ tuyệt đối `minDegree >= 2` và giữ nguyên các cạnh ngữ nghĩa mạnh (`fixes`, `depends_on`, `imports`, `modifies`, `uses` hoặc `weight >= 0.8`).
3. **Định Tuyến 64-Shard Schema 5 Nén Gọn, Thu Hồi Tombstone KV, Fallback Vượt Khung `64 MiB` & Gzip Thùng Rác Lạnh (`--reclaim-dead`, `--graveyard-compact`, `--restore`)**:
   - Hỗ trợ đầy đủ `@agentmemory/agentmemory@0.9.35` **schema 5** (digest `base64url` 22 ký tự, tiền tố `keyPrefix` 10 ký tự `:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`, danh sách posting nội tuyến `<= 32` ID / `<= 4096` byte tràn sang linked list, tự tính `storedPostings` không lưu `.postings` thừa trên record, và phân shard modulo 64 qua `SHORT_DIGEST_ALPHABET` trên `mem:graph:retrieval-data:shard:00..3f`), đồng thời giữ tương thích ngược hoàn toàn với schema 4, schema 3 và schema 2.
   - Xóa hẳn `record:*` và `root:*` rỗng (trừ `nodes`/`edges`/`historyEdges`) bằng `kvDelete` thay vì ghi đè tombstone `{ row: null, postings: [] }`; `--reclaim-dead` dùng `resolveRetrievalDataBinPaths` quét toàn bộ 64 file `.bin` shard (hoặc `.bin` cũ) để thu hồi sạch tombstone, root rỗng và `node-degree`/`name-index`/`edge-key` mồ côi mà không kích hoạt lỗi `payload_too_large` từ `state::list_keys`.
   - `listScopeWithFallback` tự chia chunk `state::get` khi vượt `64 MiB`; `applySemanticMergePlan` xóa đúng khóa tổ hợp `["adjacency", id]` & `["mem:graph:name-index", ...]` trong `mem:graph:membership`.
   - `--graveyard-compact [--days N]` nén log cũ trong `~/.agentmemory/graveyard.jsonl` thành `.jsonl.gz` theo tháng; `--restore` hỗ trợ khôi phục `kind: "edge"` và `--from-archive`.
4. **Chốt Chặn Ngữ Nghĩa An Toàn Cho Helium & Đồ Thị Bi-Temporal (`--suggest-merges`, `--merge-plan`, `--suggest-links`, `--apply-temporal`)**:
   - `--suggest-merges` tự lọc bỏ cặp lệch basename tệp, khác gốc đường dẫn tuyệt đối, hoặc lệch số phiên bản mặc định (truyền `--include-noisy` nếu muốn xem lại) và loại `function`/`file`/`library` khỏi `plural_singular_safe`; `--merge-plan` kiểm tra `evaluateMergeSafetyGuard` (chặn `disjoint_file_basenames_blocked`, `conflicting_path_roots_blocked`, `numeric_version_mismatch_blocked` trừ khi có `--force`), giới hạn `node.aliases <= 10` và `sourceObservationIds <= 24`.
   - `--suggest-links` gom node rời rạc / ít cạnh kèm trích đoạn `mem:obs:*`; `--apply-temporal` chỉ cho phép nối các node đã tồn tại (`existingOnly: true`, chống model bịa node ảo trừ khi truyền `--allow-new-nodes`) và ghi nhận siêu dữ liệu thời gian (`tvalid`, `tvalidEnd`, `isLatest`, `supersededBy`).
5. **12-Tier Task-Aware Smart AI Router v4.4 (`router/smart-router.mjs`)**:
   - Tách luồng nhanh `<observation>` (`gemini-3.1-flash-lite-preview`, `gemini-flash-lite-latest`, `openai/gpt-oss-20b`, `gemma-4-26b-a4b-it`, ...) khỏi luồng chính xác `<summary>` / `<entities>` / `<temporal_graph>` (`gemini-4-hydrogen`, `gemini-3-flash-preview`, `gemini-3.8-flash`, `gemini-flash-latest`, `openai/gpt-oss-120b`, ...).
   - Giới hạn `8.500` ký tự cho các tier Groq để chặn lỗi `413`, tinh chỉnh `computeCooldownMs` (`413 -> 0ms`, `404 -> 30m`, `400 tool_use_failed -> 15s`, `429 PerDay / 400 -> 10m`, `499 -> 15s`, mặc định `45s`), hỗ trợ `<temporal_graph>` + `<relationships/>`, và đọc `maintenance.lock` 2 đường dẫn.
6. **Tự Vá `0.9.33`–`0.9.37`, Tối Ưu RAM `iii-engine` & Đọc Log Lọc Nhiễu OTel (`--optimize-ram`, `--heal`, `--logs`)**:
   - `applyDistContentPatches` vá đủ 10 điểm trên `0.9.33`–`0.9.37` (`maxReads: 4096`, giải mã XML trong `parseAttrs` & `parseTemporalGraphXml`, `MAX_HEURISTIC_EDGES_PER_OBS = 4`, giới hạn `obsIds.slice(-32)` ở `mem::graph-extract` audit, và khóa 2 đường dẫn `maintenance.lock` ở `mem::graph-extract` & `event::session::stopped`).
   - `--logs` / `--heal` lọc nhiễu OTel ở `engine.log` và phát hiện `payload_too_large`, `404`, `413` từ Smart Router qua con trỏ `~/.agentmemory/.log-heal-cursor.json`.

---

## 📂 Cấu trúc thư mục

```text
agentmemory-graph-linker/
├── LICENSE                                        # Giấy phép mã nguồn mở MIT
├── README.md                                      # Tài liệu tiếng Anh (Mặc định)
├── README-VN.md                                   # Tài liệu tiếng Việt
├── install.sh                                     # Script cài đặt tự động & vá hệ thống v4.5.3 (hỗ trợ --no-restart)
├── skill/
│   └── agentmemory-graph-linker/
│       ├── SKILL.md                               # Skill 2-Rail cho Gemini Helium & Hydrogen (v4.5.3)
│       ├── REFERENCE.md                           # Chi tiết ngân sách 4096, 5 tầng KV, schema 5/3/2, guardrail & changelog
│       └── scripts/
│           ├── graph-linker.mjs                   # CLI thực thi, --maintain, --clean-self-loops & verify gate (v4.5.3)
│           ├── edge-compactor.mjs                 # Mô phỏng ngân sách đọc & nén cạnh trang/toàn cục an toàn
│           └── semantic-planner.mjs               # Chấm điểm đồng nghĩa có chốt chặn, gộp alias & bi-temporal (v4.5.3)
├── router/
│   ├── smart-router.mjs                           # 12-Tier Task-Aware Smart AI Router v4.4 (đọc key từ ~/.agentmemory/.env)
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

- **v4.5.3 (2026-12-19)**:
  - **Sửa gốc `runBeautify` chống bịa cạnh `uses` `w=0.9` & `pickAnchorForIsolatedNode` (`graph-linker.mjs`)**: Ngừng ép nối các node `viewOnlyUnlinked` (`globalDeg >= 1`) mặc định (`--force-view-links` nếu muốn bật lại), chỉ nối node cô lập thật (`globalDeg === 0`) theo 3 mức ưu tiên (chung `observation` `related_to` `w=0.4` -> trùng từ khóa cùng domain `related_to` `w=0.35` -> anchor domain `related_to` `w=0.35`), không rebuild snapshot thừa khi không có thay đổi.
  - **Tự động dọn Self-Loop (`--clean-self-loops`) & Kiểm định trung thực (`--verify-json [--strict]`)**: Bổ sung `removeSelfLoopEdges` (sao lưu vào Cold Graveyard với `reason: "self_loop_removed"`, chạy tự động sau `--dedup` trong `--maintain`), tách `trulyIsolatedViewCount` với `viewOnlyUnlinkedCount` kèm `selfLoopCount` trong `evaluateVerifyInvariants`/`runVerifyJson`, bỏ `beautify` thừa trong `--maintain` khi `globalDeg0Count === 0`, và nâng `VERSION` / `PLANNER_VERSION` lên `"4.5.3"` (`48/48` unit test pass).
- **v4.5.2 (2026-12-19)**:
  - **Chu trình bảo trì khép kín 1 lệnh (`--maintain` / `runMaintainCycle`)**: Thực thi tự động vá -> khóa tạm -> `--dedup` -> `--auto-safe` merges -> `--beautify` -> nén cạnh khi chạm ngưỡng `--target-reads` (mặc định `3750`, tự ẩn `compactedEdges`/`hotHubsAfter` trừ khi truyền `--full`) + tự quét `beautifySweep` -> `--reclaim-dead` -> nén Cold Graveyard (`--compact-graveyard --graveyard-days N`) -> nhả khóa an toàn trong `finally` -> `--verify-json --strict` (hỗ trợ `--dry-run`).
  - **Chốt chặn chống gộp/bịa sai cho Gemini Helium & `SKILL.md` 2-Rail**: Xuất khẩu `evaluateMergeSafetyGuard` trong `semantic-planner.mjs` để chặn gộp nhầm khác basename tệp, khác gốc đường dẫn tuyệt đối (`/Users/<user>/...` vs `/Library/...`), hoặc lệch số phiên bản (`v0.9.36` vs `v0.9.37`) trừ khi có `--force`; lọc trước cặp nhiễu ở `--suggest-merges` (`--include-noisy` để xem lại); loại `function`/`file`/`library` khỏi `plural_singular_safe`; khóa `existingOnly: true` trong `applyTemporalLinks` trừ khi có `--allow-new-nodes`; viết lại `SKILL.md` theo 2 luồng chống nhảy bước và kiểm chứng tương thích `@agentmemory/agentmemory@0.9.35–0.9.37` (`46/46` unit test pass).
- **v4.5 (2026-12-07)**:
  - **Hỗ trợ 64-Shard Nén Gọn Schema 5 & Schema 4 cho `@agentmemory/agentmemory@0.9.35`**: Bổ sung băm `base64url` 22 ký tự, định tuyến `SHORT_DIGEST_ALPHABET` modulo 64 trong `retrievalDataScope(control, key)`, tiền tố `keyPrefix` 10 ký tự (`:rn:`/`:re:`/`:rh:`/`:o:`/`:e:`), danh sách posting nội tuyến (`INLINE_POSTING_IDS = 32`, `INLINE_POSTING_BYTES = 4096`) kèm tràn sang linked list, xóa root khi `count === 0`, và suy diễn posting (`postingsOf`, `storedRecord`, `storedPostings`) không lưu `.postings` thừa trên record `schema: 5` — giữ tương thích ngược hoàn toàn với `schema: 2/3/4`.
  - **Thu hồi `.bin` Schema 5, Cài đặt Offline & Kiểm thử**: Mở rộng `resolveRetrievalDataBinPaths` (`schema >= 3`) và `reclaimDeadRetrievalAndOrphanKeys` cho tiền tố `:rn:`/`:re:`/`:rh:`/`:o:` + tombstone không có `.postings`; thêm cờ `--no-restart` vào `install.sh` để vá offline khi tạm dừng daemon; bổ sung bộ unit test `schema: 5` (40/40 pass) và nâng `VERSION` / `PLANNER_VERSION` lên `"4.5"`.
- **v4.4 (2026-11-29)**:
  - **Hỗ trợ 64-Shard Schema 3 cho `@agentmemory/agentmemory@0.9.34` (#1840)**: Bổ sung `RETRIEVAL_DATA_SHARD_COUNT = 64`, `isGraphScope`, `retrievalDataShardScope` và `retrievalDataScope(control, key)` để định tuyến `createApplyRetrievalRecord` và `createGraphKvEngine` (gắn hậu tố `:generation:<uuid>`) qua `mem:graph:retrieval-data:shard:00..3f` trên `schema: 3`, đồng thời giữ tương thích ngược hoàn toàn với `0.9.33` `schema: 2` (`mem:graph:retrieval-data`).
  - **Thu hồi đa shard `.bin` & Telemetry chỉ mục**: Thêm `resolveRetrievalDataBinPaths` cho `--reclaim-dead` để quét toàn bộ 64 file `.bin` shard (kèm hậu tố generation) và kiểm tra sống/xóa tombstone & root rỗng đúng shard (`indexSchema`, `shardFilesScanned`); bổ sung `indexSchema` + `singleScopeBytes` vào `--verify-json` và `indexState` + `singleScopeBytes` vào `--status`, nâng `VERSION` / `PLANNER_VERSION` lên `"4.4"`.
  - **12-Tier Smart AI Router v4.4 (`router/smart-router.mjs`)**: Loại bỏ các target Z Fold 3 local hiệu suất thấp (`127.0.0.1:8080`, `192.168.1.231:8080`, `qwen2.5-3b-instruct`) cùng quy tắc cooldown `:8080`, giữ lại 11 tier LLM cloud/Gemma và Local Extractive Fallback.
- **v4.3 (2026-11-24)**:
  - **Tương thích hoàn toàn `@agentmemory/agentmemory@0.9.33` & `iii 0.25.1`**: Mở rộng `applyDistContentPatches` đủ 10 bản vá (giải mã XML trong `parseTemporalGraphXml`, giảm `MAX_HEURISTIC_EDGES_PER_OBS = 4`, giới hạn `obsIds.slice(-32)` khi ghi `recordAudit` ở `mem::graph-extract`, và kiểm tra khóa 2 đường dẫn `AGENTMEMORY_DATA_DIR` + `~/.agentmemory` ở `mem::graph-extract` & `event::session::stopped`); thêm `listScopeWithFallback` tránh lỗi khung `64 MiB` (`payload_too_large`); và sửa xóa khóa tổ hợp `mem:graph:membership` ở `semantic-planner.mjs` / `graph-linker.mjs`.
  - **Xóa sạch Tombstone KV, Nén Toàn Cục & Xoay Vòng Thùng Rác Lạnh (`--reclaim-dead`, `--compact-edges --global`, `--graveyard-compact`)**: Dùng `kvDelete` thay vì ghi `{ row: null, postings: [] }` hoặc `{ head: null, count: 0 }` rỗng; thêm `--reclaim-dead` (kiểm tra sống lại từng key qua `kvGet` trước khi xóa); thêm `--global` cho `edge-compactor.mjs`; nén gzip các mục cũ trong `graveyard.jsonl` thành `.jsonl.gz` qua `--graveyard-compact`; hỗ trợ `--restore` cạnh (`kind: "edge"`) & `--from-archive`; và tách `pageTruncated` khỏi `budgetExhausted` trong `--verify-json --strict`.
  - **Smart AI Router v4.3 (`router/smart-router.mjs`)**: Giới hạn `8.500` ký tự riêng cho các tier Groq (chống lỗi `413`), bổ sung `computeCooldownMs` theo từng mã lỗi (`413 -> 0ms`, `404 -> 30m`, `400 tool_use_failed -> 15s`, Z Fold 3 -> `5m`), hỗ trợ `<temporal_graph>` + `<relationships/>` tự đóng, và đọc khóa bảo trì 2 đường dẫn.
  - **Tối ưu token khi gom & lọc ứng viên (`--suggest-merges`, `--suggest-links`, `--auto-safe`)**: Mặc định xuất payload gọn (`--full` để lấy chi tiết), bỏ mảng `sourceObservationIds` dư thừa, gom `hubCatalog` một lần ở root, gom cặp đồng nghĩa thành cụm N-node (`clusters`), tách sẵn các ca an toàn tuyệt đối (`--auto-safe` có chốt chặn lệch số phiên bản/tên file), và tắt nhiễu `[OTel]`/`[iii]` trên stdout để parse JSON trực tiếp.
  - **Nhận diện cặp lá hạ budget & pipeline 1 lệnh (`--pair-mode`, `--apply-and-compact`)**: Tách rõ `trulyIsolatedCount` (`globalDegree === 0`) với node chỉ khuất khỏi top-500 (`viewOnlyUnlinkedCount`), gợi ý các cụm lá `deg=2` dính `hotHub` qua cạnh yếu (`hubLeafGroups`, dự báo `-4` hoặc `-2` reads ròng), và gom `merge + link + compact + 1 lần rebuild snapshot + verify` vào một lệnh `--apply-and-compact` duy nhất.
  - **14-Tier Smart AI Router v4.1 (`router/smart-router.mjs`)**: Bổ sung `gemini-4-hydrogen` (`reasoning_effort: "low"`), `gemini-3-flash-preview` (`reasoning_effort: "low"`) và `gemma-4-31b-it` (`14.4K RPD`, `timeoutMs: 25000`); ưu tiên Hydrogen/Gemini 3 Flash ở luồng Accuracy và giữ model quota cao lên đầu luồng Fast `<observation>`.
- **v4.0 (2026-11-13)**:
  - **Nâng cấp Hybrid Neuro-Symbolic (Gemini 4 Hydrogen)**: Bổ sung `edge-compactor.mjs` (`--simulate-budget`, `--compact-edges [--apply]`), `semantic-planner.mjs` (`--suggest-merges`, `--merge-plan`, `--suggest-links`, `--apply-temporal`) và cổng kiểm định `--verify-json [--strict]`.
  - **Task-Aware Smart AI Router v4.0**: Tách `FAST_MODEL_ORDER` và `ACCURACY_MODEL_ORDER` (`selectTargetsForFormat`), bổ sung `gemini-flash-latest`, sửa lỗi fallback `<observation>` bị gán cứng `.env`, hỗ trợ làm sạch thẻ XML `<entity>`/`<relationship>` có thân thẻ, và thêm entrypoint guard + bộ `tests/*.test.mjs`.
- **v3.2 (2026-11-09)**:
  - Chuyển `MAX_OBS_PER_SESSION=0` (không giới hạn) để tránh rớt observation vào dead-letter, bảo vệ cụm nhạc/Hi-Res Audio (`song`), thêm watermark `event::session::stopped` (`graph_wm:<sessionId>`), bộ lọc rác & chống orphan trong `extractGraphHeuristics`, làm sạch XML `<observation>`/`<summary>`, và chuẩn hóa gạch nối Unicode `‑` (`normalizeSoftHyphens`).
- **v3.1 (2026-11-08)**:
  - Bổ sung Chế độ Khóa Bảo Trì (`--lock` & `--unlock`) và cổng chặn ảo giác CJK / ngoài luồng.
- **v3.0 (2026-11-07)**:
  - Bổ sung `--audit`, `--dedup` kiểu Sentry, `--rename` 5 tầng KV, Thùng Rác Lạnh (`~/.agentmemory/graveyard.jsonl`) với `--prune` / `--restore`, `--optimize-ram`, và tự vá giải mã XML `parseAttrs`.
- **v2.2 (2026-11-05)**:
  - Bổ sung Đọc Log Tăng Trưởng Không Tốn Token (`--logs` & `--heal`, #1662 / #1674), Smart AI Router chống lưu câu trả lời cụt (#1495) & cắt chuỗi Surrogate-safe (#1598), và xóa 5 tầng KV kèm Facet (#1642).
- **v2.1 (2026-11-05)**:
  - Bổ sung tự động vá `maxReads: 4096` (`8MB`) và tự động khôi phục chỉ mục đồ thị bị tạm dừng.
- **v2.0 (2026-11-05)**:
  - Thêm `--delete`, `--heal` / `--drain`, Auto-Anchor Visibility Protection (`pageNodes[0..24]`), Same-Name Entity Collision Batching và Multi-Pass Boundary Sweep.

---

## 📄 Bản quyền (License)

Dự án được phân phối dưới giấy phép mã nguồn mở [MIT License](./LICENSE) - xem chi tiết tại file [LICENSE](./LICENSE).
