import type { Bot, NotifyKind, NotifyRule } from "@garage/protocol";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  AppWindowIcon,
  BotIcon,
  CircleDotIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
  Volume2Icon,
} from "lucide-react";
import { useRef, useState } from "react";

import type { BotsSnapshot } from "~/bots/botsModel";
import {
  addCustomSound,
  BUNDLED_SOUNDS,
  MAX_CUSTOM_SOUND_BYTES,
  previewBotSound,
  removeCustomSound,
  useCustomSoundNames,
} from "~/bots/botsSounds";
import { useBotsSnapshot, useBotsStore, type BotsStore } from "~/bots/botsStore";
import { normalizeRule, type RuleDraft } from "~/bots/notifyRules";
import {
  Autocomplete,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
} from "../ui/autocomplete";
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
import { Label } from "../ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { BotAvatar } from "./BotAvatar";

const ANY = "any";
const ADD_SOUND = "\u0000add";
const NO_SOUND = "\u0000none";

const NO_BOTS: ReadonlyArray<Bot> = [];

function useKindLabels() {
  const gt = useGT();
  return {
    cron: gt`Scheduled results`,
    proactive: gt`Proactive messages`,
    chat: gt`Chat replies`,
  } satisfies Record<NotifyKind, string>;
}

/** Job names seen in scheduled results this window has loaded. */
function seenJobNames(
  views: BotsSnapshot["views"],
  conversations: BotsSnapshot["conversations"],
): ReadonlyArray<string> {
  const names = new Set<string>();
  for (const view of Object.values(views)) {
    for (const message of view.messages) if (message.job?.name) names.add(message.job.name);
  }
  for (const list of Object.values(conversations)) {
    for (const conversation of list ?? []) {
      const name = conversation.lastMessage?.job?.name;
      if (name) names.add(name);
    }
  }
  return [...names].toSorted((a, b) => a.localeCompare(b));
}

