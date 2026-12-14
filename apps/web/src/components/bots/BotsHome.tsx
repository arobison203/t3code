import { T, useGT } from "gt-react";
import { BotIcon } from "lucide-react";
import { useState } from "react";

import {
  isBlockedInsecureGateway,
  isGatewayUrl,
  useBotsConnectionSettings,
} from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { PageEmptyState } from "../PageEmptyState";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

export function BotsHome() {
  const [settings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const usable = useBotsSnapshot(store, (s) => s.connection.status !== "refused") && !!settings;
  return (
    <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col items-center gap-10 overflow-y-auto px-5 py-12">
      <PageEmptyState
        icon={<BotIcon />}
        title={usable ? <T>Pick a bot</T> : <T>Connect to your bots</T>}
        description={
          usable ? (
            <T>Choose a bot on the left to see its conversations.</T>
          ) : (
            <T>Enter the gateway address and this device's token. They stay on this device.</T>
          )
        }
      />
      <ConnectionForm key={settings ? `${settings.url}\n${settings.token}` : "new"} />
    </div>
  );
}

function ConnectionForm() {
  const gt = useGT();
  const [settings, setSettings] = useBotsConnectionSettings();
  const [url, setUrl] = useState(settings?.url ?? "");
  const [token, setToken] = useState(settings?.token ?? "");
  const urlInvalid = url.trim().length > 0 && !isGatewayUrl(url);
  const urlBlocked = isBlockedInsecureGateway(url);
  const unchanged =
    settings !== null && settings.url === url.trim() && settings.token === token.trim();
  const canSave = isGatewayUrl(url) && !urlBlocked && token.trim().length > 0 && !unchanged;

  return (
    <form
      className="flex w-full max-w-md flex-col gap-4 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) setSettings({ url: url.trim(), token: token.trim() });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="bots-gateway-url">
          <T>Gateway address</T>
        </Label>
        <Input
          id="bots-gateway-url"
          value={url}
          placeholder="ws://10.0.0.2:8765"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={urlInvalid || urlBlocked || undefined}
          onChange={(event) => setUrl(event.target.value)}
        />
        {urlInvalid ? (
          <p className="text-destructive-foreground text-xs">
            <T>
              Use a <code>ws://</code> or <code>wss://</code> address.
            </T>
          </p>
        ) : urlBlocked ? (
          <p className="text-destructive-foreground text-xs">
            <T>
              This page is served over HTTPS, so the browser blocks <code>ws://</code> addresses.
              Use a <code>wss://</code> address, or the desktop app.
            </T>
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="bots-gateway-token">
          <T>Device token</T>
        </Label>
        <Input
          id="bots-gateway-token"
          type="password"
          value={token}
          autoComplete="off"
          onChange={(event) => setToken(event.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        {settings ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSettings(null)}
            aria-label={gt`Forget the gateway connection`}
          >
            <T>Disconnect</T>
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={!canSave}>
          {settings ? <T>Save</T> : <T>Connect</T>}
        </Button>
      </div>
    </form>
  );
}
