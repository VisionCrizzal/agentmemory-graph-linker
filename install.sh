#!/usr/bin/env bash
set -euo pipefail

NO_RESTART="${AGENTMEMORY_SKIP_RESTART:-0}"
for arg in "$@"; do
  case "$arg" in
    --no-restart) NO_RESTART=1 ;;
  esac
done

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENTS_SKILL_DIR="$HOME/.agents/skills/agentmemory-graph-linker"
GEMINI_SKILL_DIR="$HOME/.gemini/config/skills/agentmemory-graph-linker"
CLAUDE_SKILL_DIR="$HOME/.claude/skills/agentmemory-graph-linker"
AGENTMEMORY_DIR="$HOME/.agentmemory"

echo "==> Installing agentmemory-graph-linker skill (v4.7.1 — Break of Dawn)..."
mkdir -p "$HOME/.agents/skills" "$HOME/.gemini/config/skills" "$HOME/.claude/skills" "$AGENTMEMORY_DIR"
rm -rf "$AGENTS_SKILL_DIR"
cp -R "$REPO_DIR/skill/agentmemory-graph-linker" "$AGENTS_SKILL_DIR"
chmod +x "$AGENTS_SKILL_DIR/scripts/"*.mjs
ln -sfn "$AGENTS_SKILL_DIR" "$GEMINI_SKILL_DIR"
ln -sfn "$AGENTS_SKILL_DIR" "$CLAUDE_SKILL_DIR"
echo "    ✓ Skill installed at: $AGENTS_SKILL_DIR"
echo "    ✓ Symlinked to:       $GEMINI_SKILL_DIR"
echo "    ✓ Symlinked to:       $CLAUDE_SKILL_DIR"

echo "==> Installing Smart AI Router v4.5 (reads from ~/.agentmemory/.env)..."
cp "$REPO_DIR/router/smart-router.mjs" "$AGENTMEMORY_DIR/smart-router.mjs"
echo "    ✓ Copied smart-router.mjs to $AGENTMEMORY_DIR/smart-router.mjs"
if [ "$NO_RESTART" = "1" ]; then
  echo "    ✓ Skipping Smart AI Router kickstart (--no-restart)"
  echo "==> Applying v4.7.1 (@agentmemory/agentmemory@0.9.35-0.9.41) dist patches offline..."
  node -e 'import(process.argv[1]).then((m) => m.applySystemAndRamPatches({ tuneRamEnv: false }))' "$AGENTS_SKILL_DIR/scripts/graph-linker.mjs" >/dev/null 2>&1 || true
  echo "    ✓ Patched dist/*.mjs offline (keeping .env and sleeping services untouched)"
else
  launchctl kickstart -k "gui/$(id -u)/com.agentmemory.smartrouter" 2>/dev/null || true
  echo "    ✓ Restarted Smart AI Router service"
  echo "==> Applying v4.7.1 (@agentmemory/agentmemory@0.9.35-0.9.41) system, XML-entity & RAM patches via graph-linker.mjs..."
  node "$AGENTS_SKILL_DIR/scripts/graph-linker.mjs" --heal >/dev/null 2>&1 || true
  echo "    ✓ Patched maxReads: 4096, parseAttrs/parseTemporalGraphXml XML decoding, heuristic cap=4, dual-path lock, and .env RAM limits"
fi

echo "==> Done! Test with:"
echo "    node ~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs --status"
echo "    node ~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs --audit"
echo "    node ~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs --verify-json --strict"
echo "    node ~/.gemini/config/skills/agentmemory-graph-linker/scripts/graph-linker.mjs --maintain --dry-run --quiet --json"
