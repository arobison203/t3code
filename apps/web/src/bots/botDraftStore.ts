import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { createMemoryStorage, resolveStorage } from "../lib/storage";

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
