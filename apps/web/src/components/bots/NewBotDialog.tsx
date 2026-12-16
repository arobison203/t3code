import { RequestError, type ModelRef } from "@garage/protocol";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { botIdFromName, isBotId } from "~/bots/botsModel";
import { useBotsSnapshot, useBotsStore, type BotsStore } from "~/bots/botsStore";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { AvatarField, ModelField, SettingsField } from "./BotSettingsDialog";
import { useOpenBotConversation } from "./useOpenBotConversation";

export function NewBotDialog(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const store = useBotsStore();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-xl">
        {props.open && store ? (
          <NewBotForm store={store} onDone={() => props.onOpenChange(false)} />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function NewBotForm({ store, onDone }: { store: BotsStore; onDone: () => void }) {
  const gt = useGT();
  const open = useOpenBotConversation();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const bots = useBotsSnapshot(store, (s) => s.bots);
  const [name, setName] = useState("");
  // The id follows the name until it's edited by hand.
  const [typedId, setTypedId] = useState<string | null>(null);
  const id = typedId ?? botIdFromName(name);
  const [soul, setSoul] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [picked, setPicked] = useState<ModelRef | null>(null);
  // Nix's defaults for new bots name no model, so a bot made without one can't answer. Start
  // from the model of the conversation whose providers the picker lists (another bot's), and
  // send whatever the picker shows.
  const reference = useBotsSnapshot(
    store,
    (s) => Object.values(s.models).find((shown) => shown.providers !== null)?.current ?? null,
  );
  const model = picked ?? reference;
  // Ids the gateway said exist, for bots this list doesn't have (the default profile).
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const [creating, setCreating] = useState(false);

  const idValid = isBotId(id);
  const idTaken = taken.has(id) || (bots?.some((bot) => bot.id === id) ?? false);
  const canCreate =
    connected && !creating && idValid && !idTaken && name.trim().length > 0 && model !== null;

  const create = async () => {
    setCreating(true);
    try {
      await store.createBot({
        id,
        name: name.trim(),
        ...(soul.trim() ? { soul } : {}),
        ...(avatar ? { avatarDataUrl: avatar } : {}),
        ...(model ? { model } : {}),
      });
      setCreating(false);
      onDone();
      open(id, "new");
    } catch (error) {
      setCreating(false);
      if (error instanceof RequestError && error.code === "conflict") {
        setTaken((current) => new Set(current).add(id));
      } else {
        toastManager.add({
          type: "error",
          title: gt`Could not create the bot`,
          description: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (canCreate) void create();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>New bot</T>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <AvatarField bot={{ id: id || "new", name: name || id, avatar }} onChange={setAvatar} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SettingsField id="new-bot-name" label={<T>Name</T>}>
              <Input
                id="new-bot-name"
                value={name}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            </SettingsField>
            <SettingsField id="new-bot-id" label={<T>ID</T>}>
              <Input
                id="new-bot-id"
                value={id}
                autoComplete="off"
                spellCheck={false}
                font="mono"
                aria-invalid={(id.length > 0 && !idValid) || idTaken || undefined}
                onChange={(event) => setTypedId(event.target.value)}
              />
              {id.length > 0 && !idValid ? (
                <p className="text-destructive-foreground text-xs">
                  <T>
                    Lowercase letters, digits and dashes, starting with a letter. At most 32
                    characters.
                  </T>
                </p>
              ) : idTaken ? (
                <p className="text-destructive-foreground text-xs">
                  <T>A bot with this id exists.</T>
                </p>
              ) : (
                <p className="text-muted-foreground text-xs">
                  <T>Its Hermes profile and memory bank. Can't be changed later.</T>
                </p>
              )}
            </SettingsField>
          </div>
          <SettingsField id="new-bot-soul" label={<T>SOUL</T>}>
            <Textarea
              id="new-bot-soul"
              value={soul}
              rows={6}
              spellCheck={false}
              placeholder={gt`Hermes's default`}
              onChange={(event) => setSoul(event.target.value)}
            />
          </SettingsField>
          <SettingsField label={<T>Model</T>}>
            <ModelField
              store={store}
              botId={id}
              value={model}
              placeholder={gt`Loading models…`}
              onChange={setPicked}
            />
          </SettingsField>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={!canCreate}>
          <T>Create</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
