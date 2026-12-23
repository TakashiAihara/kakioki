# kakioki

Leave visual annotations — doodles and comments — on live web UIs from a Chrome extension, sync them to a self-hosted server, and let an AI agent pull them over a CLI to improve the product.

The target app needs no instrumentation: the extension captures the viewport, you mark it up on the static image, and the result (PNG + vector marks + metadata) lands on your own server.

```mermaid
flowchart LR
  ext[Chrome extension] -->|POST annotation| srv[sync server]
  srv -->|SQLite + PNG files| disk[(data dir)]
  agent[AI agent] -->|kakioki CLI| srv
  agent -->|Read PNG, improve code| repo[app repo]
  agent -->|resolve| srv
```

## Repository layout

- `apps/extension` — Chrome MV3 extension (WXT). Popup captures the visible tab, the annotate page is a canvas editor (pen / rect / arrow / text / pin), options page holds the server config.
- `apps/server` — Bun + Hono + `bun:sqlite` sync server. Single binary via `bun build --compile`; stores annotations in SQLite and PNGs on disk.
- `apps/cli` — `kakioki` CLI for agents and humans: `list`, `show`, `resolve`, `reopen`, `delete`, `apps`.
- `packages/shared` — zod schemas shared by all three (mark types, annotation payloads, API responses).

## Quick start

### Server

```sh
KAKIOKI_TOKEN=<shared-secret> bun run --filter @kakioki/server dev
```

Listens on `PORT` (default `3000`). Data lives in `KAKIOKI_DATA_DIR` (default `./data`): a SQLite file plus one PNG per annotation.

Every `/api/*` route except `/api/health` requires `Authorization: Bearer <KAKIOKI_TOKEN>`.

### CLI

```sh
export KAKIOKI_URL=http://localhost:3000
export KAKIOKI_TOKEN=<shared-secret>

bun run --filter @kakioki/cli cli list --app fuda
bun run --filter @kakioki/cli cli show <id> --out ./shots
bun run --filter @kakioki/cli cli resolve <id>
```

Or write `~/.config/kakioki/config.json` (override the path with `KAKIOKI_CONFIG`):

```json
{ "url": "https://kakioki.example.com", "token": "<shared-secret>" }
```

Env vars win over the file, field by field. `kakioki show` downloads the annotation's PNG next to the metadata so a multimodal agent can read the image directly.

### Extension

```sh
bun install
bun run --filter @kakioki/extension build
```

Load `apps/extension/.output/chrome-mv3` as an unpacked extension in `chrome://extensions` (developer mode). Then:

1. Open the extension options page and set the server URL and token. The first save requests host permission for that origin.
2. On any web page, click the extension icon and "Annotate this page".
3. Doodle on the captured screenshot, add pins/comments, save. The extension POSTs the PNG + marks.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/health` | liveness, no auth |
| `POST /api/annotations` | create (PNG data URL base64 + marks + metadata) |
| `GET /api/annotations?app=&status=&limit=&offset=` | list (`status`: `open` default, `resolved`, `all`) |
| `GET /api/annotations/:id` | full annotation with marks |
| `GET /api/annotations/:id/image` | the PNG |
| `POST /api/annotations/:id/status` | `{ "status": "open" \| "resolved" }` |
| `DELETE /api/annotations/:id` | delete annotation and image |
| `GET /api/apps` | open/resolved counts per app |

## Development

```sh
bun install
bun run check        # typecheck + oxlint + oxfmt --check + bun test, all packages
```

- Runtime is pinned by `.mise.toml` (bun 1.3.13).
- `bun run --filter @kakioki/extension build` produces the loadable extension.
- `Dockerfile` builds a single-binary server image (`ghcr.io/<owner>/kakioki` on pushes to `main`).

## Status

Phase 1 scaffold: capture → annotate → sync → agent pull/resolve works end to end. Known gaps: the extension editor has no unit tests (DOM/canvas-bound; covered by typecheck and `wxt build` only), and annotations do not re-render on the live page — marks live on the stored image only.
