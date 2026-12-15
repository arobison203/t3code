// Envelope-level decoding. Receivers check the envelope and ignore what they
// don't know, so newer peers can add fields, ops and events.
import type { ServerFrame } from "./messages.ts";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isSeq = (v: unknown, min: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;

function envelopeOk(f: Obj): boolean {
  switch (f["type"]) {
    case "welcome":
      return isStr(f["stream"]) && isSeq(f["seq"], 0) && typeof f["resumed"] === "boolean";
    case "bye":
      return isStr(f["code"]) && typeof f["retry"] === "boolean";
    case "response":
      if (!isStr(f["id"]) || !isStr(f["op"])) return false;
      if (f["ok"] === true) return isObj(f["result"]);
      if (f["ok"] === false) {
        const e = f["error"];
        return isObj(e) && isStr(e["code"]) && isStr(e["message"]);
      }
      return false;
    case "event":
      return isSeq(f["seq"], 1) && isStr(f["event"]) && isObj(f["data"]);
    default:
      return false;
  }
}

/**
 * Decode a frame from the server, or null if its envelope is not one we know.
 * Only the envelope is checked: an event's `event` name or a response's error
 * code may be one this version doesn't know.
 */
export function parseServerFrame(raw: string): ServerFrame | null {
  let f: unknown;
  try {
    f = JSON.parse(raw);
  } catch {
    return null;
  }
  return isObj(f) && envelopeOk(f) ? (f as unknown as ServerFrame) : null;
}

/**
 * Apply a `message.delta` to a draft's text. Returns null when `offset` is past
 * the end of `text` (a delta was missed); refetch the conversation's history then.
 */
export function applyDelta(text: string, delta: { offset: number; append: string }): string | null {
  if (delta.offset > text.length) return null;
  return text.slice(0, delta.offset) + delta.append;
}
