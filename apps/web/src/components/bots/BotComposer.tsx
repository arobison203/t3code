import { useGT } from "gt-react";
import { ArrowUpIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ComposerSurface } from "../chat/ComposerSurface";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

/** T3 Code's composer surface around a plain text box: bots take text, not files or mentions. */
export function BotComposer({
  value,
  onChange,
  onSubmit,
  placeholder,
  submitLabel,
  disabled = false,
  canSubmit: canSubmitProp,
  textDisabled = false,
  banner,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  submitLabel?: string;
  disabled?: boolean;
  /** Defaults to whether the text box has text. */
  canSubmit?: boolean;
  /** Turns off typing but keeps the submit button, for an options-only question. */
  textDisabled?: boolean;
  /** Shown attached above the text box, such as a question card. */
  banner?: ReactNode;
}) {
  const gt = useGT();
  const canSubmit = !disabled && (canSubmitProp ?? value.trim().length > 0);
  const submit = () => {
    if (canSubmit) onSubmit();
  };
  return (
    <ComposerSurface.Shell>
      <ComposerSurface.Host>
        {banner ? <div className="border-b border-border/60">{banner}</div> : null}
        <form
          className="flex items-end gap-2 p-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Textarea
            unstyled
            data-testid="composer-editor"
            className="min-w-0 flex-1 [&_textarea]:resize-none"
            rows={1}
            value={value}
            disabled={disabled || textDisabled}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />
          {submitLabel ? (
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {submitLabel}
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm-pill"
              disabled={!canSubmit}
              aria-label={gt({ context: "verb, sends a message" })`Send`}
            >
              <ArrowUpIcon />
            </Button>
          )}
        </form>
      </ComposerSurface.Host>
    </ComposerSurface.Shell>
  );
}
