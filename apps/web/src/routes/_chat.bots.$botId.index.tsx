import { createFileRoute } from "@tanstack/react-router";

import { BotNewConversation } from "../components/bots/BotNewConversation";

export const Route = createFileRoute("/_chat/bots/$botId/")({
  component: function BotRoute() {
    const { botId } = Route.useParams();
    return <BotNewConversation key={botId} botId={botId} />;
  },
});
