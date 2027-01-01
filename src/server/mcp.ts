// The MCP server Claude reads Today from, for a widget on the owner's phone:
// JSON-RPC over POST (MCP's Streamable HTTP transport), with one read-only
// tool. It keeps no state between requests and never streams, which MCP
// allows, so it needs no library. https://modelcontextprotocol.io/specification

import type { Today } from "../shared/types.ts";
import { isRecord } from "./parse.ts";

/** The versions of MCP whose messages are the ones below, newest first. */
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

const TODAY_TOOL = {
  name: "get_today",
  title: "Today's pacts",
  description:
    "The owner's Today in Pact: the date, and sections of pacts. needs-action: nights with no data and recent misses. must-do: Missed if left today. could-do: open, but can wait. coming-up: not open yet. Amounts are in cents.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

/** Answers one MCP message, or null for a notification, which takes no answer. */
export function answerMcp(message: unknown, today: () => Today): object | null {
  if (!isRecord(message) || typeof message.method !== "string") {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  }
  const { id, method } = message;
  if (id === undefined) return null;
  const params = isRecord(message.params) ? message.params : {};
  const result = (value: object) => ({ jsonrpc: "2.0", id, result: value });
  const error = (code: number, text: string) => ({ jsonrpc: "2.0", id, error: { code, message: text } });
  switch (method) {
    case "initialize":
      return result({
        protocolVersion:
          PROTOCOL_VERSIONS.find((version) => version === params.protocolVersion) ?? PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "Pact", version: "1.0.0" },
      });
    case "ping":
      return result({});
    case "tools/list":
      return result({ tools: [TODAY_TOOL] });
    case "tools/call": {
      if (params.name !== TODAY_TOOL.name) return error(-32602, "Unknown tool");
      // Only what the widget shows: no alerts, nothing waiting for approval, no yesterday.
      const { date, sections } = today();
      const answer = { date, sections };
      return result({ content: [{ type: "text", text: JSON.stringify(answer) }], structuredContent: answer });
    }
    default:
      return error(-32601, "Method not found");
  }
}
