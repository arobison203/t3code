import type { ModelProvider, ModelRef } from "@garage/protocol";
import {
  isProviderDriverKind,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { useGT } from "gt-react";

import type { ProviderInstanceEntry } from "~/providerInstances";
import type { ShownModel } from "~/bots/botsModel";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import type { ModelEsque } from "../chat/providerIconUtils";

const CHECKED_AT = new Date(0).toISOString();

/**
 * Hermes's providers as the entries T3 Code's picker lists. A provider slug the picker can't take
 * is left out; the current one always shows, even when Hermes didn't list it.
 */
function pickerEntries(model: ShownModel) {
  const { current } = model;
  const providers: ReadonlyArray<Pick<ModelProvider, "slug" | "name" | "models">> = [
    ...(model.providers ?? []),
    ...(model.providers?.some((provider) => provider.slug === current.provider)
      ? []
      : [{ slug: current.provider, name: current.provider, models: [current.model] }]),
  ];
  const entries: ProviderInstanceEntry[] = [];
  const options = new Map<ProviderInstanceId, ReadonlyArray<ModelEsque>>();
  for (const provider of providers) {
    if (!isProviderDriverKind(provider.slug)) continue;
    const instanceId = ProviderInstanceId.make(provider.slug);
    const slugs =
      provider.slug === current.provider && !provider.models.includes(current.model)
        ? [current.model, ...provider.models]
        : provider.models;
    const models = slugs.map((slug) => ({ slug, name: slug, isCustom: false, capabilities: null }));
    const snapshot: ServerProvider = {
      instanceId,
      driver: ProviderDriverKind.make(provider.slug),
      displayName: provider.name,
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: CHECKED_AT,
      models,
      slashCommands: [],
      skills: [],
    };
    entries.push({
      instanceId,
      driverKind: snapshot.driver,
      displayName: provider.name,
      enabled: true,
      installed: true,
      status: "ready",
      isDefault: provider.slug === current.provider,
      isAvailable: true,
      snapshot,
      models,
    });
    options.set(instanceId, models);
  }
  return { entries, options };
}

/** T3 Code's model picker for one conversation; Hermes switches it with `/model --session`. */
export function BotModelPicker({
  model,
  disabledReason,
  onChange,
}: {
  model: ShownModel | undefined;
  disabledReason: string | null;
  onChange: (next: ModelRef) => void;
}) {
  const gt = useGT();
  if (!model || !isProviderDriverKind(model.current.provider)) return null;
  const { entries, options } = pickerEntries(model);
  return (
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={ProviderInstanceId.make(model.current.provider)}
      model={model.current.model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      isComposerOwned
      disabled={disabledReason !== null}
      {...(disabledReason ? { triggerDetail: disabledReason } : {})}
      triggerAriaLabel={gt`Model for this conversation`}
      onInstanceModelChange={(instanceId, next) => onChange({ provider: instanceId, model: next })}
    />
  );
}
