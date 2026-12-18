import { createFileRoute } from "@tanstack/react-router";

import { HomelabPage } from "../components/bots/HomelabPage";

export const Route = createFileRoute("/_chat/homelab")({
  /** `alert`: the card to show, scrolled to and opened. */
  validateSearch: (search: Record<string, unknown>): { readonly alert?: string } =>
    typeof search.alert === "string" && search.alert ? { alert: search.alert } : {},
  component: HomelabPage,
});
