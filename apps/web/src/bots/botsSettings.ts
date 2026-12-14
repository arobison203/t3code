import * as Schema from "effect/Schema";

import { useLocalStorage } from "../hooks/useLocalStorage";

/**
 * Kept in this window's localStorage. The desktop app serves both the bundled frontend and a
 * custom build folder from the same origin, so the values survive switching frontends; the
 * desktop's own client settings are a fixed schema the installed app owns.
 */
const STORAGE_KEY = "garage:bots-connection:v1";

const BotsConnectionSettingsSchema = Schema.NullOr(
  Schema.Struct({ url: Schema.String, token: Schema.String }),
);

export type BotsConnectionSettings = NonNullable<typeof BotsConnectionSettingsSchema.Type>;

export function useBotsConnectionSettings() {
  return useLocalStorage(STORAGE_KEY, null, BotsConnectionSettingsSchema);
}

export function isGatewayUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "ws:" || url.protocol === "wss:") && url.host.length > 0;
  } catch {
    return false;
  }
}

/** A page served over HTTPS (the hosted web app) can't open a plain `ws://` socket off-machine. */
export function isBlockedInsecureGateway(value: string): boolean {
  if (typeof location === "undefined" || location.protocol !== "https:") return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "ws:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}
