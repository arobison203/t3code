import type { Bot, DepartmentLayout } from "@garage/protocol";

export const EMPTY_LAYOUT: DepartmentLayout = { departments: [], ungrouped: [] };

/** A department's bots, or the ungrouped ones (`id` null) below every department. */
export interface BotSection {
  readonly id: string | null;
  readonly name: string | null;
  readonly bots: ReadonlyArray<Bot>;
}

const recent = (a: Bot, b: Bot) =>
  (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.name.localeCompare(b.name);

/**
 * The bot list in sections, as the PWA shows it. A bot sits in the first place the layout names
 * it; one the layout doesn't name goes last among the ungrouped, most recent first.
 */
export function arrangeBots(
  bots: ReadonlyArray<Bot>,
  layout: DepartmentLayout,
): ReadonlyArray<BotSection> {
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  const placed = new Set<string>();
  const pick = (ids: ReadonlyArray<string>) =>
    ids.flatMap((id) => {
      const bot = byId.get(id);
      if (!bot || placed.has(id)) return [];
      placed.add(id);
      return [bot];
    });
  const departments = layout.departments.map((d) => ({
    id: d.id,
    name: d.name,
    bots: pick(d.bots),
  }));
  const ungrouped = [
    ...pick(layout.ungrouped),
    ...bots.filter((bot) => !placed.has(bot.id)).toSorted(recent),
  ];
  return [...departments, { id: null, name: null, bots: ungrouped }];
}

/** The layout the sections show, so a move saves every bot where it is now. */
export function layoutOf(sections: ReadonlyArray<BotSection>): DepartmentLayout {
  return {
    departments: sections.flatMap((s) =>
      s.id === null ? [] : [{ id: s.id, name: s.name ?? "", bots: s.bots.map((b) => b.id) }],
    ),
    ungrouped: sections.find((s) => s.id === null)?.bots.map((b) => b.id) ?? [],
  };
}

/** Moves a bot into a department (`to` null: out of every one), before `before` or at the end. */
export function moveBot(
  sections: ReadonlyArray<BotSection>,
  botId: string,
  to: string | null,
  before: string | null = null,
): DepartmentLayout {
  const layout = layoutOf(sections);
  const place = (ids: ReadonlyArray<string>, here: boolean) => {
    const rest = ids.filter((id) => id !== botId);
    if (!here) return rest;
    const at = before === null ? -1 : rest.indexOf(before);
    return at === -1 ? [...rest, botId] : rest.toSpliced(at, 0, botId);
  };
  return {
    departments: layout.departments.map((d) => ({ ...d, bots: place(d.bots, d.id === to) })),
    ungrouped: place(layout.ungrouped, to === null),
  };
}

/** Moves a department before another, or to the end. */
export function moveDepartment(
  layout: DepartmentLayout,
  id: string,
  before: string | null,
): DepartmentLayout {
  const moving = layout.departments.find((d) => d.id === id);
  if (!moving) return layout;
  const rest = layout.departments.filter((d) => d.id !== id);
  const at = before === null ? -1 : rest.findIndex((d) => d.id === before);
  return { ...layout, departments: at === -1 ? [...rest, moving] : rest.toSpliced(at, 0, moving) };
}

export function addDepartment(
  layout: DepartmentLayout,
  id: string,
  name: string,
): DepartmentLayout {
  return { ...layout, departments: [...layout.departments, { id, name, bots: [] }] };
}

export function renameDepartment(
  layout: DepartmentLayout,
  id: string,
  name: string,
): DepartmentLayout {
  return {
    ...layout,
    departments: layout.departments.map((d) => (d.id === id ? { ...d, name } : d)),
  };
}

/** Its bots move out to the end of the ungrouped ones, as in the PWA. */
export function deleteDepartment(layout: DepartmentLayout, id: string): DepartmentLayout {
  const gone = layout.departments.find((d) => d.id === id);
  if (!gone) return layout;
  return {
    departments: layout.departments.filter((d) => d.id !== id),
    ungrouped: [...layout.ungrouped, ...gone.bots],
  };
}
