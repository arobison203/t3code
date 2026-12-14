import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon } from "lucide-react";

import { useBotsSnapshot, useBotsStore } from "~/bots/useBots";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** The sidebar footer's way into the Bots section, with a dot while any bot has unread messages. */
export function BotsSidebarItem() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const store = useBotsStore();
  const unread = useBotsSnapshot(store, (s) => s.bots?.some((bot) => bot.unreadCount > 0) ?? false);
  const label = unread ? gt`Bots, unread messages` : gt`Bots`;
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={label}
            size="icon"
            className="relative"
            onClick={() => {
              if (isMobile) setOpenMobile(false);
              void navigate({ to: "/bots" });
            }}
          >
            <BotIcon />
            {unread ? (
              <span
                aria-hidden
                className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-primary"
              />
            ) : null}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}
