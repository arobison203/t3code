import { T, useGT } from "gt-react";
import { BellIcon, PlugIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton } from "../ui/sidebar";
import { BotsConnectionDialog } from "./BotsConnectionDialog";
import { BotsNotificationsDialog } from "./BotsNotificationsDialog";
import { NewBotDialog } from "./NewBotDialog";

/** The Bots gear: a new bot, notification rules and the gateway connection. */
/** `sidebar` sizes the trigger as the sidebar header's other icon buttons. */
export function BotsSettingsMenu({ variant }: { variant: "ghost" | "sidebar" }) {
  const gt = useGT();
  const store = useBotsStore();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const [open, setOpen] = useState<"new" | "notifications" | "connection" | null>(null);
  const onOpenChange = (next: boolean) => {
    if (!next) setOpen(null);
  };

  return (
    <>
      <Menu>
        <SharedTooltipTrigger
          label={gt`Bots settings`}
          render={
            <MenuTrigger
              render={
                variant === "sidebar" ? (
                  <SidebarMenuButton
                    size="icon"
                    aria-label={gt`Bots settings`}
                    className="size-7 shrink-0"
                  />
                ) : (
                  <Button size="icon-xs" variant="ghost" aria-label={gt`Bots settings`} />
                )
              }
            />
          }
        >
          <SettingsIcon />
        </SharedTooltipTrigger>
        <MenuPopup align="end">
          <MenuItem disabled={!connected} onClick={() => setOpen("new")}>
            <PlusIcon />
            <T>New bot…</T>
          </MenuItem>
          <MenuSeparator />
          <MenuItem onClick={() => setOpen("notifications")}>
            <BellIcon />
            <T>Notifications…</T>
          </MenuItem>
          <MenuItem onClick={() => setOpen("connection")}>
            <PlugIcon />
            <T>Connection…</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <NewBotDialog open={open === "new"} onOpenChange={onOpenChange} />
      <BotsNotificationsDialog open={open === "notifications"} onOpenChange={onOpenChange} />
      <BotsConnectionDialog open={open === "connection"} onOpenChange={onOpenChange} />
    </>
  );
}
