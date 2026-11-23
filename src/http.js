// Opt-in Streamable HTTP transport (stateless, JSON responses).
//
// WHO THIS IS FOR: the key owner, on their own machine or their own private
// host. Anyone who can reach this endpoint can make it sign payments with the
// key in this process's env. It binds to 127.0.0.1 by default; a non-loopback
// bind needs --allow-public and prints a warning. HiddenStrip does not host one.
import http from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildMcpServer } from "./server.js";
import { ConfigError } from "./config.js";

export const DEFAULT_HTTP_HOST = "127.0.0.1";
export const DEFAULT_HTTP_PORT = 8402;
export const MCP_PATH = "/mcp";
const MAX_BODY_BYTES = 1024 * 1024;

export function isLoopbackHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

function hostPort(host, port) {
  const h = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${h}:${port}`.toLowerCase();
}

function jsonRpcError(res, status, message) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Start the HTTP transport. Returns { server, url, host, port, allowedHosts, allowedOrigins, close }.
 * Host and Origin are validated on every request (DNS-rebinding protection,
 * per the MCP Streamable HTTP transport security warning).
 */
export async function startHttpServer(runtime, opts = {}) {
  const host = opts.host || DEFAULT_HTTP_HOST;
  const requestedPort = opts.port ?? DEFAULT_HTTP_PORT;
  const loopback = isLoopbackHost(host);
  if (!loopback && !opts.allowPublic) {
    throw new ConfigError(
      `refusing to bind ${host}: anyone who can reach this server can spend the configured wallet. ` +
        "Bind 127.0.0.1 (default), or pass --allow-public if you really mean it.",
    );
  }
  const warn = opts.warn || ((m) => process.stderr.write(`${m}\n`));

  const httpServer = http.createServer();
  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(requestedPort, host, resolve);
  });
  const port = httpServer.address().port;

  const allowedHosts = new Set([hostPort(host, port), ...(opts.allowedHosts || []).map((h) => h.toLowerCase())]);
  const allowedOrigins = new Set((opts.allowedOrigins || []).map((o) => o.toLowerCase().replace(/\/$/, "")));
  if (loopback) {
    for (const h of ["127.0.0.1", "localhost", "[::1]"]) {
      allowedHosts.add(`${h}:${port}`);
      allowedOrigins.add(`http://${h}:${port}`);
    }
  }
  if (!loopback) {
    warn(
      `hiddenstrip-mcp: WARNING: listening on ${host}:${port} beyond loopback. Every client that can reach it ` +
        "spends YOUR wallet's USDC. Put it behind your own auth/firewall; HiddenStrip does not host or protect this endpoint.",
    );
  }

  httpServer.on("request", async (req, res) => {
    try {
      const reqHost = String(req.headers.host || "").toLowerCase();
      if (!allowedHosts.has(reqHost)) return jsonRpcError(res, 403, "Forbidden: Host header not allowed");
      const origin = req.headers.origin;
      if (origin !== undefined && !allowedOrigins.has(String(origin).toLowerCase().replace(/\/$/, ""))) {
        return jsonRpcError(res, 403, "Forbidden: Origin not allowed");
      }
      const path = new URL(req.url || "/", "http://x").pathname;
      if (path !== MCP_PATH) return jsonRpcError(res, 404, "Not found");
      if (req.method !== "POST") {
        res.setHeader("allow", "POST");
        return jsonRpcError(res, 405, "Method not allowed (stateless server: POST only)");
      }
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return jsonRpcError(res, e?.status === 413 ? 413 : 400, e?.status === 413 ? "Request body too large" : "Parse error");
      }
      const mcp = buildMcpServer(runtime);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        transport.close();
        mcp.close();
      });
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      if (!res.headersSent) jsonRpcError(res, 500, "Internal error");
    }
  });

  return {
    server: httpServer,
    host,
    port,
    url: `http://${hostPort(host, port)}${MCP_PATH}`,
    allowedHosts: [...allowedHosts],
    allowedOrigins: [...allowedOrigins],
    close: () => new Promise((r) => httpServer.close(r)),
  };
}
