# Handoff: Perfboard Designer on the VPS

For an omp agent picking this up on the server. Read CLAUDE.md and ARCHITECTURE.md first; they are
accurate as of HEAD `34c3b91`. This file is deliberately uncommitted.

## Where things stand

The site is static (Vite multi-page build into `dist/`), toolchain is Bun 1.4+. No app server, no
database, no test suite by design. Do not add a test framework; check changes in a real browser
(`docs/testing-with-agents.md`).

Recent work on top of upstream:

| Commit | What |
|---|---|
| `83bcaa2` | Bun toolchain (`bun.lock` replaces both package-lock files); a definition's fine-pitch `pads` drawn, modelled and reported by MCP `get_part` (the 2.0 mm 2x10 adapter shows its real pad pitch) |
| `43da24e` | `wire-under-part` check judges only bodies known to sit flush (chips not in female headers, or a definition with `wiresUnder: false`); judging everything added 20 false warnings to shipped examples |
| `85b0abd` | 3D tilt (`lean`, [pitch, roll] degrees) on a placed part, with `[` `]` `,` `.` shortcuts and MCP `update_part lean` |
| `3696c63` | Tilt limited to parts off the board; editor keys ignore an on-board part, MCP refuses it |
| `34c3b91` | `docs/deploy-vps.md`; `assets/consent.js` treats an empty `MEASUREMENT_ID` as analytics off |

Also already in: a jumper's saved `gauge` (AWG) and `insulation`, with length and current rating
derived (`wire-length.ts`, `wire-gauge.ts`); the checks fix above; `docs/sub-grid-milestone.md`
records that phase B shipped and the PCB board type (D) is gated.

## Build and run here

```bash
bun install --frozen-lockfile
bun run lint          # eslint ./src --ext .ts,.tsx
bun run typecheck     # tsc
bun run build         # tsc + learn-links check + vite build
bun run start         # dev server, http://localhost:3000/app/
```

For the server bundle (no contact with the public services):

```bash
PERFBOARD_PROJECTS_URL=off PERFBOARD_GOOGLE_CLIENT_ID=off bun run build
```

Serve `dist/` with nginx or Caddy at the domain root. `docs/deploy-vps.md` has the config,
caching and headers. Do not use `vite preview` in production: Vite treats it as a dev command and
the served build then includes `window.__perfboard`.

Analytics: `assets/consent.js` line 19. Empty `MEASUREMENT_ID` means no banner, no Google request,
and `window.perfboardConsent` is a no-op. Remember to rebuild after editing it (it is copied from
`assets/`, not bundled).

## Verifying a change

1. `bun run lint && bun run typecheck && bun run build`, plus `cd mcp && bun run typecheck && bun run build` when the MCP changed.
2. Every example under `examples/` through the reader, nets and checks. There is no runner; bundle a
   throwaway script outside the repo with esbuild, for example:
   ```bash
   ./node_modules/.bin/esbuild /tmp/audit.ts --bundle --platform=node --format=esm --outfile=/tmp/audit.mjs
   node /tmp/audit.mjs
   ```
   importing `src/project-file/read-project-file`, `nets` and `board-checks`. The expected counts for
   the two `board-checks-*.json` boards are in `docs/testing-with-agents.md`.
3. The built MCP: drive `mcp/dist/server.js` over stdio with a throwaway client, call
   `validate_project`, `get_part`, `edit_project`.
4. The editor: `bun run start`, open `examples/*.json` through a `#name=...&json=...` link, close the
   tour, use `window.__perfboard` (dev only: `parts()`, `nets()`, `describe()`, `holeToScreen`,
   `partToScreen`, `settled()`).

## Known state and gotchas

- The hosted MCP (`mcp.perfboarddesigner.com`) and the Cloudflare Worker run an older build, so agents
  there lack `pads`, `lean`, `gauge`, `insulation` and the check fix until redeployed.
- `lean` is stored on `placedIcs` and `placedAdvancedComponents` only, off-board parts only. A part
  that leans and is then dragged onto the board keeps the saved value; edits are refused, nothing is
  wiped silently.
- `bun run format:check` fails on ~521 files, pre-existing. Do not run `bun run format`.
- Built pages reference `/assets/...` from the domain root. Subdirectory hosting needs `base` in
  `vite.config.ts`.
- SEO tags, `sitemap.xml`, `robots.txt` and `dist/CNAME` still name perfboarddesigner.com.
- Branches `task/z-clearance` and `task/wire-meta` are merged; their worktrees were removed. Delete
  the branches when convenient.
- `examples/board-checks-*.json` each carry one deliberate instance of every check, labelled by hole
  notes and listed in the board description. Keep them current when a check changes.

## Open items

1. Redeploy the Cloudflare Worker and MCP when the VPS build is accepted, so agents see the new
   fields. That release is coupled: file readers in the Worker must know the fields they serve.
2. `docs/sub-grid-milestone.md`: phase B done; the PCB board type (D) waits on its gate. Phase C is
   recommended against.
3. The DISA main unit board (external project, `p=disa-main-unit-v8`) has its class A additions in the
   off-board margin; four crossing notes remain, all insulated jumpers.
