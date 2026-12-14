import { cn } from "~/lib/utils";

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
  className?: string;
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
