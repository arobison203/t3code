import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";

import { conversationKey, type ConversationRef } from "~/bots/botsModel";
import { useRightPanelStore } from "~/rightPanelStore";
import { BOTS_ENVIRONMENT_ID } from "./BotComposer";

const refs = new Map<string, ScopedThreadRef>();

/**
 * The key a bot conversation's details card and right panel use in T3's panel store, as a
 * thread's would. One object per conversation, so effects that depend on it don't rerun.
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

/** A run that can open as a tab: it has a session to read the transcript from. */
export interface OpenableRun {
  readonly sessionId: string;
  readonly title: string;
}

/** Opens a run's transcript as a tab in the conversation's right panel, and shows the panel. */
export function openBotRun(ref: ConversationRef, run: OpenableRun) {
  useRightPanelStore.getState().openBotRun(botThreadRef(ref), {
    botId: ref.botId,
    sessionId: run.sessionId,
    title: run.title,
  });
}
