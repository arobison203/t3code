import { markdownPlainText } from "../components/chat/timelineMinimapItems";
import { setNotificationBadge, unlockNotificationAudio } from "../threadNotifications";
import { conversationKey, type ConversationRef } from "./botsModel";
import { playBotSound } from "./botsSounds";
import type { BotNotification, BotsStore } from "./botsStore";

let shownConversation: string | null = null;

/** The conversation this window shows, so its own messages stay quiet while it has focus. */
export function setShownBotConversation(ref: ConversationRef | null) {
  shownConversation = ref ? conversationKey(ref) : null;
}

export const windowFocused = () => document.visibilityState === "visible" && document.hasFocus();

/**
 * Presents the gateway's `notify` for each bot message, independent of T3 Code's own notification
 * setting. The badge counts what arrived while no window had focus, beside T3 Code's count.
 */
export function startBotNotifications(store: BotsStore, open: (ref: ConversationRef) => void) {
  const shown = new Set<Notification>();
  let badge = 0;
  const clear = () => {
    for (const notification of shown) notification.close();
    shown.clear();
    badge = 0;
    setNotificationBadge(0, "bots");
  };

  const present = ({ message, notify }: BotNotification) => {
    if (windowFocused() && shownConversation === conversationKey(message)) return;
    if (notify.sound) void playBotSound(notify.sound);
    if (notify.badge && !windowFocused()) setNotificationBadge((badge += 1), "bots");
    if (
      !notify.desktop ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    const bot = store.getSnapshot().bots?.find((candidate) => candidate.id === message.botId);
    const body =
      markdownPlainText(message.text.slice(0, 400)).trim() ||
      message.attachments.map((attachment) => attachment.name).join(", ");
    try {
      const notification = new Notification(bot?.name ?? message.botId, {
        body,
        silent: true,
        ...(bot?.avatar ? { icon: bot.avatar } : {}),
      });
      shown.add(notification);
      notification.addEventListener("close", () => shown.delete(notification));
      notification.addEventListener("click", () => {
        notification.close();
        window.focus();
        void window.desktopBridge?.revealWindow().catch(() => undefined);
        open(message);
      });
    } catch {
      // Some browsers expose Notification but reject desktop presentation.
    }
  };

  // Its own function: T3 Code's coordinator removes the shared one when its mode changes.
  const unlock = () => unlockNotificationAudio();
  // Electron's default autoplay policy needs no gesture, unlike browsers.
  if (window.desktopBridge) unlock();
  document.addEventListener("pointerdown", unlock);
  document.addEventListener("keydown", unlock);
  window.addEventListener("focus", clear);
  const stopBadgeClear = window.desktopBridge?.onNotificationBadgeClear(clear);
  const stopNotify = store.onNotify(present);
  return () => {
    stopNotify();
    stopBadgeClear?.();
    window.removeEventListener("focus", clear);
    document.removeEventListener("pointerdown", unlock);
    document.removeEventListener("keydown", unlock);
    clear();
  };
}
