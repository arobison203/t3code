import type { Bot } from "@garage/protocol";
import { T, useGT, Var } from "gt-react";
import { SettingsIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { ShownModel } from "~/bots/botsModel";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { Button } from "../ui/button";
import { BotAvatar } from "./BotAvatar";
import { BotSettingsDialog } from "./BotSettingsDialog";

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 px-2.5 py-1 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right">{children}</span>
    </div>
  );
}

/** What T3 Code's right panel shows for a bot conversation. */
export function BotDetailsPanel({
  bot,
  model,
  title,
  conversationCount,
  messageCount,
}: {
  bot: Pick<Bot, "id" | "name" | "avatar">;
  model: ShownModel | undefined;
  title: string;
  conversationCount: number;
  messageCount: number | null;
}) {
  const gt = useGT();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <aside
      aria-label={gt`Conversation details`}
      className="flex w-72 shrink-0 flex-col overflow-y-auto border-l bg-background max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:shadow-lg"
    >
      <div className="flex flex-col items-center gap-2 px-4 pt-6 pb-4">
        <BotAvatar bot={bot} className="size-16 text-2xl" />
        <span className="max-w-full truncate font-medium text-base">{bot.name}</span>
        <Button size="xs" variant="outline" onClick={() => setSettingsOpen(true)}>
          <SettingsIcon />
          <T>Bot settings</T>
        </Button>
        <BotSettingsDialog botId={bot.id} open={settingsOpen} onOpenChange={setSettingsOpen} />
      </div>
      <ThreadDetailsSection headingId="bot-details-model" title={gt`Model`}>
        <div>
          {model ? (
            <>
              <Field label={<T>Model</T>}>{model.current.model}</Field>
              <Field label={<T>Provider</T>}>
                {model.providers?.find((provider) => provider.slug === model.current.provider)
                  ?.name ?? model.current.provider}
              </Field>
            </>
          ) : (
            <Field label={<T>Model</T>}>
              <T>Not loaded</T>
            </Field>
          )}
        </div>
      </ThreadDetailsSection>
      <ThreadDetailsSection headingId="bot-details-conversation" title={gt`Conversation`}>
        <div>
          <Field label={<T>Title</T>}>{title}</Field>
          {messageCount !== null ? (
            <Field label={<T>Messages loaded</T>}>{messageCount}</Field>
          ) : null}
          <Field label={<T>Conversations</T>}>
            <T>
              <Var>{conversationCount}</Var> with <Var>{bot.name}</Var>
            </T>
          </Field>
        </div>
      </ThreadDetailsSection>
    </aside>
  );
}
