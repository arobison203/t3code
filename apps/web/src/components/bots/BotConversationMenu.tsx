import { T, useGT, Var } from "gt-react";
import { EllipsisIcon, FoldVerticalIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { ConversationRef } from "~/bots/botsModel";
import type { BotsStore } from "~/bots/botsStore";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { toastManager } from "../ui/toast";

function Confirm({
  open,
  onOpenChange,
  title,
  description,
  action,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  action: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </AlertDialogClose>
          {action}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

/** Reset, compact and delete for an open conversation. Hermes answers the first two in the chat. */
export function BotConversationMenu({
  store,
  conversation,
  title,
  home,
  connected,
}: {
  store: BotsStore;
  conversation: ConversationRef;
  title: string;
  /** The bot's home conversation can't be deleted. */
  home: boolean;
  connected: boolean;
}) {
  const gt = useGT();
  const [confirming, setConfirming] = useState<"reset" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    void action()
      .catch((error: unknown) =>
        toastManager.add({
          type: "error",
          title: failure,
          description: error instanceof Error ? error.message : gt`An error occurred.`,
        }),
      )
      .finally(() => {
        setBusy(false);
        setConfirming(null);
      });
  };
  const closeWith = (kind: "reset" | "delete") => (open: boolean) => {
    if (!open && confirming === kind) setConfirming(null);
  };

  return (
    <>
      <Menu>
        <MenuTrigger
          render={<Button size="icon-xs" variant="ghost" aria-label={gt`Conversation actions`} />}
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem disabled={!connected} onClick={() => setConfirming("reset")}>
            <RotateCcwIcon />
            <T>Reset context…</T>
          </MenuItem>
          <MenuItem
            disabled={!connected}
            onClick={() =>
              run(() => store.compactConversation(conversation), gt`Could not compact the context`)
            }
          >
            <FoldVerticalIcon />
            <T>Compact context</T>
          </MenuItem>
          {home ? null : (
            <>
              <MenuSeparator />
              <MenuItem
                variant="destructive"
                disabled={!connected}
                onClick={() => setConfirming("delete")}
              >
                <Trash2Icon />
                <T>Delete conversation…</T>
              </MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
      <Confirm
        open={confirming === "reset"}
        onOpenChange={closeWith("reset")}
        title={<T>Reset the bot's context?</T>}
        description={
          <T>The bot starts this conversation over with a fresh session. The history stays.</T>
        }
        action={
          <Button
            disabled={busy}
            onClick={() =>
              run(() => store.resetConversation(conversation), gt`Could not reset the context`)
            }
          >
            <T>Reset</T>
          </Button>
        }
      />
      <Confirm
        open={confirming === "delete"}
        onOpenChange={closeWith("delete")}
        title={
          <T>
            Delete <Var>{title}</Var>?
          </T>
        }
        description={<T>The conversation and its messages are gone for good, on every device.</T>}
        action={
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              run(
                () => store.deleteConversation(conversation),
                gt`Could not delete the conversation`,
              )
            }
          >
            <T>Delete</T>
          </Button>
        }
      />
    </>
  );
}
