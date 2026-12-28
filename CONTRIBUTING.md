# Contributing

## Workflow

1. Every piece of work starts with an issue. Pick one assigned to you, or ask
   in the team thread before assigning yourself.
2. Branch from `main`: `feat/<short-desc>`, `fix/<short-desc>`,
   `chore/<short-desc>` or `docs/<short-desc>`.
3. Open a PR early, link the issue (`Closes #N`), and fill in the template.
4. CI must pass (`format:check`, `lint`, `typecheck`, `test`, `build`) and
   you need one approval before merging. `main` is protected.
5. Delete your branch after it merges. Merge or rebase `main` often, and flag
   overlapping work early.

## Docs and specifications

- Start with the pages in [`docs/`](docs/README.md). The exact rules are in the
  specifications in [`docs/agents/`](docs/agents/).
- A PR that changes behavior updates the specification, and the page if it is
  no longer true. Follow
  [`SPEC-GUIDELINES.md`](docs/agents/SPEC-GUIDELINES.md).
- Write decisions from syncs or issue threads into the specification. Keep the
  reasons in the issue.
- If the code and a specification disagree, open an issue labelled `docs`
  instead of changing either one silently.
- Coding agents follow [`AGENTS.md`](AGENTS.md); you are responsible for what
  they produce.

## Pull requests

- Keep them small: one issue, ideally under ~400 changed lines.
- AI tools are fine. Make sure you understand and can explain every line you submit.
- Engine rule changes need tests. A test must fail when the rule breaks: check
  by breaking it.
- UI changes need screenshots at Chromebook size (1366×768) and tablet size.
- Update `.env.example` and the docs when configuration changes.

## Secrets and data

- Never commit secrets or `.env`. Add new variables to `.env.example` with a comment.
- This repo is public. Never commit real player data or student information.

## Dependencies

Use npm 11 when adding or upgrading packages (`npm install -g npm@11`). See the README.
