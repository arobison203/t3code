import type { BotsConnectionSettings } from "./botsSettings";
import type { BotsTransport } from "./botsStore";
import { createFakeBotsTransport } from "./fakeBotsTransport";

/** The swap point for the gateway protocol client. */
export function createBotsTransport(_settings: BotsConnectionSettings): BotsTransport {
  return createFakeBotsTransport();
}
