import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { createMemoryStorage, resolveStorage } from "../lib/storage";
import { conversationKey } from "./botsModel";

/** Unsent composer text per bot conversation, by `conversationKey`. Kept apart from T3's thread drafts. */
interface BotDraftState {
  readonly drafts: Readonly<Record<string, string>>;
  setDraft: (key: string, text: string) => void;
}

export const useBotDraftStore = create<BotDraftState>()(
  persist(
    (set) => ({
      drafts: {},
      setDraft: (key, text) =>
        set((state) => {
          if ((state.drafts[key] ?? "") === text) return state;
          const { [key]: _previous, ...rest } = state.drafts;
          return { drafts: text ? { ...rest, [key]: text } : rest };
        }),
    }),
    {
      name: "garage:bot-drafts:v1",
      storage: createJSONStorage(() => {
        try {
          return resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
        } catch {
          return createMemoryStorage();
        }
      }),
      partialize: (state) => ({ drafts: state.drafts }),
    },
  ),
);

/**
 * The drafts of a bot's conversations that hold more than whitespace, leaving out the one on
 * screen: its composer already shows it, as a thread's row leaves out the open thread's draft.
 */
export function botDraftKeys(
  drafts: Readonly<Record<string, string>>,
  botId: string,
  shownKey: string | null,
): string[] {
  const prefix = conversationKey({ botId, conversationId: "" });
  return Object.keys(drafts).filter(
    (key) => key.startsWith(prefix) && key !== shownKey && drafts[key]?.trim(),
  );
}

export function discardBotDrafts(keys: ReadonlyArray<string>) {
  const { setDraft } = useBotDraftStore.getState();
  for (const key of keys) setDraft(key, "");
}
