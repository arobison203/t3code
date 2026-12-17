import type { Notify } from "@garage/protocol";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useRef, useState } from "react";

import {
  addCustomSound,
  BUNDLED_SOUNDS,
  MAX_CUSTOM_SOUND_BYTES,
  previewBotSound,
  useCustomSoundNames,
} from "~/bots/botsSounds";
import { Button } from "../ui/button";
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

const ADD_SOUND = "\u0000add";
const NO_SOUND = "\u0000none";

/** A rule's sound, desktop and badge, for bot rules and alert rules alike. Children of a two-column grid. */
export function NotifyFields({
  value,
  onChange,
}: {
  value: Notify;
  onChange: (change: Partial<Notify>) => void;
}) {
  const gt = useGT();
  const customSounds = useCustomSoundNames();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [permissionNote, setPermissionNote] = useState<string | null>(null);
  const soundNames = [...BUNDLED_SOUNDS.map((sound) => sound.name), ...customSounds];
  // A rule set elsewhere can name a sound this device doesn't have.
  if (value.sound && !soundNames.includes(value.sound)) soundNames.push(value.sound);

  const enableDesktop = async (on: boolean) => {
    onChange({ desktop: on });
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
    <>
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label>
          <T>Sound</T>
        </Label>
        <div className="flex items-center gap-1.5">
          <Select
            value={value.sound ?? NO_SOUND}
            onValueChange={(next) => {
              if (next === ADD_SOUND) {
                fileInputRef.current?.click();
                return;
              }
              onChange({ sound: next === NO_SOUND ? null : String(next) });
              if (next !== NO_SOUND) previewBotSound(String(next));
            }}
          >
            <SelectTrigger size="sm" className="flex-1" aria-label={gt`Sound`}>
              <SelectValue>{value.sound ?? gt`No sound`}</SelectValue>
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
                disabled={value.sound === null}
                onClick={() => value.sound && previewBotSound(value.sound)}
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
                onChange({ sound: name });
                previewBotSound(name);
              });
            }}
          />
        </div>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <T>Desktop notification</T>
        <Switch checked={value.desktop} onCheckedChange={(on) => void enableDesktop(on)} />
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        <T>Count on the app badge</T>
        <Switch checked={value.badge} onCheckedChange={(badge) => onChange({ badge })} />
      </label>
      {permissionNote ? (
        <p className="text-warning-foreground text-xs sm:col-span-2">{permissionNote}</p>
      ) : null}
    </>
  );
}

/** On save: a rule that shows desktop notifications asks for the permission if it was never asked. */
export function requestDesktopPermissionFor(rule: Notify) {
  if (rule.desktop && typeof Notification !== "undefined") {
    if (Notification.permission === "default") void Notification.requestPermission();
  }
}

/** Move, edit and delete for a row of an ordered rule list. */
export function RuleRowActions({
  disabled,
  first,
  last,
  onEdit,
  onMove,
  onDelete,
}: {
  disabled: boolean;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  return (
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
  );
}
