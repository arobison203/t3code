import type {
  BotDetail,
  BotServer,
  BotSwitch,
  ModelRef,
  Params,
  SkillOffer,
} from "@garage/protocol";
import { isProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { T, useGT, Var } from "gt-react";
import { ImageIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { avatarDataUrl } from "~/bots/botAvatarImage";
import type { BotsSnapshot } from "~/bots/botsModel";
import { useBotsSnapshot, useBotsStore, type BotsStore } from "~/bots/botsStore";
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
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { BotAvatar } from "./BotAvatar";
import { BotModelPicker } from "./BotModelPicker";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function SettingsField({
  id,
  label,
  children,
}: {
  id?: string;
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label {...(id ? { htmlFor: id } : {})}>{label}</Label>
      {children}
    </div>
  );
}

/** Picks an image, scales it down and hands back a data URL; `null` removes the avatar. */
export function AvatarField({
  bot,
  onChange,
}: {
  bot: { readonly id: string; readonly name: string; readonly avatar: string | null };
  onChange: (avatar: string | null) => void;
}) {
  const gt = useGT();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-3">
      <BotAvatar bot={bot} className="size-14 text-2xl" />
      <Button type="button" size="sm" variant="outline" onClick={() => inputRef.current?.click()}>
        <ImageIcon />
        <T>Choose image…</T>
      </Button>
      {bot.avatar ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
          <T>Remove</T>
        </Button>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          void avatarDataUrl(file).then((url) => {
            if (url) onChange(url);
            else toastManager.add({ type: "error", title: gt`Could not read that image` });
          });
        }}
      />
    </div>
  );
}

const firstConversation = (s: BotsSnapshot, botId: string) =>
  s.conversations[botId]?.[0] ??
  Object.values(s.conversations).find((list) => list && list.length > 0)?.[0];

/**
 * Hermes's model picker, from `model.get` on a conversation: this bot's when it has one, else
 * any bot's. Null `value` shows `placeholder`; without providers to pick from it shows only that.
 */
export function ModelField({
  store,
  botId,
  value,
  placeholder,
  onChange,
}: {
  store: BotsStore;
  botId: string;
  value: ModelRef | null;
  placeholder: string;
  onChange: (next: ModelRef) => void;
}) {
  const gt = useGT();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const providers = useBotsSnapshot(
    store,
    (s) => Object.values(s.models).find((model) => model.providers !== null)?.providers ?? null,
  );
  const conversation = useBotsSnapshot(store, (s) => firstConversation(s, botId));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks Hermes for its providers once per connection
  useEffect(() => {
    if (connected && providers === null && conversation) {
      void store.ensureModel({ botId: conversation.botId, conversationId: conversation.id });
    }
  }, [store, connected, providers, conversation]);

  const stand = providers?.find(
    (provider) => provider.models.length > 0 && isProviderDriverKind(provider.slug),
  );
  const current = value ?? (stand ? { provider: stand.slug, model: stand.models[0]! } : null);
  if (!current) return <p className="text-muted-foreground text-sm">{placeholder}</p>;
  // T3 Code's picker takes only slugs it could use as a provider id.
  if (!isProviderDriverKind(current.provider)) {
    return <p className="font-mono text-sm">{`${current.provider} · ${current.model}`}</p>;
  }
  return (
    <div className="flex">
      <BotModelPicker
        model={{ current, providers }}
        disabledReason={connected ? null : gt`Not connected`}
        inSettings={{ ariaLabel: gt`Default model`, placeholder: value ? null : placeholder }}
        onChange={onChange}
      />
    </div>
  );
}

