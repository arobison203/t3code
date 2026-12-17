import { ALERT_TYPES, type AlertRule } from "@garage/protocol";
import { T, useGT, useMessages } from "gt-react";
import { AppWindowIcon, CircleDotIcon, PlusIcon, SirenIcon } from "lucide-react";
import { useState } from "react";

import {
  alertRuleSentence,
  alertTypeVerb,
  isSilentRule,
  normalizeAlertRule,
  type AlertRuleDraft,
} from "~/bots/alertsModel";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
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
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Label } from "../ui/label";
import { toastManager } from "../ui/toast";
import { NotifyFields, requestDesktopPermissionFor, RuleRowActions } from "./RuleParts";

const NO_NAMES: ReadonlyArray<string> = [];

/** Homelab alert rules, in their own dialog on the Homelab page. */
export function AlertRulesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <T>Alert rules</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Rules run top to bottom, and the first match decides. An alert no rule matches stays
              on the Homelab page without ringing.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <AlertRulesSection />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function AlertRulesSection() {
  const gt = useGT();
  const store = useBotsStore();
  const available = useBotsSnapshot(store, (s) => s.alertsAvailable);
  const rules = useBotsSnapshot(store, (s) => s.alertRules);
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const loadError = useBotsSnapshot(store, (s) => s.loadErrors.alertRules);
  // An index into `rules`, or "new" for a rule not added yet.
  const [editing, setEditing] = useState<number | "new" | null>(null);
  if (!available) return null;

  const save = (next: ReadonlyArray<AlertRule>) => {
    setEditing(null);
    void store?.setAlertRules(next).catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: gt`Could not save the alert rules`,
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
  const editor = (rule: AlertRule, onSave: (rule: AlertRule) => void) => (
    <AlertRuleEditor rule={rule} onCancel={() => setEditing(null)} onSave={onSave} />
  );

  return (
    <section className="flex flex-col gap-3">
      {rules === null ? (
        <p className="text-muted-foreground text-sm">
          {loadError ? (
            <>
              <T>The alert rules didn't load.</T> {loadError}
            </>
          ) : (
            <T>Loading rules…</T>
          )}
        </p>
      ) : (
        <>
          {rules.length === 0 && editing !== "new" ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-muted-foreground text-sm">
              <T>No alert rules, so no alert rings.</T>
            </p>
          ) : (
            <ol className="flex flex-col gap-1.5">
              {rules.map((rule, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- rules have no id; position is their identity
                <li key={index}>
                  {editing === index ? (
                    editor(rule, (next) => save(rules.with(index, next)))
                  ) : (
                    <AlertRuleRow
                      rule={rule}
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
                  {editor({ sound: "Klaxon", desktop: true, badge: false }, (next) =>
                    save([...rules, next]),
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
              <T>Add alert rule</T>
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

function AlertRuleRow({
  rule,
  ...actions
}: {
  rule: AlertRule;
  disabled: boolean;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const effects = [
    rule.desktop ? { Icon: AppWindowIcon, label: gt`Notification` } : null,
    rule.badge ? { Icon: CircleDotIcon, label: gt`Badge` } : null,
  ].filter((effect) => effect !== null);

  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground"
      >
        <SirenIcon className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          className={
            isSilentRule(rule)
              ? "text-muted-foreground text-sm"
              : "text-sm [overflow-wrap:anywhere]"
          }
        >
          {alertRuleSentence(rule, resolve)}
        </span>
        {effects.length > 0 ? (
          <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground text-xs">
            {effects.map(({ Icon, label }) => (
              <span key={label} className="inline-flex min-w-0 items-center gap-1">
                <Icon aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
            ))}
          </span>
        ) : null}
      </div>
      <RuleRowActions {...actions} />
    </div>
  );
}

/** Free text with suggestions: a name from paddock's inventory, or a glob. */
function GlobField({
  id,
  label,
  placeholder,
  value,
  options,
  hint,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string | undefined;
  options: ReadonlyArray<string>;
  hint?: (option: string) => string | null;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Autocomplete items={options} value={value ?? ""} onValueChange={onChange} openOnInputClick>
        <AutocompleteInput id={id} size="sm" placeholder={placeholder} spellCheck={false} />
        {options.length > 0 ? (
          <AutocompletePopup>
            <AutocompleteList>
              {(option: string) => (
                <AutocompleteItem key={option} value={option}>
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="truncate">{option}</span>
                    {hint?.(option) ? (
                      <span className="shrink-0 text-muted-foreground text-xs">{hint(option)}</span>
                    ) : null}
                  </span>
                </AutocompleteItem>
              )}
            </AutocompleteList>
          </AutocompletePopup>
        ) : null}
      </Autocomplete>
    </div>
  );
}

function AlertRuleEditor({
  rule,
  onCancel,
  onSave,
}: {
  rule: AlertRule;
  onCancel: () => void;
  onSave: (rule: AlertRule) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const store = useBotsStore();
  const hosts = useBotsSnapshot(store, (s) => s.paddock?.inventory.hosts) ?? NO_NAMES;
  const subjects = useBotsSnapshot(store, (s) => s.paddock?.inventory.subjects) ?? NO_NAMES;
  const [draft, setDraft] = useState<AlertRuleDraft>(rule);
  const set = (change: Partial<AlertRuleDraft>) =>
    setDraft((current) => ({ ...current, ...change }));

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        requestDesktopPermissionFor(draft);
        onSave(normalizeAlertRule(draft));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <GlobField
          id="alert-rule-host"
          label={gt`Host`}
          placeholder={gt`Any host, or a glob like web-*`}
          value={draft.host}
          options={hosts}
          onChange={(host) => set({ host })}
        />
        <GlobField
          id="alert-rule-subject"
          label={gt({ context: "what an alert is about: a unit or a check" })`Subject`}
          placeholder={gt`Any unit or check`}
          value={draft.subject}
          options={subjects}
          onChange={(subject) => set({ subject })}
        />
        <div className="sm:col-span-2">
          <GlobField
            id="alert-rule-type"
            label={gt({ context: "an alert's type" })`Type`}
            placeholder={gt`Any type`}
            value={draft.type}
            options={ALERT_TYPES}
            hint={(type) => alertTypeVerb(type as (typeof ALERT_TYPES)[number], resolve)}
            onChange={(type) => set({ type })}
          />
        </div>
        <NotifyFields value={draft} onChange={set} />
      </div>
      <p className="text-muted-foreground text-xs">
        {alertRuleSentence(normalizeAlertRule(draft), resolve)}
      </p>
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

/** "Ring for this…": the editor filled from a card; saving puts the rule first, so it wins. */
export function AlertRuleDialog({
  rule,
  onOpenChange,
}: {
  rule: AlertRule | null;
  onOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const store = useBotsStore();
  const save = (next: AlertRule) => {
    onOpenChange(false);
    void store?.addAlertRuleFirst(next).catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: gt`Could not save the alert rules`,
        description: error instanceof Error ? error.message : gt`An error occurred.`,
      }),
    );
  };
  return (
    <Dialog open={rule !== null} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Ring for this alert</T>
          </DialogTitle>
          <DialogDescription>
            <T>The rule goes first in Alert rules, so it decides before the others.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {rule ? (
            <AlertRuleEditor rule={rule} onCancel={() => onOpenChange(false)} onSave={save} />
          ) : null}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
