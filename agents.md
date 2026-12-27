# Project Rules & Engineering Standards

## Target Audience
- 5 non-tech-savvy users on mobile phones (primary) and desktop (secondary).
- UI MUST be dead-simple: large touch targets (min 64px height for primary actions), high contrast, zero jargon.
- The primary screen MUST contain ONLY two big buttons: "In" and "Out". No clutter, no extra forms on the main screen.

## Secrets & Environment Configuration
- Keep credentials, tokens, and deployment details in environment variables or an untracked local `.env`; never commit secrets to git or bake them into Docker image layers.
- Document required variables in `.env.example` with safe placeholder values, and load configuration at runtime via environment variables.
- Never hardcode environment-specific values or secrets in source code, and never print secrets or credentials in logs.
- Ensure `.env` and local data files stay listed in `.gitignore` and are excluded by `.dockerignore`.

## Deployment Architecture
- The app runs as a Docker container (see `Dockerfile` and `docker-compose.yml`), deployable with Docker Compose or any container platform.
- For public access, traffic is served through a reverse proxy or tunnel (e.g., Cloudflare Tunnel) that handles TLS termination.
- App requirements for this setup:
  - Bind the server to `0.0.0.0` on a single configurable port (e.g., `3000`).
  - Trust reverse-proxy headers (`X-Forwarded-For`, `X-Forwarded-Proto`) and avoid hardcoded `localhost` URLs or self-managed SSL.
  - Persist database files (e.g., SQLite) in a dedicated mounted volume path (e.g., `/data`).

## Engineering Workflow
1. Propose a brief plan before writing code for any non-trivial change.
2. Write clean, modular, strictly typed code. No placeholder comments or TODO stubs.
3. After every feature or fix, run the linter, type-checker, and test suite. Do not report "done" until all checks pass.
4. Keep commits atomic and use Conventional Commits (feat:, fix:, test:, chore:).

## OC Baseline (global framework)

- The OC Baseline workflow is global in `~/.config/opencode/` (`oc-orchestrator` primary agent, subagents, commands, skills, and the deterministic gate). There is no repo `.opencode/` copy.
- Run the deterministic gate from this repo root: `python ~/.config/opencode/oc-baseline/verify.py --json` (Windows: `python %USERPROFILE%/.config/opencode/oc-baseline/verify.py --json`; add `--keep-going` to collect all failures). It prefers a project `.venv` if present; here the Node adapter plans `typecheck`, `lint`, `test`, and `build` from `package.json`. Exit 0 only when all planned steps pass; zero steps / exit 2 is NOT verified.
- Optional per-project overrides (custom commands/adapters) would live in `.opencode/oc-baseline/verify.json` or `.opencode/oc-baseline/verify_adapters/`; the default adapters need no config.
- Every feature stays behind the existing env-flag/config conventions; never commit `.env` files or secrets.