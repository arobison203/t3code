import { useNavigate } from "@tanstack/react-router";

import { useSidebarMobile } from "../ui/sidebar";

/** `conversationId` "new" opens a conversation the first message will create. */
export function useOpenBotConversation() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (botId: string, conversationId: string) => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/bots/$botId/$conversationId", params: { botId, conversationId } });
  };
}

/** The Homelab page, or one alert's card on it. */
export function useOpenHomelab() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (alertId?: string) => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/homelab", search: alertId ? { alert: alertId } : {} });
  };
}
