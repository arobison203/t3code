import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function hueFor(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return Math.abs(hash) % 360;
}

/** The bot's profile picture, or its initial on a color that stays the same for that bot. */
export function BotAvatar({
  bot,
  className,
}: {
  bot: { readonly id: string; readonly name: string; readonly avatar?: string | null };
  className?: string | undefined;
}) {
  const classes = cn("inline-flex shrink-0 select-none rounded-full", className);
  if (bot.avatar) {
    return <img aria-hidden alt="" src={bot.avatar} className={cn(classes, "object-cover")} />;
  }
  return (
    <span
      aria-hidden
      className={cn(classes, "items-center justify-center font-semibold text-white")}
      style={{ backgroundColor: `hsl(${hueFor(bot.id)} 45% 46%)` }}
    >
      {[...(bot.name.trim() || bot.id)][0]?.toUpperCase()}
    </span>
  );
}

/**
 * The avatar with a dot for whether Hermes runs the bot. An older gateway doesn't say; it counts
 * as online. `dotClassName` sizes the dot and rings it in the surface's color.
 */
export function BotPresenceAvatar({
  bot,
  className,
  dotClassName,
}: {
  bot: {
    readonly id: string;
    readonly name: string;
    readonly avatar?: string | null;
    readonly online?: boolean | undefined;
  };
  className?: string;
  dotClassName?: string;
}) {
  const gt = useGT();
  const online = bot.online !== false;
  const label = online ? gt`Online` : gt`Offline: Hermes isn't running this bot`;
  return (
    <span className="relative inline-flex shrink-0">
      <BotAvatar bot={bot} className={className} />
      <SharedTooltipTrigger
        label={label}
        render={
          <span
            role="img"
            aria-label={label}
            className={cn(
              "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2",
              online ? "bg-success" : "bg-muted-foreground",
              dotClassName,
            )}
          />
        }
      />
    </span>
  );
}
