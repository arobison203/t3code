import { T, useGT } from "gt-react";
import { BellIcon, PlugIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { BotsConnectionDialog } from "./BotsConnectionDialog";
import { BotsNotificationsDialog } from "./BotsNotificationsDialog";

/** The Bots gear: notification rules and the gateway connection. */
export function BotsSettingsMenu({ variant }: { variant: "ghost" | "ghost-muted" }) {
  const gt = useGT();
  const [open, setOpen] = useState<"notifications" | "connection" | null>(null);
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
              render={<Button size="icon-xs" variant={variant} aria-label={gt`Bots settings`} />}
            />
          }
        >
          <SettingsIcon />
        </SharedTooltipTrigger>
        <MenuPopup align="end">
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
      <BotsNotificationsDialog open={open === "notifications"} onOpenChange={onOpenChange} />
      <BotsConnectionDialog open={open === "connection"} onOpenChange={onOpenChange} />
    </>
  );
}
