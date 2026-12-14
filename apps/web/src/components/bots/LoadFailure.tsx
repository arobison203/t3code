import { T } from "gt-react";

import { Button } from "../ui/button";

export function LoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-muted-foreground text-sm">
      <p className="wrap-anywhere">
        <T>Couldn't load from the gateway.</T> {message}
      </p>
      <Button size="xs" variant="outline" onClick={onRetry}>
        <T>Try again</T>
      </Button>
    </div>
  );
}
