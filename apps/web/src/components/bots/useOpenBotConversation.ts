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

/** The Paddock feed of lab alerts. */
export function useOpenAlertFeed() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/bots/alerts" });
  };
}
