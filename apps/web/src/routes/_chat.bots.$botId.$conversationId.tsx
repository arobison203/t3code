import { createFileRoute } from "@tanstack/react-router";

import { BotConversationPage } from "../components/bots/BotConversationPage";

export const Route = createFileRoute("/_chat/bots/$botId/$conversationId")({
  component: function BotConversationRoute() {
    const { botId, conversationId } = Route.useParams();
    return <BotConversationPage botId={botId} conversationId={conversationId} />;
  },
});
