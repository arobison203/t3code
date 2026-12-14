import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { MessagesSquareIcon } from "lucide-react";
import { useState } from "react";

import { useBotsSnapshot, useBotsStore } from "~/bots/useBots";
import { PageEmptyState } from "../PageEmptyState";
import { toastManager } from "../ui/toast";
import { MessageComposer } from "./BotConversationView";

/** `/bots/$botId`: starts a conversation with the bot. */
export function BotNewConversation({ botId }: { botId: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const store = useBotsStore();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const botName = useBotsSnapshot(
    store,
    (s) => s.bots?.find((bot) => bot.id === botId)?.name ?? botId,
  );
  const [starting, setStarting] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 items-center overflow-y-auto px-5 py-12">
        <PageEmptyState
          icon={<MessagesSquareIcon />}
          title={<T>New conversation</T>}
          description={<T>Pick a conversation on the left, or start a new one below.</T>}
        />
      </div>
      <div className="chat-composer-lane pb-3">
        <MessageComposer
          disabled={!connected || starting || !store}
          placeholder={gt`Message ${{ botName }}`}
          onSend={(text) => {
            if (!store) return;
            setStarting(true);
            return store
              .startConversation(botId, text)
              .then((conversationId) =>
                navigate({ to: "/bots/$botId/$conversationId", params: { botId, conversationId } }),
              )
              .catch((error: unknown) => {
                toastManager.add({
                  type: "error",
                  title: gt`Could not start the conversation`,
                  description: error instanceof Error ? error.message : undefined,
                });
                throw error;
              })
              .finally(() => setStarting(false));
          }}
        />
      </div>
    </div>
  );
}
