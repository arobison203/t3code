import { createFileRoute } from "@tanstack/react-router";

import { AlertFeedPage } from "../components/bots/AlertFeedPage";

export const Route = createFileRoute("/_chat/bots/alerts")({
  component: AlertFeedPage,
});
