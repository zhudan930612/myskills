---
name: aisa
description: "Discover and invoke published AIsa tools with unified MCP or the AIsa CLI (search, schema, quote, call). Use when the user wants AIsa tools or sign-in, or needs current web, company, or social data AIsa tools can fetch—even if they do not name AIsa. Do not use for OpenClaw Chinese model provider setup (aisa-provider), installing other catalog skills, or work that does not need live AIsa data."
license: MIT
metadata:
  version: "1.0.0"
---

# AIsa

If you are already reading this skill, continue the current task. Do not reinstall it, reread setup docs, or relogin a working connection.

If the user named another tool, or a dedicated local tool already covers the job, do not force AIsa.

First-time install and connect: https://aisa.one/docs/agent-quickstart.md

## Reuse

Reuse a working official `aisa` skill, `@aisa-one/cli` **0.5.0 or later**, stored CLI credentials, or a unified MCP session. An explicit user transport choice or a still-authorized connection wins. Otherwise default to MCP at `https://mcp.aisa.one/mcp` wherever this client can add the connector — user-local or cloud, with or without a terminal. Use the CLI only when this client has no MCP mechanism, for non-interactive automation with an existing key, or by explicit user choice; Node.js must already be installed, and do not install Node, build a private runtime, or redirect `HOME` to reach the CLI — use MCP or ask the user instead. `AISA_API_KEY` overrides the stored key; if they conflict, explain the sources and leave custom setup alone. Never print credentials. `aisa whoami` is local only. Search and schema may be anonymous — they are not auth proof.

## Sign-in

Prove CLI auth with `aisa balance`; an MCP session is proven by a successful free protected `use` call with `operation_id: account` and `max_price_usd: 0`, using OAuth or the user-provided Bearer key. Before replying to a sign-in message or writing to its terminal, read `aisa login --help`. Follow it to interpret the CLI prompt and relay only the requested authorization result through the existing process. No credit → top up, not “missing key”.

## Workflow

`search` → `schema` when `has_full_schema` is false → `quote` → `call` inside authorized scope and spend. `quote` and `call` share the saved credentials and the same `calls` JSON shape. Take tool IDs and arguments from search/schema. Do not invent IDs or prices. Runtime help, schema, and quote are authoritative. `--input` is inline JSON:

```sh
aisa search --input '{"query":"<user goal>"}' --json
aisa quote --input '{"calls":[{"call_id":"c1","tool":"<name from search>","arguments":{}}]}' --json
```

Quote does not execute and is not approval to execute. A missing, failed, or partial quote is not free and is not a full-batch total or cap. Estimated cost is not a cap. Setup is not paid execution permission. Reuse a still-valid explicit authorization; do not invent confirmation loops for search, schema, or install. Re-quote if tools, arguments, or scope change. Do not silently retry or expand the batch.

## MCP

Use native remote Streamable HTTP MCP with OAuth at `https://mcp.aisa.one/mcp`. No CLI, npm, npx, or additional Skill installation is required; reuse this installed guidance. Search returns operation IDs; use `get_details` for arguments and an account-specific free quote. Pass the approved per-call amount as `max_price_usd` to `use` or `batch_use`. This checks the estimate, not the final charge; verify documented metered bounds before promising a fixed total budget. The client owns browser sign-in and tokens. Do not treat domain MCP or `aisa connect`’s default web-search server as this router. Discovery or a 401 is not a protected call. If a connector cannot be added, give the user that endpoint and one next action; do not claim connected.

| MCP tool | CLI command |
| --- | --- |
| `search` / `list_categories` | `aisa search` |
| `get_details` | `aisa schema` |
| `get_details` with `with_quote: true` | `aisa quote` |
| `use` / `batch_use` | `aisa call` |

## Local Windows connection (verified 2026-10-14)

The Codex MCP server is named `aisa`, using the current remote endpoint above. Its
`http_headers_helper` decrypts the user-provided key through
`F:/code/new-term-radar/local-aisa-headers.ps1`. That helper's stdout contains an
Authorization header: capture it only inside an HTTP client; never display it or
run it bare in a terminal. Do not persist its output. It reads the DPAPI file at
`F:/code/new-term-radar/.local/AISA_API_KEY.dpapi`; do not replace the user's key,
switch to another account, or extract OAuth credentials.

Use `F:/code/new-term-radar/local-run.ps1 -Mode Check` for a local presence check.
The free authenticated diagnostic is
`F:/code/new-term-radar/.venv-win/Scripts/python.exe -B F:/code/new-term-radar/.local/aisa-check.py`.
If the new MCP tools are absent from the current conversation, reload the MCP
connection or restart Codex; a successful external diagnostic does not prove the
current conversation loaded the tools.

For LLM work, discover IDs from the free `https://api.aisa.one/v1/models` catalog.
The model base URL is `https://api.aisa.one/v1`; data API operations use the server
specified in `https://aisa.one/openapi.yaml`. Keep Codex's own model settings
unchanged unless explicitly requested. Never send repository contents to an LLM
as a setup test. Current endpoint and tool-name corrections above follow the
[agent quickstart](https://aisa.one/docs/agent-quickstart.md), verified against live
MCP discovery. Existing CLI-only instructions apply only if that transport is
actually chosen; this environment uses MCP.

Before paid execution, determine the exact scope, current rate and bounded maximum
exposure and obtain authorization for that scope and cap. Reuse an existing valid
approval; setup alone does not authorize paid inference, data collection or a
full radar run. Free discovery and the free account check need no extra approval.

## License

MIT — see [LICENSE](LICENSE).
