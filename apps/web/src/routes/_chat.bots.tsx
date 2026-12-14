import { createFileRoute } from "@tanstack/react-router";

import { BotsLayout } from "../components/bots/BotsLayout";

export const Route = createFileRoute("/_chat/bots")({
  component: BotsLayout,
});
