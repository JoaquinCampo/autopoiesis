default:
    @just --list

test:
    bun test

typecheck:
    bun run typecheck

smoke:
    bun run smoke

# Run autopoiesis loaded into a fresh Pi session in this project
pi:
    pi -e {{justfile_directory()}}/extensions/autopoiesis.ts
