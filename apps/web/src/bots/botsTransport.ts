import { createClient } from "@garage/protocol";

import { APP_VERSION } from "../branding";
import type { BotsConnectionSettings } from "./botsSettings";
import type { BotsClient } from "./botsStore";

export function createGatewayClient(settings: BotsConnectionSettings): BotsClient {
  return createClient({
    url: settings.url,
    token: settings.token,
    client: { name: "t3code-bots", version: APP_VERSION },
  });
}
