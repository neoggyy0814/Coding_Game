# Python_Adventure — project rules

Browser game that teaches Taiwanese grade-6 students text Python by controlling a hero. Stage 0 (initialization and feasibility) only; formal game content is not authorized yet.

## Read first
- `README.md`: entry points. `PROJECT_CONTEXT.md`: current state, confirmed decisions, open questions, next step. Read both before any work.
- `ENVIRONMENT.md`: before installing, running, testing or building.
- `docs/技術架構與選型.md`: before changing the engine, Python runtime, isolation, rendering or a dependency.
- `docs/素材接入規格.md`: before touching or requesting art. The art specification itself is `../Art_Assets/Codex提示詞_主角素材第一輪.md`; it wins on any difference.
- `docs/需求原文_階段0.md`: the user's requirements verbatim. Never edit it.

## Roles
User: decisions, teaching design, real-machine tests, acceptance. ChatGPT: requirements, mechanics, level ideas, review. Codex: art only. Claude: engineering, integration, tests, docs. Do not redraw or modify delivered art; report problems instead.

## Boundaries
- Do not present candidate values (20 ticks/s, 8–12 fps, command names, damage numbers) as confirmed. `PROJECT_CONTEXT.md` labels every item: 使用者已確認／技術實測已確認／工程建議／尚待裁決／尚未驗證.
- Not authorized without an explicit request: formal levels, question bank, world map, menus, accounts, backend, remote repository, push, deployment, commits.
- No CodeCombat levels, story or text. No code copied from Reeborg (CC BY-SA) or Rapid Router (AGPL-3.0); ideas only.
- UI, teaching text and error messages: Taiwan Traditional Chinese.
- No CDN or other external request at run time. Student computers install nothing.

## Architecture invariants
- The world (`engine/`) is pure and deterministic: no DOM, clock, `Math.random` or Python. Same level + same commands = same frames.
- Student commands advance the world synchronously inside the worker and return after the action completes. Never collect commands first and simulate later: that breaks sensing.
- Rendering only plays recorded frames; art, frame rate and anchors never affect game results.
- Student code runs only in the sandboxed frame (`sandbox="allow-scripts"`, CSP without network or `unsafe-eval`). Python-level restrictions are teaching aids, not security. Do not add `allow-same-origin`, `connect-src` or `unsafe-eval`.
- Everything returned from the frame is untrusted: show it with `textContent`, never as HTML.
- Levels, art, teaching text and engine stay in separate files.

## Working method
1. Engine rule change: add or adjust a case in `engine.test.ts` first, then implement, then `npm run test:engine`.
2. Runtime, isolation, editor or drawing change: `npm run typecheck`, `npm run build`, `npm run test:browser` (Chrome and Edge), then look at the page itself.
3. New student command: define what the student sees, its time cost, its return value and its error text; cover engine, Python API, completion list and one browser check.
4. New mechanic: make it playable with placeholder shapes and have the user try it before asking for art or making more levels.
5. Dependency change: exact version, official source, `npm ci --ignore-scripts`, rerun all tests. Pyodide upgrades also need the isolation test.
6. A pass on this computer is not a pass on school computers; record them separately.

## Delivery and artifact layout (confirmed by the user, 2026-12-22)
Project root: this folder (`Coding_Game\Python_Adventure`).

| Location | Class | Rule |
|---|---|---|
| `outputs/` | retain | Only user-facing delivery root. Create it with the first formal version: `outputs/遊戲/V1.0/`, `outputs/報告/`, index `outputs/README.md`, linked from the root `README.md`. |
| Source, settings, tests, `docs/`, root documents, `feasibility/` | retain | Stage-0 report and evidence stay in `docs/`. `feasibility/` is the stage-0 proof, separate from the future product. |
| `assets/` (created when accepted art arrives) | retain | Copies of accepted art only; the originals stay in `Art_Assets`. |
| `dist/`, `node_modules/`, `feasibility/public/runtime/`, `test-results/` | rebuildable | Clean only after the version is accepted. Rebuild steps: `ENVIRONMENT.md`. |
| `../Art_Assets/` | protected | Art production and delivery, owned by Codex. Read-only from this project. |

Versions: first formal delivery V1.0; later deliveries on the same day V1.1, V1.2…; next later day V2.0. Internal builds and stage 0 have no product version. Never overwrite an accepted version. Classify any new kind of location here and have the user confirm it.

## Record keeping
Use the local Git repository (`main`). Commit after each verified change. No remote and no push without the user's explicit approval.

Save new requirements and the task list to `PROJECT_CONTEXT.md` before implementation. Update `PROJECT_CONTEXT.md` 「目前狀態與下一步」 when a task starts, finishes or blocks.
