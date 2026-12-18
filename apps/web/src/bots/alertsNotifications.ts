import { setNotificationBadge } from "../threadNotifications";
import { alertBadgeCount } from "./alertsModel";
import { windowFocused } from "./botsNotifications";
import { playBotSound } from "./botsSounds";
import type { AlertNotification, BotsStore } from "./botsStore";

let feedShown = false;

/** Whether this window shows the alert feed, where a new card needs no OS notification while focused. */
export function setAlertFeedShown(shown: boolean) {
  feedShown = shown;
}

/**
 * Presents an alert that rings like a bot message: its sound, and an OS notification titled
 * "Paddock" with the alert's title. Never the detail. The badge counts open alerts whose rule
 * counts toward it, for as long as they stay open.
 */
export function startAlertNotifications(store: BotsStore, openAlert: (alertId: string) => void) {
  const shown = new Set<Notification>();
  const closeShown = () => {
    for (const notification of shown) notification.close();
    shown.clear();
  };

  const present = ({ alert, notify }: AlertNotification) => {
    if (notify.sound) void playBotSound(notify.sound);
    if (
      !notify.desktop ||
      (feedShown && windowFocused()) ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    try {
      const notification = new Notification("Paddock", {
        body: alert.title,
        silent: true,
        tag: `garage-alert:${alert.id}`,
      });
      shown.add(notification);
      notification.addEventListener("close", () => shown.delete(notification));
      notification.addEventListener("click", () => {
        notification.close();
        window.focus();
        void window.desktopBridge?.revealWindow().catch(() => undefined);
        openAlert(alert.id);
      });
    } catch {
      // Some browsers expose Notification but reject desktop presentation.
    }
  };

  let badge = 0;
  const syncBadge = () => {
    const { alerts, alertRules } = store.getSnapshot();
    const count = alertBadgeCount(alerts, alertRules);
    if (count === badge) return;
    badge = count;
    setNotificationBadge(count, "alerts");
  };
  syncBadge();

  window.addEventListener("focus", closeShown);
  const stopNotify = store.onAlertNotify(present);
  const stopBadge = store.subscribe(syncBadge);
  return () => {
    stopNotify();
    stopBadge();
    window.removeEventListener("focus", closeShown);
    closeShown();
    setNotificationBadge(0, "alerts");
  };
}
