# autopoiesis

Pi extension. Observes recurring patterns in your Pi sessions; drafts new TypeScript tools and extensions; gets them red-teamed by rpiv-advisor; surfaces approvals at the start of the next session.

See `docs/superpowers/specs/2026-05-06-autopoiesis-design.md` for design.

## Status
Pre-alpha. In active implementation.

## Run
- `just test`: unit tests
- `just typecheck`: strict TS check
- `just smoke`: end-to-end synthesizer smoke test
- `just pi`: load the extension into a fresh Pi session

## Smoke test

`just smoke` runs the synthesizer against `test/fixtures/sessions/simple-pattern.jsonl` and prints its JSON output. Use this to manually verify the synthesizer prompt is producing useful candidates after edits to `extensions/prompts/synthesizer.md`.

## Install (development)

Pi auto-loads user-scope extensions from `~/.pi/agent/extensions/` (note the `agent/`). Because the autopoiesis entry imports several co-located helpers (`./observer.ts`, etc.), a plain symlink does not work: Pi (via jiti) resolves relative imports from the symlink path, not the target. Use a two-line wrapper file instead:

```bash
mkdir -p ~/.pi/agent/extensions
cat > ~/.pi/agent/extensions/autopoiesis.ts <<EOF
import autopoiesis from "$(pwd)/extensions/autopoiesis.ts";
export default autopoiesis;
EOF
```

The wrapper is loaded by Pi every session regardless of cwd, and edits in this repo take effect immediately.
