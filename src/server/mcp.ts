// The MCP server Claude reads Today from, for a widget on the owner's phone:
// JSON-RPC over POST (MCP's Streamable HTTP transport), with one read-only
// tool. It keeps no state between requests and never streams, which MCP
// allows, so it needs no library. https://modelcontextprotocol.io/specification

import type { Today } from "../shared/types.ts";
import { isRecord, object, optional, string } from "./parse.ts";

/** The versions of MCP whose messages are the ones below, newest first. */
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18"];

const TODAY_TOOL = {
  name: "get_today",
  title: "Today's pacts",
  description:
    "The owner's Today in Pact: the date, and sections of pacts. needs-action: nights with no data and recent misses. must-do: Missed if left today. could-do: open, but can wait. coming-up: not open yet. Amounts are in cents.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

interface McpMessage {
  method: string;
  /** Left out of a notification, which takes no answer. */
  id?: string | number;
  params?: Record<string, unknown>;
}

export const parseMcpMessage = object<McpMessage>({
  method: string,
  id: optional((value) => (typeof value === "string" || typeof value === "number" ? value : null)),
  params: optional((value) => (isRecord(value) ? value : null)),
});

/**
 * Whether Pact speaks the version in a request's MCP-Protocol-Version header;
 * it may be left out. Refusing one with a 400 tells a newer client to fall
 * back to `initialize`.
 */
export function speaksMcpVersion(header: string | undefined): boolean {
  return header === undefined || PROTOCOL_VERSIONS.includes(header);
}

/** Answers one MCP message, or null for a notification. */
export function answerMcp({ id, method, params = {} }: McpMessage, today: () => Today): object | null {
  if (id === undefined) return null;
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
