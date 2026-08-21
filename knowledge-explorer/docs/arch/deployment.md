# Deployment

Pi Web ships as an npm package (`@agegr/pi-web`) runnable via `npx`, plus plain `next dev` /
`next start` for local development.

## Distribution

- `bin/pi-web.js` is the CLI entry (`"bin": { "pi-web": "bin/pi-web.js" }`).
  It checks the Node version, then spawns `next start` against the prebuilt `.next/`.
- npm `files` whitelist ships `bin`, `.next` (minus cache/dev/maps), `public`, configs.
- `npx @agegr/pi-web@latest` — installs nothing global, opens the browser when ready.
- Local dev: `npm run dev` (port 30141, host 127.0.0.1); `dev:lan` / `start:lan` bind 0.0.0.0.

## Ports & hostname

| Option / env | Purpose | Default |
|---|---|---|
| `--port <port>`, `-p <port>`, `PORT` | Server port | `30141` |
| `--hostname <host>`, `-H <host>`, `PI_WEB_HOSTNAME` | Bind hostname | `127.0.0.1` |
| `--no-open` / `PI_WEB_NO_OPEN=1` | Do not open a browser automatically | Browser opens |
| `PI_WEB_ALLOWED_HOSTS` | Additional exact proxy/custom hostnames (comma-separated) | Unset |
| `PI_WEB_PASSWORD` | HTTP Basic Auth (username is always `pi`) | Auth disabled |

Command-line options override the corresponding environment variables.

## Security notes

- The server listens only on `127.0.0.1` by default — the agent can execute high-privilege actions,
  so binding to a non-loopback address is an explicit opt-in.
- On a trusted LAN, require a long random `PI_WEB_PASSWORD` and never expose it in logs.
- `next.config.ts` enables `serverExternalPackages` for the pi SDK packages so they load from
  node_modules at runtime instead of being bundled.

## Session compatibility

The web app reads the same files as the TUI (`~/.pi/agent/...`), so it works against existing
agent state and both UIs can be used interchangeably. It requires Node.js >= 22.19.0.
