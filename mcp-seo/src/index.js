#!/usr/bin/env node
// Точка входа. По умолчанию stdio (Claude Desktop / Claude Code).
// С флагом --http поднимает Streamable HTTP для кастомного коннектора в claude.ai.
import { randomUUID, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";

const useHttp = process.argv.includes("--http") || process.env.MCP_TRANSPORT === "http";

if (!useHttp) {
  await createServer().connect(new StdioServerTransport());
} else {
  const port = Number(process.env.PORT || 8787);
  const secret = process.env.MCP_SECRET;
  if (!secret || secret.length < 24) {
    console.error("Для HTTP-режима задайте MCP_SECRET (случайная строка от 24 символов). Пример: openssl rand -hex 24");
    process.exit(1);
  }
  const expected = Buffer.from(`/mcp/${secret}`);
  const sessions = new Map();

  http
    .createServer(async (req, res) => {
      const path = Buffer.from((req.url || "").split("?")[0]);
      if (path.length !== expected.length || !timingSafeEqual(path, expected)) {
        res.writeHead(404).end();
        return;
      }
      try {
        const sid = req.headers["mcp-session-id"];
        let transport = sid ? sessions.get(sid) : undefined;
        if (!transport) {
          if (req.method !== "POST") {
            res.writeHead(400).end("No session");
            return;
          }
          transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (id) => sessions.set(id, transport),
          });
          transport.onclose = () => transport.sessionId && sessions.delete(transport.sessionId);
          await createServer().connect(transport);
        }
        await transport.handleRequest(req, res);
      } catch (err) {
        console.error(err);
        if (!res.headersSent) res.writeHead(500).end("Internal error");
      }
    })
    .listen(port, () => console.error(`SEO MCP слушает http://0.0.0.0:${port}/mcp/<MCP_SECRET>`));
}
