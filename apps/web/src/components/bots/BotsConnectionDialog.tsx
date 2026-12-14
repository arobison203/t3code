import { T, useGT } from "gt-react";
import { useState } from "react";

import {
  isBlockedInsecureGateway,
  isGatewayUrl,
  useBotsConnectionSettings,
} from "~/bots/botsSettings";
import { useBotsStore } from "~/bots/botsStore";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

export function BotsConnectionDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-md">
        {props.open ? <ConnectionForm onDone={() => props.onOpenChange(false)} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function ConnectionForm({ onDone }: { onDone: () => void }) {
  const gt = useGT();
  const [settings, setSettings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const [url, setUrl] = useState(settings?.url ?? "");
  const [token, setToken] = useState(settings?.token ?? "");
  const urlInvalid = url.trim().length > 0 && !isGatewayUrl(url);
  const urlBlocked = isBlockedInsecureGateway(url);
  const canSave = isGatewayUrl(url) && !urlBlocked && token.trim().length > 0;

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        if (settings?.url === url.trim() && settings.token === token.trim()) store?.reconnect();
        else setSettings({ url: url.trim(), token: token.trim() });
        onDone();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Bots connection</T>
        </DialogTitle>
        <DialogDescription>
          <T>The gateway address and this device's token. They stay on this device.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bots-gateway-url">
              <T>Gateway address</T>
            </Label>
            <Input
              id="bots-gateway-url"
              value={url}
              placeholder="ws://10.0.0.2:8765/v1"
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
                  This page is served over HTTPS, so the browser blocks <code>ws://</code>{" "}
                  addresses. Use a <code>wss://</code> address, or the desktop app.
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
        </div>
      </DialogPanel>
      <DialogFooter>
        {settings ? (
          <Button
            type="button"
            variant="outline"
            className="me-auto"
            aria-label={gt`Forget the gateway connection`}
            onClick={() => {
              setSettings(null);
              onDone();
            }}
          >
            <T>Disconnect</T>
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onDone}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={!canSave}>
          {settings ? <T>Save</T> : <T>Connect</T>}
        </Button>
      </DialogFooter>
    </form>
  );
}
