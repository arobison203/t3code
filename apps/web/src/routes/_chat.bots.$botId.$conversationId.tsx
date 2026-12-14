import { createFileRoute } from "@tanstack/react-router";

import { BotConversationView } from "../components/bots/BotConversationView";

export const Route = createFileRoute("/_chat/bots/$botId/$conversationId")({
  component: function BotConversationRoute() {
    const { botId, conversationId } = Route.useParams();
    return (
      <BotConversationView
        key={`${botId}/${conversationId}`}
        botId={botId}
        conversationId={conversationId}
      />
    );
  },
});
