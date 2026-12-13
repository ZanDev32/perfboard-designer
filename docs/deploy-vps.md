# Deploying on a VPS

The site is static: HTML, hashed JS and CSS, and media in `dist/`. There is no app server and no
database. Everything the editor needs travels in the page; a share link carries the whole board in
its `#fragment`.

Short links, accounts and the MCP server over HTTP are optional extras served by the Cloudflare
Worker in `mcp/`. That Worker does not run on a plain VPS. Without it the editor works fully; only
those extras are absent.

## Requirements

- Bun 1.4 or newer.
- A static file server: nginx or Caddy, with TLS (certbot, or Caddy's own).
- The site at a domain root, `https://example.com/`. Built pages reference `/assets/...`, so a
  subdirectory needs `base` changed in `vite.config.ts` and a rebuild.

## Build

```bash
bun install --frozen-lockfile
PERFBOARD_PROJECTS_URL=off PERFBOARD_GOOGLE_CLIENT_ID=off bun run build
```

- `PERFBOARD_PROJECTS_URL=off` turns short links off, so nothing contacts the public storage.
  Share links still work: they carry the board in the URL.
- `PERFBOARD_GOOGLE_CLIENT_ID=off` turns Sign in with Google off. The public client only accepts
  `perfboarddesigner.com` and localhost anyway.
- Leave either unset only if you run your own copy of the Worker and have registered your origin
  with Google.
- Analytics lives in `assets/consent.js` (line 19). Set `MEASUREMENT_ID = ""` to ship without
  Google Analytics and without the consent banner, then build again: the file is copied from
  `assets/`, not bundled.

## A PaaS host

A build-from-repository host (Dokploy, Coolify, Railway) can run `bun run build` itself: point it
at this repository and branch `main`, and put both `PERFBOARD_*` flags in the application's
environment, since the build reads them and there is no Dockerfile to set them.

Such a host serves the output with its own static server only when it has one. Railpack reads
`package.json`'s `start` script, which here is the dev server, so override the container command
with `bun deploy/serve.ts` (`PORT` defaults to 3000): that serves `dist/` with the caching and
header policy below, byte ranges included, and nothing of the dev build.

Behind a Cloudflare tunnel the origin is plain HTTP: the tunnel terminates TLS and forwards to the
host's port 80, so an origin that redirects HTTP to HTTPS loops. Leave the host's own HTTPS and
certificate off for these domains and let Cloudflare serve TLS.

## nginx

```nginx
server {
    listen 443 ssl http2;
    server_name example.com;
    root /srv/perfboarddesigner/dist;
    index index.html;

    ssl_certificate     /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml text/plain application/xml;
    # brotli on; brotli_types text/css application/javascript application/json image/svg+xml;  # if built in

    # Hashed bundles and media never change under the same name.
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }
    # HTML revalidates, so a deploy shows at once.
    location ~ \.html$ {
        add_header Cache-Control "no-cache";
    }

    error_page 404 /404.html;
    location = /404.html { internal; }

    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    add_header Strict-Transport-Security "max-age=31536000" always;
}
```

Caddy does the same in four lines and gets certificates itself:

```
example.com {
    root * /srv/perfboarddesigner/dist
    encode zstd gzip
    header /assets/* Cache-Control "public, max-age=31536000, immutable"
    try_files {path} {path}/index.html
    file_server
}
```

Don't add a Content-Security-Policy without testing: the editor uses blob URLs, the canvas and, when
on, Google sign-in and Analytics.

## Updating

```bash
git pull
bun install --frozen-lockfile
PERFBOARD_PROJECTS_URL=off PERFBOARD_GOOGLE_CLIENT_ID=off bun run build
```

No restart. The next page load gets the new HTML, and the new bundles have new hashed names.

Do not serve `dist/` with `vite preview` in production: Vite treats `preview` as a dev command and
the build it serves then includes the testing handle (`window.__perfboard`).

## What stays off the VPS

- Short links and accounts: the Cloudflare Worker in `mcp/` (`projects.perfboarddesigner.com`).
  Build with the flags above for a copy without them.
- Short links can still work on the VPS, through a Worker of your own. `mcp/wrangler.selfhost.toml`
  deploys one under its own name and domain (`projects.` on your zone), with no
  `perfboarddesigner.com` routes and accounts off; build the site with
  `PERFBOARD_PROJECTS_URL=https://projects.example.com` (the URL its own links will name) and share
  dialog short links store there. Two limits on the Workers Free plan matter. There's no `cpu_ms`
  override, and the free ceiling is 10 ms of CPU per request: a board of about fifty parts costs
  `validate_project` and `edit_project` around 20 ms (measured; most of it `checkBoard`, then
  `computeNets`), so those calls answer `1102 Worker exceeded resource limits` until the Worker is on
  the Paid plan (30 s default). Lighter calls such as `get_project` and storing a share link still
  fit; validate a large board on the stdio server instead (`node mcp/dist/server.js`, built from a
  clean worktree at the commit you mean). And Durable Objects keep the stored projects as they are.
- The MCP endpoint over HTTP: the same Worker. On the VPS, the stdio server works for agents
  running there: `node mcp/dist/server.js`, built with `cd mcp && bun run build`.
- The MCP page (`mcp-server/index.html`) still names the public endpoint. Edit it if you host your
  own.

## Checks this build passed

- `bun install --frozen-lockfile`, then `bun run build` with both env flags off.
- No `__perfboard` anywhere in `dist/`: the test handle is dev-server only.
- Served `dist/` from a plain static server: `/`, `/app/`, `/guide/`, `/learn/`, `/mcp-server/`,
  `/privacy/`, `/view/`, `/watch/`, `/contributors/` all 200, with the expected titles.
- Editor in that build: a shared board opened, the 3D view ran, an off-board part tilted from its
  saved `lean`, the castellated adapter drew its fine-pitch pads, and no console or page errors
  appeared.
- SEO metadata (`canonical`, `og:*`, `sitemap.xml`, `robots.txt`) still names
  `perfboarddesigner.com`, and `dist/CNAME` is a GitHub Pages leftover. Change or remove them when
  the domain differs.
