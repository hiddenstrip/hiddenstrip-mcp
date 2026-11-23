#!/usr/bin/env node
// stdout carries the MCP protocol in stdio mode; diagnostics go to stderr and
// never include the key (only the payer address).
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRuntime, buildMcpServer } from "../src/server.js";

const USAGE = `Usage: hiddenstrip-mcp [--http [--port N] [--host H] [--allow-public] [--allowed-host H:P]... [--allowed-origin URL]...]

Default: MCP over stdio.
--http            Serve MCP Streamable HTTP at /mcp instead (stateless, POST only).
--port N          HTTP port (default 8402; 0 = any free port).
--host H          Bind address (default 127.0.0.1). Non-loopback needs --allow-public.
--allow-public    Allow a non-loopback bind. Anyone who can reach it spends YOUR wallet.
--allowed-host    Extra Host header value to accept (e.g. my-box.lan:8402). Repeatable.
--allowed-origin  Extra browser Origin to accept. Repeatable. Requests with no Origin are accepted.
`;

let args;
try {
  args = parseArgs({
    options: {
      http: { type: "boolean", default: false },
      port: { type: "string" },
      host: { type: "string" },
      "allow-public": { type: "boolean", default: false },
      "allowed-host": { type: "string", multiple: true },
      "allowed-origin": { type: "string", multiple: true },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  }).values;
} catch (e) {
  process.stderr.write(`hiddenstrip-mcp: ${e.message}\n${USAGE}`);
  process.exit(2);
}
if (args.help) {
  process.stderr.write(USAGE);
  process.exit(0);
}

let runtime;
try {
  runtime = createRuntime();
} catch (e) {
  process.stderr.write(`hiddenstrip-mcp: ${e?.code === "wrapper_config_error" ? e.message : "failed to start"}\n`);
  process.exit(1);
}
const { config, signer } = runtime;
const summary =
  `${config.baseUrl} network=${config.network} max_atomic=${config.maxAtomic} daily_cap=${config.dailyCap || "off"} ` +
  `payTo_pin=${config.expectedPayTo} (${config.payToSource}) payer=${signer?.address || "none (will not pay)"}`;

if (args.http) {
  const { startHttpServer, DEFAULT_HTTP_PORT } = await import("../src/http.js");
  let port = DEFAULT_HTTP_PORT;
  if (args.port !== undefined) {
    port = Number(args.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      process.stderr.write("hiddenstrip-mcp: --port must be 0-65535\n");
      process.exit(2);
    }
  }
  try {
    const h = await startHttpServer(runtime, {
      host: args.host,
      port,
      allowPublic: args["allow-public"],
      allowedHosts: args["allowed-host"],
      allowedOrigins: args["allowed-origin"],
    });
    process.stderr.write(`hiddenstrip-mcp: ${summary} http=${h.url}\n`);
  } catch (e) {
    process.stderr.write(`hiddenstrip-mcp: ${e?.code === "wrapper_config_error" ? e.message : `could not listen: ${e?.code || "error"}`}\n`);
    process.exit(1);
  }
} else {
  process.stderr.write(`hiddenstrip-mcp: ${summary}\n`);
  await buildMcpServer(runtime).connect(new StdioServerTransport());
}
