#!/usr/bin/env node
/**
 * Local Helia IPFS node used to store milestone proof documents.
 *
 * Runs an offline, content-addressed Helia node (no libp2p, blocks persisted
 * on disk) and exposes a small HTTP API the TrustLance frontend can call:
 *
 *   GET  /api/v1/health          -> node status
 *   POST /api/v1/add             -> add raw file bytes, returns the CID
 *   GET  /api/v1/info/:cid       -> metadata for an uploaded file
 *   GET  /api/v1/cat/:cid        -> stream the stored file back
 *
 * Start it from the `trustlance/` folder with `pnpm ipfs`.
 *
 * Environment variables (all optional):
 *   IPFS_HOST               bind address (default 127.0.0.1)
 *   IPFS_PORT               HTTP port (default 8787)
 *   IPFS_DATA_DIR           storage folder (default <trustlance>/.ipfs)
 *   IPFS_MAX_UPLOAD_BYTES   max upload size (default 25 MiB)
 *   IPFS_ALLOWED_ORIGINS    comma separated CORS origins
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

import { unixfs } from "@helia/unixfs";
import { FsBlockstore } from "blockstore-fs";
import { createHeliaLight } from "helia/light";
import { CID } from "multiformats/cid";

const PROJECT_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);

const DATA_DIR = resolve(
  process.env.IPFS_DATA_DIR ?? join(PROJECT_ROOT, ".ipfs"),
);
const BLOCKSTORE_DIR = join(DATA_DIR, "blocks");
const INDEX_FILE = join(DATA_DIR, "uploads.json");

const HOST = process.env.IPFS_HOST ?? "127.0.0.1";
const PORT = Number(process.env.IPFS_PORT ?? 8787);
const MAX_UPLOAD_BYTES = Number(
  process.env.IPFS_MAX_UPLOAD_BYTES ?? 25 * 1024 * 1024,
);

const CONFIGURED_ORIGINS = (process.env.IPFS_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
// When no origins are configured, accept any local dev server on any port.
const ALLOWED_ORIGINS =
  CONFIGURED_ORIGINS.length > 0
    ? new Set(CONFIGURED_ORIGINS)
    : null;
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function isAllowedOrigin(origin) {
  if (!origin) {
    return false;
  }

  if (ALLOWED_ORIGINS) {
    return ALLOWED_ORIGINS.has(origin);
  }

  try {
    const url = new URL(origin);

    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      LOCAL_HOSTNAMES.has(url.hostname)
    );
  } catch {
    return false;
  }
}

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

// ============================================================
// UPLOAD INDEX (CID -> original file metadata)
// ============================================================

/** @type {Map<string, { cid: string, name: string, type: string, size: number, uploadedAt: string }>} */
let uploads = new Map();
let indexWriteQueue = Promise.resolve();

async function loadIndex() {
  try {
    const parsed = JSON.parse(await readFile(INDEX_FILE, "utf8"));

    if (parsed !== null && typeof parsed === "object") {
      uploads = new Map(Object.entries(parsed));
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`[ipfs] could not read ${INDEX_FILE}:`, error.message);
    }
  }
}

function persistIndex() {
  const snapshot = JSON.stringify(Object.fromEntries(uploads), null, 2);

  indexWriteQueue = indexWriteQueue
    .then(async () => {
      const tempFile = `${INDEX_FILE}.tmp`;
      await writeFile(tempFile, snapshot);
      await rename(tempFile, INDEX_FILE);
    })
    .catch((error) => {
      console.error("[ipfs] could not persist upload index:", error);
    });

  return indexWriteQueue;
}

// ============================================================
// HTTP HELPERS
// ============================================================

function corsHeaders(request) {
  const origin = request.headers.origin;

  if (!isAllowedOrigin(origin)) {
    return {};
  }

  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "origin",
  };
}

function sendJson(request, response, statusCode, body) {
  const payload = JSON.stringify(body);

  response.writeHead(statusCode, {
    ...corsHeaders(request),
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });

  response.end(payload);
}

async function readBody(request, maxBytes) {
  const declaredLength = Number(request.headers["content-length"] ?? 0);

  if (declaredLength > maxBytes) {
    throw new HttpError(
      413,
      `File is too large. The limit is ${maxBytes} bytes.`,
    );
  }

  const chunks = [];
  let total = 0;

  for await (const chunk of request) {
    total += chunk.length;

    if (total > maxBytes) {
      throw new HttpError(
        413,
        `File is too large. The limit is ${maxBytes} bytes.`,
      );
    }

    chunks.push(chunk);
  }

  if (total === 0) {
    throw new HttpError(400, "Request body is empty.");
  }

  return Buffer.concat(chunks, total);
}

function sanitizeFileName(value) {
  const base = String(value ?? "")
    .split(/[\\/]/)
    .pop();
  const cleaned = String(base ?? "")
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim()
    .slice(0, 160);

  return cleaned || `milestone-proof-${Date.now()}`;
}

function parseCid(value) {
  try {
    return CID.parse(value);
  } catch {
    throw new HttpError(400, `"${value}" is not a valid IPFS CID.`);
  }
}

