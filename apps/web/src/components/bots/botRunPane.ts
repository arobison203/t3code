import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { Run } from "@garage/protocol";
import { ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";

import { conversationKey, type ConversationRef } from "~/bots/botsModel";
import { useRightPanelStore } from "~/rightPanelStore";
import { BOTS_ENVIRONMENT_ID } from "./BotComposer";

const refs = new Map<string, ScopedThreadRef>();

/**
 * The key a bot conversation's details card and right pane use in T3's panel store, as a thread's
 * would. One object per conversation, so effects that depend on it don't rerun.
 */
export function botThreadRef(ref: ConversationRef): ScopedThreadRef {
  const key = conversationKey(ref);
  let scoped = refs.get(key);
  if (!scoped) {
    scoped = scopeThreadRef(
      BOTS_ENVIRONMENT_ID,
      ThreadId.make(`conversation:${ref.botId}/${ref.conversationId}`),
    );
    refs.set(key, scoped);
  }
  return scoped;
}

/** The run a conversation's pane shows. Without one the pane lists the bot's runs. */
export type ShownRun = Pick<Run, "sessionId" | "kind" | "name" | "startedAt"> & {
  readonly sessionId: string;
};

export const useBotRunPaneStore = create<{
  readonly shown: Readonly<Record<string, ShownRun>>;
  readonly setShown: (ref: ConversationRef, run: ShownRun | null) => void;
}>()((set) => ({
  shown: {},
  setShown: (ref, run) =>
    set((state) => {
      const { [conversationKey(ref)]: _previous, ...rest } = state.shown;
      return { shown: run ? { ...rest, [conversationKey(ref)]: run } : rest };
    }),
}));

/** Shows a run's transcript in the conversation's right pane, opening the pane. */
export function openBotRun(ref: ConversationRef, run: ShownRun) {
  useBotRunPaneStore.getState().setShown(ref, run);
  useRightPanelStore.getState().show(botThreadRef(ref));
}