export function BotsNotificationsDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-xl">
        {props.open ? <NotificationsPanel onDone={() => props.onOpenChange(false)} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function NotificationsPanel({ onDone }: { onDone: () => void }) {
  const gt = useGT();
  const store = useBotsStore();
  const rules = useBotsSnapshot(store, (s) => s.rules);
  const bots = useBotsSnapshot(store, (s) => s.bots) ?? NO_BOTS;
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const loadError = useBotsSnapshot(store, (s) => s.loadErrors.rules);
  const customSounds = useCustomSoundNames();
  // An index into `rules`, or "new" for a rule not added yet.
  const [editing, setEditing] = useState<number | "new" | null>(null);

  const save = (next: ReadonlyArray<NotifyRule>) => {
    setEditing(null);
    void store?.setRules(next).catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: gt`Could not save the notification rules`,
        description: error instanceof Error ? error.message : gt`An error occurred.`,
      }),
    );
  };
  const move = (from: number, to: number) => {
    if (!rules || to < 0 || to >= rules.length) return;
    const next = [...rules];
    next.splice(to, 0, ...next.splice(from, 1));
    save(next);
  };
  const editor = (rule: NotifyRule, onSave: (rule: NotifyRule) => void) =>
    store ? (
      <RuleEditor
        store={store}
        bots={bots}
        rule={rule}
        onCancel={() => setEditing(null)}
        onSave={onSave}
      />
    ) : null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Bot notifications</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            Rules run top to bottom, and the first match decides. A message no rule matches is
            silent.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        {rules === null ? (
          <p className="text-muted-foreground text-sm">
            {loadError ? (
              <>
                <T>The rules didn't load.</T> {loadError}
              </>
            ) : (
              <T>Loading rules…</T>
            )}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {rules.length === 0 && editing !== "new" ? (
              <p className="rounded-lg border border-dashed px-3 py-4 text-center text-muted-foreground text-sm">
                <T>No rules yet, so every bot message is silent.</T>
              </p>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {rules.map((rule, index) => (
                  // oxlint-disable-next-line react/no-array-index-key -- rules have no id; position is their identity
                  <li key={index}>
                    {editing === index ? (
                      editor(rule, (next) => save(rules.with(index, next)))
                    ) : (
                      <RuleRow
                        rule={rule}
                        bots={bots}
                        disabled={!connected || editing !== null}
                        first={index === 0}
                        last={index === rules.length - 1}
                        onEdit={() => setEditing(index)}
                        onMove={(by) => move(index, index + by)}
                        onDelete={() => save(rules.toSpliced(index, 1))}
                      />
                    )}
                  </li>
                ))}
                {editing === "new" ? (
                  <li>
                    {editor(
                      { kind: "cron", sound: BUNDLED_SOUNDS[0]!.name, desktop: true, badge: true },
                      (next) => save([...rules, next]),
                    )}
                  </li>
                ) : null}
              </ol>
            )}
            {editing === null ? (
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                disabled={!connected}
                onClick={() => setEditing("new")}
              >
                <PlusIcon />
                <T>Add rule</T>
              </Button>
            ) : null}
            {customSounds.length > 0 ? (
              <section className="mt-2 flex flex-col gap-1">
                <h3 className="font-medium text-muted-foreground text-xs">
                  <T>Sounds added on this device</T>
                </h3>
                {customSounds.map((name) => (
                  <div key={name} className="flex items-center gap-2 text-sm">
                    <Volume2Icon aria-hidden className="size-3.5 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={gt`Play ${{ name }}`}
                      onClick={() => previewBotSound(name)}
                    >
                      <PlayIcon />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost-destructive"
                      aria-label={gt`Remove ${{ name }}`}
                      onClick={() => void removeCustomSound(name)}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
              </section>
            ) : null}
          </div>
        )}
      </DialogPanel>
      <DialogFooter>
        <Button onClick={onDone}>
          <T>Done</T>
        </Button>
      </DialogFooter>
    </>
  );
}

function RuleRow({
  rule,
  bots,
  disabled,
  first,
  last,
  onEdit,
  onMove,
  onDelete,
}: {
  rule: NotifyRule;
  bots: ReadonlyArray<Bot>;
  disabled: boolean;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  const kinds = useKindLabels();
  const bot = bots.find((candidate) => candidate.id === rule.bot);
  const what = rule.kind
    ? rule.job
      ? `${kinds[rule.kind]}: ${rule.job}`
      : kinds[rule.kind]
    : gt`Any message`;
  const silent = rule.sound === null && !rule.desktop && !rule.badge;
  const effects = [
    rule.sound ? { Icon: Volume2Icon, label: rule.sound } : null,
    rule.desktop ? { Icon: AppWindowIcon, label: gt`Notification` } : null,
    rule.badge ? { Icon: CircleDotIcon, label: gt`Badge` } : null,
  ].filter((effect) => effect !== null);

  return (
    <div className="group/rule flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2">
      {bot ? (
        <BotAvatar bot={bot} className="size-6 text-xs" />
      ) : (
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground"
        >
          <BotIcon className="size-3.5" />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">
          <span className="font-medium">{bot?.name ?? rule.bot ?? gt`Any bot`}</span>
          <span className="text-muted-foreground"> · {what}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground text-xs">
          {silent ? (
            <T>Silent</T>
          ) : (
            effects.map(({ Icon, label }) => (
              <span key={label} className="inline-flex min-w-0 items-center gap-1">
                <Icon aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
            ))
          )}
        </span>
      </div>
      <div className="flex shrink-0 items-center">
        <SharedTooltipTrigger
          label={gt`Move up`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Move up`}
              disabled={disabled || first}
              onClick={() => onMove(-1)}
            >
              <ArrowUpIcon />
            </Button>
          }
        />
        <SharedTooltipTrigger
          label={gt`Move down`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Move down`}
              disabled={disabled || last}
              onClick={() => onMove(1)}
            >
              <ArrowDownIcon />
            </Button>
          }
        />
        <SharedTooltipTrigger
          label={gt`Edit rule`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Edit rule`}
              disabled={disabled}
              onClick={onEdit}
            >
              <PencilIcon />
            </Button>
          }
        />
        <SharedTooltipTrigger
          label={gt`Delete rule`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-destructive"
              aria-label={gt`Delete rule`}
              disabled={disabled}
              onClick={onDelete}
            >
              <Trash2Icon />
            </Button>
          }
        />
      </div>
    </div>
  );
}

function RuleEditor({
  store,
  bots,
  rule,
  onCancel,
  onSave,
}: {
  store: BotsStore;
  bots: ReadonlyArray<Bot>;
  rule: NotifyRule;
  onCancel: () => void;
  onSave: (rule: NotifyRule) => void;
}) {
  const gt = useGT();
  const kinds = useKindLabels();
  const views = useBotsSnapshot(store, (s) => s.views);
  const conversations = useBotsSnapshot(store, (s) => s.conversations);
  const customSounds = useCustomSoundNames();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<RuleDraft>(rule);
  const [permissionNote, setPermissionNote] = useState<string | null>(null);
  const jobs = seenJobNames(views, conversations);
  const soundNames = [...BUNDLED_SOUNDS.map((sound) => sound.name), ...customSounds];
  // A rule set elsewhere can name a sound this device doesn't have.
  if (draft.sound && !soundNames.includes(draft.sound)) soundNames.push(draft.sound);
  const set = (change: Partial<RuleDraft>) => setDraft((current) => ({ ...current, ...change }));

  const enableDesktop = async (on: boolean) => {
    set({ desktop: on });
    setPermissionNote(null);
    if (!on || typeof Notification === "undefined" || Notification.permission === "granted") return;
    const permission =
      Notification.permission === "default"
        ? await Notification.requestPermission().catch(() => "denied" as const)
        : Notification.permission;
    if (permission !== "granted") {
      setPermissionNote(
        gt`Allow notifications for T3 Code in your browser or system settings to see these.`,
      );
    }
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.desktop && typeof Notification !== "undefined") {
          if (Notification.permission === "default") void Notification.requestPermission();
        }
        onSave(normalizeRule(draft));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label>
            <T>Bot</T>
          </Label>
          <Select
            value={draft.bot ?? ANY}
            onValueChange={(value) => set({ bot: value === ANY ? undefined : String(value) })}
          >
            <SelectTrigger size="sm" aria-label={gt`Bot`}>
              <SelectValue>
                {bots.find((bot) => bot.id === draft.bot)?.name ?? draft.bot ?? gt`Any bot`}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={ANY}>
                <T>Any bot</T>
              </SelectItem>
              {bots.map((bot) => (
                <SelectItem key={bot.id} value={bot.id}>
                  <span className="flex items-center gap-2">
                    <BotAvatar bot={bot} className="size-4 text-3xs" />
                    {bot.name}
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>
            <T>Messages</T>
          </Label>
          <Select
            value={draft.kind ?? ANY}
            onValueChange={(value) =>
              set({ kind: value === ANY ? undefined : (value as NotifyKind) })
            }
          >
            <SelectTrigger size="sm" aria-label={gt`Messages`}>
              <SelectValue>{draft.kind ? kinds[draft.kind] : gt`Any message`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={ANY}>
                <T>Any message</T>
              </SelectItem>
              {(Object.keys(kinds) as NotifyKind[]).map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {kinds[kind]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        {draft.kind === "cron" ? (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="bots-rule-job">
              <T>Job</T>
            </Label>
            <Autocomplete
              items={jobs}
              value={draft.job ?? ""}
              onValueChange={(value) => set({ job: value })}
              openOnInputClick
            >
              <AutocompleteInput
                id="bots-rule-job"
                size="sm"
                placeholder={gt`Any job, or a job's name or id`}
                spellCheck={false}
              />
              {jobs.length > 0 ? (
                <AutocompletePopup>
                  <AutocompleteList>
                    {(job: string) => (
                      <AutocompleteItem key={job} value={job}>
                        {job}
                      </AutocompleteItem>
                    )}
                  </AutocompleteList>
                </AutocompletePopup>
              ) : null}
            </Autocomplete>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label>
            <T>Sound</T>
          </Label>
          <div className="flex items-center gap-1.5">
            <Select
              value={draft.sound ?? NO_SOUND}
              onValueChange={(value) => {
                if (value === ADD_SOUND) {
                  fileInputRef.current?.click();
                  return;
                }
                set({ sound: value === NO_SOUND ? null : String(value) });
                if (value !== NO_SOUND) previewBotSound(String(value));
              }}
            >
              <SelectTrigger size="sm" className="flex-1" aria-label={gt`Sound`}>
                <SelectValue>{draft.sound ?? gt`No sound`}</SelectValue>
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                <SelectItem value={NO_SOUND}>
                  <T>No sound</T>
                </SelectItem>
                <SelectSeparator />
                {soundNames.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
                <SelectSeparator />
                <SelectItem value={ADD_SOUND}>
                  <span className="flex items-center gap-2">
                    <PlusIcon />
                    <T>Add a sound from a file…</T>
                  </span>
                </SelectItem>
              </SelectPopup>
            </Select>
            <SharedTooltipTrigger
              label={gt`Play`}
              render={
                <Button
                  type="button"
                  size="icon-sm"
                  variant="outline"
                  aria-label={gt`Play the sound`}
                  disabled={draft.sound === null}
                  onClick={() => draft.sound && previewBotSound(draft.sound)}
                >
                  <PlayIcon />
                </Button>
              }
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                if (file.size > MAX_CUSTOM_SOUND_BYTES || !file.type.startsWith("audio/")) {
                  toastManager.add({
                    type: "error",
                    title: gt`Choose an audio file under 2 MB`,
                  });
                  return;
                }
                void addCustomSound(file).then((name) => {
                  set({ sound: name });
                  previewBotSound(name);
                });
              }}
            />
          </div>
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">
          <T>Desktop notification</T>
          <Switch checked={draft.desktop} onCheckedChange={(on) => void enableDesktop(on)} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <T>Count on the app badge</T>
          <Switch checked={draft.badge} onCheckedChange={(badge) => set({ badge })} />
        </label>
      </div>
      {permissionNote ? <p className="text-warning-foreground text-xs">{permissionNote}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" size="sm">
          <T>Save rule</T>
        </Button>
      </div>
    </form>
  );
}