function contentDisposition(fileName) {
  const asciiName = fileName
    .replace(/[^\u0020-\u007e]/g, "_")
    .replace(/["\\]/g, "_");

  return `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

// ============================================================
// ROUTES
// ============================================================

async function handleAdd(request, response, url) {
  const name = sanitizeFileName(url.searchParams.get("filename"));
  const type = (url.searchParams.get("type") || "application/octet-stream")
    .slice(0, 120);
  const bytes = await readBody(request, MAX_UPLOAD_BYTES);

  const cid = await unixfsFs.addBytes(bytes);
  const cidString = cid.toString();

  const record = {
    cid: cidString,
    name,
    type,
    size: bytes.byteLength,
    uploadedAt: new Date().toISOString(),
  };

  uploads.set(cidString, record);
  await persistIndex();

  console.log(
    `[ipfs] added "${name}" (${bytes.byteLength} bytes) -> ${cidString}`,
  );

  sendJson(request, response, 201, record);
}

async function handleInfo(request, response, rawCid) {
  const cid = parseCid(rawCid);
  const record = uploads.get(cid.toString());

  if (!record) {
    throw new HttpError(
      404,
      "No metadata for this CID on the local IPFS node.",
    );
  }

  sendJson(request, response, 200, record);
}

async function handleCat(request, response, rawCid) {
  const cid = parseCid(rawCid);
  const record = uploads.get(cid.toString());

  let stats;

  try {
    stats = await unixfsFs.stat(cid);
  } catch {
    throw new HttpError(
      404,
      "This CID is not available in the local IPFS blockstore.",
    );
  }

  const fileName = record?.name ?? cid.toString();

  response.writeHead(200, {
    ...corsHeaders(request),
    "content-type": record?.type || "application/octet-stream",
    "content-length": String(stats.size),
    "content-disposition": contentDisposition(fileName),
    "cache-control": "public, max-age=31536000, immutable",
  });

  const stream = Readable.from(unixfsFs.cat(cid));

  stream.on("error", (error) => {
    console.error(`[ipfs] failed to stream ${cid.toString()}:`, error);
    response.destroy(error);
  });

  stream.pipe(response);
}

async function handleRequest(request, response) {
  const url = new URL(
    request.url ?? "/",
    `http://${request.headers.host ?? "localhost"}`,
  );
  const { pathname } = url;

  if (request.method === "OPTIONS") {
    response.writeHead(204, corsHeaders(request));
    response.end();
    return;
  }

  if (pathname === "/" && request.method === "GET") {
    sendJson(request, response, 200, {
      node: "helia-light",
      dataDir: DATA_DIR,
      uploads: uploads.size,
      endpoints: [
        "GET /api/v1/health",
        "POST /api/v1/add?filename=<name>&type=<mime>",
        "GET /api/v1/info/:cid",
        "GET /api/v1/cat/:cid",
      ],
    });
    return;
  }

  if (pathname === "/api/v1/health" && request.method === "GET") {
    sendJson(request, response, 200, {
      ok: true,
      node: "helia-light",
      dataDir: DATA_DIR,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      uploads: uploads.size,
    });
    return;
  }

  if (pathname === "/api/v1/add" && request.method === "POST") {
    await handleAdd(request, response, url);
    return;
  }

  const infoMatch = pathname.match(/^\/api\/v1\/info\/(.+)$/);

  if (infoMatch && request.method === "GET") {
    await handleInfo(
      request,
      response,
      decodeURIComponent(infoMatch[1]),
    );
    return;
  }

  const catMatch = pathname.match(/^\/api\/v1\/cat\/(.+)$/);

  if (catMatch && request.method === "GET") {
    await handleCat(
      request,
      response,
      decodeURIComponent(catMatch[1]),
    );
    return;
  }

  throw new HttpError(404, `No route for ${request.method} ${pathname}`);
}

// ============================================================
// STARTUP
// ============================================================

await mkdir(BLOCKSTORE_DIR, { recursive: true });
await loadIndex();

const blockstore = new FsBlockstore(BLOCKSTORE_DIR);
const helia = await createHeliaLight({ blockstore }).start();
const unixfsFs = unixfs(helia);

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    const statusCode =
      error instanceof HttpError ? error.statusCode : 500;

    if (statusCode >= 500) {
      console.error("[ipfs] request failed:", error);
    }

    if (response.headersSent) {
      response.destroy(error);
      return;
    }

    sendJson(request, response, statusCode, {
      error: error.message ?? "Unexpected IPFS node error.",
    });
  });
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `[ipfs] port ${PORT} is already in use. Stop the other process or set IPFS_PORT.`,
    );
  } else {
    console.error("[ipfs] server error:", error);
  }

  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(
    `[ipfs] local Helia node listening on http://${HOST}:${PORT}`,
  );
  console.log(`[ipfs] blocks stored in ${BLOCKSTORE_DIR}`);
  console.log(
    `[ipfs] allowed origins: ${
      ALLOWED_ORIGINS
        ? [...ALLOWED_ORIGINS].join(", ")
        : "any localhost origin"
    }`,
  );
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`\n[ipfs] ${signal} received, shutting down...`);

  server.close();

  try {
    await helia.stop();
  } catch (error) {
    console.error("[ipfs] error while stopping Helia:", error);
  }

  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
