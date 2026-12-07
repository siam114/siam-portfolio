/**
 * Zero-dependency local dev server.
 *
 *   npm run dev
 *
 * Serves the static site from the project root and forwards /api/* requests to
 * the Vercel-style serverless handlers in the `api` folder, so the contact form
 * also works locally (set RESEND_API_KEY in .env.local).
 */
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".pdf": "application/pdf",
};

/* Load .env.local / .env without extra packages. */
for (const name of [".env.local", ".env"]) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (!(match[1] in process.env)) process.env[match[1]] = value;
  }
}

function safePath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname.split("?")[0]);
  } catch {
    return null;
  }
  const target = path.resolve(root, "." + decoded);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

async function serveApi(req, res, pathname) {
  const name = pathname.replace(/^\/api\//, "").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const file = path.join(root, "api", name + ".mjs");
  if (!fs.existsSync(file)) {
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "API route not found" }));
    return;
  }
  try {
    const mod = await import(pathToFileURL(file).href + "?t=" + Date.now());
    const handler = mod.default || mod.handler;
    if (typeof handler !== "function") throw new Error("No default export in api/" + name + ".mjs");
    await handler(req, res);
  } catch (error) {
    console.error("[api]", error);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Server error" }));
    }
  }
}

async function serveStatic(req, res, pathname) {
  let target = safePath(pathname);
  if (!target) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  let stat = await fsp.stat(target).catch(() => null);
  if (stat && stat.isDirectory()) {
    target = path.join(target, "index.html");
    stat = await fsp.stat(target).catch(() => null);
  }

  if (!stat || !stat.isFile()) {
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      "<!doctype html><meta charset=\"utf-8\"><title>404</title>" +
        "<h1>404 — Not found</h1><p><a href=\"/\">Back to home</a></p>"
    );
    return;
  }

  const type = MIME[path.extname(target).toLowerCase()] || "application/octet-stream";
  const headers = {
    "Content-Type": type,
    "Cache-Control": "no-cache",
    "Content-Length": stat.size,
  };
  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(target)
    .on("error", () => res.destroy())
    .pipe(res);
}

const server = http.createServer(async (req, res) => {
  const pathname = (req.url || "/").split("?")[0];
  try {
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      await serveApi(req, res, pathname);
    } else {
      await serveStatic(req, res, pathname);
    }
  } catch (error) {
    console.error("[server]", error);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal server error");
    }
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log("Local site: http://127.0.0.1:" + port);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error("Port " + port + " is already in use. Try: $env:PORT=3001; npm run dev");
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
