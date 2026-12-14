import { useSyncExternalStore } from "react";

import { EMPTY_BOTS_SNAPSHOT, type BotsSnapshot } from "./botsModel";
import { useBotsConnectionSettings, type BotsConnectionSettings } from "./botsSettings";
import { createBotsStore, type BotsStore } from "./botsStore";
import { createGatewayClient } from "./botsTransport";

let current: { readonly key: string; readonly store: BotsStore } | null = null;

function storeFor(settings: BotsConnectionSettings): BotsStore {
  const key = JSON.stringify([settings.url, settings.token]);
  if (current?.key !== key)
    current = { key, store: createBotsStore(() => createGatewayClient(settings)) };
  return current.store;
}

/** The gateway connection for the saved settings, or null until they are entered. */
export function useBotsStore(): BotsStore | null {
  const [settings] = useBotsConnectionSettings();
  return settings ? storeFor(settings) : null;
}

const subscribeNothing = () => () => {};

/**
 * Subscribing keeps the connection open. `select` returns a primitive or a part of the snapshot
 * as is, so a streaming reply re-renders only what reads that conversation.
 */
export function useBotsSnapshot<T>(store: BotsStore | null, select: (snapshot: BotsSnapshot) => T) {
  const read = () => select(store?.getSnapshot() ?? EMPTY_BOTS_SNAPSHOT);
  return useSyncExternalStore(store?.subscribe ?? subscribeNothing, read, read);
}