export function BotSettingsDialog(props: {
  botId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-xl">
        {props.open ? (
          <SettingsLoader botId={props.botId} onDone={() => props.onOpenChange(false)} />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function SettingsLoader({ botId, onDone }: { botId: string; onDone: () => void }) {
  const store = useBotsStore();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const [loaded, setLoaded] = useState<
    { readonly detail: BotDetail } | { readonly error: string } | null
  >(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the bot's settings from the gateway each time the dialog opens
  useEffect(() => {
    if (!store || !connected) return;
    let live = true;
    store.describeBot(botId).then(
      (detail) => live && setLoaded({ detail }),
      (error: unknown) => live && setLoaded({ error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [store, connected, botId]);

  if (store && loaded && "detail" in loaded) {
    return <SettingsForm store={store} detail={loaded.detail} onDone={onDone} />;
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Bot settings</T>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <p className="text-muted-foreground text-sm">
          {loaded && "error" in loaded ? (
            <>
              <T>The settings didn't load.</T> {loaded.error}
            </>
          ) : connected ? (
            <T>Loading settings…</T>
          ) : (
            <T>Not connected to the gateway.</T>
          )}
        </p>
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          <T>Close</T>
        </Button>
      </DialogFooter>
    </>
  );
}

/** Only the switches the user flipped, so a skill added meanwhile keeps its state. */
/** The MCP servers the host offers. One whose entry was set by hand can't be switched here. */
function ServerList({
  items,
  changes,
  onChange,
}: {
  items: ReadonlyArray<BotServer>;
  changes: Readonly<Record<string, boolean>>;
  onChange: (changes: Readonly<Record<string, boolean>>) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-medium text-sm">
        <T>Servers</T>
      </h3>
      <div className="flex flex-col rounded-lg border">
        {items.map((item) => (
          <label
            key={item.name}
            className="flex items-center justify-between gap-3 border-b px-3 py-1.5 text-sm last:border-b-0"
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-mono text-xs">{item.name}</span>
              <span className="text-muted-foreground text-xs">
                {item.editable ? item.description : <T>Set by hand in this bot&apos;s config</T>}
              </span>
            </span>
            {item.editable ? (
              <Switch
                checked={changes[item.name] ?? item.enabled}
                onCheckedChange={(next) => {
                  const rest = Object.fromEntries(
                    Object.entries(changes).filter(([name]) => name !== item.name),
                  );
                  onChange(next === item.enabled ? rest : { ...rest, [item.name]: next });
                }}
              />
            ) : null}
          </label>
        ))}
      </div>
    </section>
  );
}

function ToggleList({
  title,
  items,
  changes,
  onChange,
}: {
  title: ReactNode;
  items: ReadonlyArray<BotSwitch>;
  changes: Readonly<Record<string, boolean>>;
  onChange: (changes: Readonly<Record<string, boolean>>) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-medium text-sm">{title}</h3>
      <div className="flex max-h-48 flex-col overflow-y-auto rounded-lg border">
        {items.map((item) => {
          const enabled = changes[item.name] ?? item.enabled;
          return (
            <label
              key={item.name}
              className="flex items-center justify-between gap-3 border-b px-3 py-1.5 text-sm last:border-b-0"
            >
              <span className="min-w-0 truncate font-mono text-xs">{item.name}</span>
              <Switch
                checked={enabled}
                onCheckedChange={(next) => {
                  const rest = Object.fromEntries(
                    Object.entries(changes).filter(([name]) => name !== item.name),
                  );
                  onChange(next === item.enabled ? rest : { ...rest, [item.name]: next });
                }}
              />
            </label>
          );
        })}
      </div>
    </section>
  );
}

/** Every word of the query is in the skill's name, category or description. */
const skillMatches = (skill: SkillOffer, query: string) => {
  const text = `${skill.name} ${skill.category} ${skill.description}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
};

/** The package's skills the bot doesn't have; one switched on is installed on save. */
function AvailableSkills({
  offers,
  changes,
  onChange,
}: {
  offers: ReadonlyArray<SkillOffer>;
  changes: Readonly<Record<string, boolean>>;
  onChange: (changes: Readonly<Record<string, boolean>>) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  if (offers.length === 0) return null;
  const shown = offers.filter((skill) => skillMatches(skill, query.trim()));
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-medium text-sm">
        <T>Add skills</T>
      </h3>
      <Input
        type="search"
        value={query}
        placeholder={gt`Search ${{ count: offers.length }} skills in the package`}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="flex max-h-48 flex-col overflow-y-auto rounded-lg border">
        {shown.length === 0 ? (
          <p className="px-3 py-1.5 text-muted-foreground text-sm">
            <T>No skill matches.</T>
          </p>
        ) : (
          shown.map((skill) => (
            <label
              key={skill.name}
              className="flex items-center justify-between gap-3 border-b px-3 py-1.5 text-sm last:border-b-0"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-mono text-xs">{skill.name}</span>
                <span className="truncate text-muted-foreground text-xs">
                  {skill.category ? `${skill.category} · ${skill.description}` : skill.description}
                </span>
              </span>
              <Switch
                checked={changes[skill.name] ?? false}
                onCheckedChange={(next) => {
                  const rest = Object.fromEntries(
                    Object.entries(changes).filter(([name]) => name !== skill.name),
                  );
                  onChange(next ? { ...rest, [skill.name]: true } : rest);
                }}
              />
            </label>
          ))
        )}
      </div>
    </section>
  );
}

function SettingsForm({
  store,
  detail,
  onDone,
}: {
  store: BotsStore;
  detail: BotDetail;
  onDone: () => void;
}) {
  const gt = useGT();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const [name, setName] = useState(detail.name);
  const [description, setDescription] = useState(detail.description);
  const [soul, setSoul] = useState(detail.soul);
  const [avatar, setAvatar] = useState(detail.avatar);
  const [model, setModel] = useState(detail.model);
  const [skills, setSkills] = useState<Readonly<Record<string, boolean>>>({});
  const [toolsets, setToolsets] = useState<Readonly<Record<string, boolean>>>({});
  const [memoryEnabled, setMemoryEnabled] = useState(detail.memory.enabled);
  const [bank, setBank] = useState(detail.memory.bank ?? "");
  const [servers, setServers] = useState<Readonly<Record<string, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const changes: Params<"bot.configure"> = { botId: detail.id };
  if (name.trim() !== detail.name) changes.name = name.trim();
  if (description.trim() !== detail.description) changes.description = description.trim();
  if (soul !== detail.soul) changes.soul = soul;
  if (model && (model.provider !== detail.model?.provider || model.model !== detail.model?.model)) {
    changes.model = model;
  }
  if (Object.keys(skills).length > 0) changes.skills = skills;
  if (Object.keys(toolsets).length > 0) changes.toolsets = toolsets;
  if (memoryEnabled !== detail.memory.enabled || bank.trim() !== (detail.memory.bank ?? "")) {
    // A cleared bank goes back to the one named after the bot.
    changes.memory = { enabled: memoryEnabled, bank: bank.trim() || detail.id };
  }
  if (Object.keys(servers).length > 0) changes.servers = servers;
  const avatarChanged = avatar !== detail.avatar;
  const changed = avatarChanged || Object.keys(changes).length > 1;
  const canSave = connected && !saving && changed && name.trim().length > 0;

  const save = async () => {
    setSaving(true);
    try {
      if (avatarChanged) await store.setBotAvatar(detail.id, avatar);
      if (Object.keys(changes).length > 1) await store.configureBot(changes);
      setSaving(false);
      onDone();
    } catch (error) {
      setSaving(false);
      toastManager.add({
        type: "error",
        title: gt`Could not save ${{ name: detail.name }}`,
        description: errorText(error),
      });
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await store.deleteBot(detail.id);
      setSaving(false);
      setConfirmingDelete(false);
      onDone();
    } catch (error) {
      setSaving(false);
      setConfirmingDelete(false);
      toastManager.add({
        type: "error",
        title: gt`Could not delete ${{ name: detail.name }}`,
        description: errorText(error),
      });
    }
  };

  return (
    <>
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) void save();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            <T>
              <Var>{detail.name}</Var> settings
            </T>
          </DialogTitle>
          <DialogDescription>{detail.id}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4">
            <AvatarField
              bot={{ id: detail.id, name: name || detail.name, avatar }}
              onChange={setAvatar}
            />
            <SettingsField id="bot-settings-name" label={<T>Name</T>}>
              <Input
                id="bot-settings-name"
                value={name}
                autoComplete="off"
                aria-invalid={name.trim().length === 0 || undefined}
                onChange={(event) => setName(event.target.value)}
              />
            </SettingsField>
            <SettingsField id="bot-settings-description" label={<T>Description</T>}>
              <Input
                id="bot-settings-description"
                value={description}
                autoComplete="off"
                onChange={(event) => setDescription(event.target.value)}
              />
            </SettingsField>
            <SettingsField id="bot-settings-soul" label={<T>SOUL</T>}>
              <Textarea
                id="bot-settings-soul"
                value={soul}
                rows={8}
                spellCheck={false}
                onChange={(event) => setSoul(event.target.value)}
              />
            </SettingsField>
            <SettingsField label={<T>Default model</T>}>
              <ModelField
                store={store}
                botId={detail.id}
                value={model}
                placeholder={gt`Not set`}
                onChange={setModel}
              />
            </SettingsField>
            <section className="flex flex-col gap-1.5">
              <label className="flex items-center justify-between gap-3 font-medium text-sm">
                <T>Memory</T>
                <Switch checked={memoryEnabled} onCheckedChange={setMemoryEnabled} />
              </label>
              {memoryEnabled ? (
                <SettingsField id="bot-settings-bank" label={<T>Bank</T>}>
                  <Input
                    id="bot-settings-bank"
                    value={bank}
                    placeholder={detail.id}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setBank(event.target.value)}
                  />
                </SettingsField>
              ) : null}
            </section>
            <ServerList items={detail.servers ?? []} changes={servers} onChange={setServers} />
            <ToggleList
              title={<T>Skills</T>}
              items={detail.skills}
              changes={skills}
              onChange={setSkills}
            />
            <AvailableSkills
              offers={detail.availableSkills ?? []}
              changes={skills}
              onChange={setSkills}
            />
            <ToggleList
              title={<T>Toolsets</T>}
              items={detail.toolsets}
              changes={toolsets}
              onChange={setToolsets}
            />
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button
            type="button"
            variant="ghost-destructive"
            className="me-auto"
            disabled={!connected || saving}
            onClick={() => setConfirmingDelete(true)}
          >
            <Trash2Icon />
            <T>Delete</T>
          </Button>
          <Button type="button" variant="outline" onClick={onDone}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" disabled={!canSave}>
            <T>Save</T>
          </Button>
        </DialogFooter>
      </form>
      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Delete <Var>{detail.name}</Var>?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>Its Hermes profile moves to the trash, and it leaves every device.</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button variant="destructive" disabled={saving} onClick={() => void remove()}>
              <T>Delete</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
