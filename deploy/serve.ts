// Static file server for hosts that run the build themselves and have no web server of
// their own (Dokploy's Railpack app: `bun run build`, then this).
//
// It carries the policy docs/deploy-vps.md gives for nginx: hashed files cached forever, HTML
// revalidating, a real 404, byte ranges so the demo video seeks. Bun only, no dependencies.
//   PORT=3000 bun deploy/serve.ts
const root = new URL("../dist/", import.meta.url).pathname;
const port = Number(process.env.PORT ?? 3000);

const types: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "application/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  wasm: "application/wasm",
  mp4: "video/mp4",
  webm: "video/webm",
};

// Pages are directories with an index.html (/app/, /learn/<article>/).
async function resolve(path: string): Promise<string | null> {
  const candidates =
    path.endsWith("/")
      ? [path + "index.html"]
      : [path, path + "/index.html", path + ".html"];
  for (const candidate of candidates) {
    if (await Bun.file(root + candidate).exists()) return candidate;
  }
  return null;
}

Bun.serve({
  port,
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }

    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    // Nothing may reach outside dist/.
    if (path.includes("\0") || path.includes("\\") || path.split("/").includes("..")) {
      return new Response("Bad request", { status: 400 });
    }

    const found = await resolve(path);
    const served = found ?? "/404.html";
    const file = Bun.file(root + served);
    const h = {
      "Content-Type": types[served.slice(served.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      // Hashed bundles and media never change under the same name; HTML revalidates.
      "Cache-Control": served.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : served.endsWith(".html")
          ? "no-cache"
          : "public, max-age=3600",
    };
    const status = found ? 200 : 404;

    // Byte ranges: the demo video seeks, and some browsers ask before playing.
    const range = request.headers.get("range");
    const size = file.size;
    const match = range && /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && status === 200) {
      const start = match[1] ? Number(match[1]) : size - Number(match[2]);
      const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (start >= 0 && start <= end && start < size) {
        return new Response(file.slice(start, end + 1), {
          status: 206,
          headers: {
            ...h,
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${start}-${end}/${size}`,
          },
        });
      }
      return new Response("Range not satisfiable", {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }

    return new Response(file, { status, headers: h });
  },
});

console.log(`serving dist/ on :${port}`);
