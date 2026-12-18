import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import type { Bot, DepartmentLayout } from "@garage/protocol";
import { useParams } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BellIcon,
  BellOffIcon,
  BotIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  EllipsisIcon,
  FolderIcon,
  FolderInputIcon,
  FolderPlusIcon,
  MessageCircleQuestionIcon,
  PencilIcon,
  SettingsIcon,
  ShieldQuestionIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { botDraftKeys, discardBotDrafts, useBotDraftStore } from "~/bots/botDraftStore";
import { conversationKey, type BotsSnapshot } from "~/bots/botsModel";
import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore, type BotsStore } from "~/bots/botsStore";
import {
  addDepartment,
  arrangeBots,
  deleteDepartment,
  EMPTY_LAYOUT,
  moveBot,
  moveDepartment,
  renameDepartment,
  type BotSection,
} from "~/bots/departmentsModel";
import { isBotMuted, withBotMuted } from "~/bots/notifyRules";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn, randomUUID } from "~/lib/utils";
import { formatRelativeTime } from "~/timestampFormat";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { draftPenClassName, draftSurfaceClassName } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { BotPresenceAvatar } from "./BotAvatar";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { BotsConnectionDialog } from "./BotsConnectionDialog";
import { BotsSettingsMenu } from "./BotsSettingsMenu";
import { useOpenBotConversation } from "./useOpenBotConversation";

const COLLAPSED_KEY = "garage:collapsed-departments:v1";
const CollapsedIds = Schema.Array(Schema.String);
const NO_BOTS: ReadonlyArray<Bot> = [];
const GAP_ID = "gap";
// T3's look for a thread moving into a project folder.
const DROP_TARGET_CLASS = "bg-sidebar-row-hover ring-1 ring-inset ring-primary/70";

type Row =
  | { readonly kind: "department"; readonly id: string; readonly section: BotSection }
  | { readonly kind: "empty"; readonly id: string; readonly section: BotSection }
  | { readonly kind: "gap"; readonly id: typeof GAP_ID }
  | { readonly kind: "bot"; readonly id: string; readonly bot: Bot };

const botRowId = (botId: string) => `bot:${botId}`;
const departmentRowId = (departmentId: string) => `department:${departmentId}`;

/**
 * The rows top to bottom: each department's header and, unless it's collapsed, its bots, or a
 * row to drop the first one on; then the rest under their own header.
 */
function rowsOf(
  sections: ReadonlyArray<BotSection>,
  collapsed: ReadonlySet<string>,
  movingBot: boolean,
): Row[] {
  const rows: Row[] = [];
  for (const section of sections) {
    if (section.id === null) {
      // Its header shows over bots outside every department, and as a place to drop one there.
      if (sections.length > 1 && (section.bots.length > 0 || movingBot)) {
        rows.push({ kind: "gap", id: GAP_ID });
      }
    } else {
      rows.push({ kind: "department", id: departmentRowId(section.id), section });
      if (collapsed.has(section.id)) continue;
      if (section.bots.length === 0) {
        rows.push({ kind: "empty", id: `empty:${section.id}`, section });
      }
    }
    for (const bot of section.bots) rows.push({ kind: "bot", id: botRowId(bot.id), bot });
  }
  return rows;
}

/**
 * Where a dragged row lands. A bot moved down lands after its target and one moved up before it;
 * dropped on a department's header it goes first in it, and on the gap, first among the rest.
 * A department moves to the place of the department it's dropped on or into.
 */
function layoutAfterDrop(
  sections: ReadonlyArray<BotSection>,
  rows: ReadonlyArray<Row>,
  layout: DepartmentLayout,
  activeId: string,
  overId: string,
): DepartmentLayout | null {
  const from = rows.findIndex((row) => row.id === activeId);
  const to = rows.findIndex((row) => row.id === overId);
  const active = rows[from];
  const over = rows[to];
  if (!active || !over || from === to) return null;
  if (active.kind === "department") {
    const sectionAt = (index: number) => {
      for (let i = index; i >= 0; i--) {
        const row = rows[i];
        if (row?.kind === "department") return row.section.id;
        if (row?.kind === "gap") return null;
      }
      return null;
    };
    const ids = layout.departments.map((d) => d.id);
    const target = sectionAt(to);
    const at = target === null ? ids.length - 1 : ids.indexOf(target);
    const own = ids.indexOf(active.section.id!);
    if (at === own) return null;
    // Moving down, it goes after the target; up, before it.
    const before = at > own ? (ids[at + 1] ?? null) : (ids[at] ?? null);
    return moveDepartment(layout, active.section.id!, before);
  }
  if (active.kind !== "bot") return null;
  const botId = active.bot.id;
  if (over.kind === "department" || over.kind === "empty") {
    return moveBot(sections, botId, over.section.id, over.section.bots[0]?.id ?? null);
  }
  if (over.kind === "gap") {
    const rest = sections.find((section) => section.id === null)?.bots ?? NO_BOTS;
    return moveBot(sections, botId, null, rest[0]?.id ?? null);
  }
  const target = sections.find((section) => section.bots.some((bot) => bot.id === over.bot.id))!;
  const index = target.bots.findIndex((bot) => bot.id === over.bot.id);
  const after = from < to ? target.bots.slice(index + 1).find((bot) => bot.id !== botId) : over.bot;
  return moveBot(sections, botId, target.id, after?.id ?? null);
}

function saveLayout(store: BotsStore, layout: DepartmentLayout, failure: string) {
  void store.setLayout(layout).catch((error: unknown) =>
    toastManager.add({
      type: "error",
      title: failure,
      description: error instanceof Error ? error.message : String(error),
    }),
  );
}

/** The Bots side of the sidebar: its header, then the bots by department. */
export function SidebarBotsPane() {
  const gt = useGT();
  const [settings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const [connectionOpen, setConnectionOpen] = useState(false);
  const connection = useBotsSnapshot(store, (s) => s.connection);
  const bots = useBotsSnapshot(store, (s) => s.bots);
  const layout = useBotsSnapshot(store, (s) => s.layout);
  const [renaming, setRenaming] = useState<string | null>(null);
  const connected = connection.status === "open";

  const addNew = () => {
    if (!store || !layout) return;
    const id = `d_${randomUUID().slice(0, 8)}`;
    saveLayout(
      store,
      addDepartment(layout, id, gt`New department`),
      gt`Could not add the department`,
    );
    setRenaming(id);
  };

  // Laid out as the Threads side's search row, so the two sides line up when they sit together.
  const header = (
    <div className="flex shrink-0 items-center gap-1 p-(--sidebar-content-inset)">
      <div className="flex h-8 min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground">
        <BotIcon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
        <span className="min-w-0 truncate">
          <T>Bots</T>
        </span>
        {settings && connection.status !== "open" && connection.status !== "refused" ? (
          <span className="truncate text-xs font-normal">
            {connection.status === "reconnecting" ? <T>Reconnecting…</T> : <T>Connecting…</T>}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center">
        {settings ? (
          <SidebarHeaderIconButton
            label={gt`New department`}
            disabled={!connected || !layout}
            onClick={addNew}
          >
            <FolderPlusIcon />
          </SidebarHeaderIconButton>
        ) : null}
        <BotsSettingsMenu variant="sidebar" />
      </div>
    </div>
  );

  if (!settings || connection.status === "refused") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header}
        <div className="px-(--sidebar-content-inset) py-1">
          <div className="flex flex-col gap-2 rounded-md border border-dashed border-sidebar-border px-(--sidebar-row-content-inset) py-(--sidebar-content-inset)">
            <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-sidebar-foreground">
              <BotIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
              {settings ? <T>Bots can't connect</T> : <T>Connect your bots</T>}
            </div>
            <p className="text-secondary-label text-xs">
              {settings ? (
                <>
                  <T>The gateway refused this device.</T>{" "}
                  {connection.status === "refused" ? connection.message : null}
                </>
              ) : (
                <T>Chat with your Hermes bots next to your threads.</T>
              )}
            </p>
            <div className="flex gap-1.5">
              <Button size="xs" variant="outline" onClick={() => setConnectionOpen(true)}>
                {settings ? <T>Connection settings</T> : <T>Connect</T>}
              </Button>
              {settings ? (
                <Button size="xs" variant="ghost" onClick={() => store?.reconnect()}>
                  <T>Try again</T>
                </Button>
              ) : null}
            </div>
          </div>
        </div>
        <BotsConnectionDialog open={connectionOpen} onOpenChange={setConnectionOpen} />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      <ScrollArea
        hideScrollbars
        scrollFade
        scrollFadePadding={false}
        viewportTabIndex={-1}
        className="h-auto min-h-0 flex-1 [&>[data-slot=scroll-area-viewport]]:[--fade-size:0.75rem]"
      >
        {store && bots ? (
          <BotList
            store={store}
            bots={bots}
            layout={layout ?? EMPTY_LAYOUT}
            canEdit={connected && layout !== null}
            renaming={renaming}
            onRenamingChange={setRenaming}
          />
        ) : null}
      </ScrollArea>
    </div>
  );
}

function BotList(props: {
  store: BotsStore;
  bots: ReadonlyArray<Bot>;
  layout: DepartmentLayout;
  canEdit: boolean;
  renaming: string | null;
  onRenamingChange: (id: string | null) => void;
}) {
  const gt = useGT();
  const { store, layout } = props;
  const [collapsedIds, setCollapsedIds] = useLocalStorage(
    COLLAPSED_KEY,
    [] as ReadonlyArray<string>,
    CollapsedIds,
  );
  const [dragging, setDragging] = useState<Row | null>(null);
  const sensors = useSensors(
    // Pointer only: Space and Enter open a bot and fold a department. The menus move them by keyboard.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const collapsed = new Set(collapsedIds);
  const sections = arrangeBots(props.bots, layout);
  // While a department moves, every one collapses, so it passes whole departments.
  const rows = rowsOf(
    sections,
    dragging?.kind === "department" ? new Set(layout.departments.map((d) => d.id)) : collapsed,
    dragging?.kind === "bot",
  );
  const toggle = (id: string) =>
    setCollapsedIds((current) =>
      current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
    );
  const save = (next: DepartmentLayout) =>
    saveLayout(store, next, gt`Could not save the departments`);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const next = layoutAfterDrop(sections, rows, layout, String(active.id), String(over.id));
    if (next) save(next);
  };
  const name = (id: string | number) => {
    const row = rows.find((r) => r.id === id);
    return row?.kind === "bot"
      ? row.bot.name
      : row?.kind === "department" || row?.kind === "empty"
        ? (row.section.name ?? "")
        : gt`No department`;
  };
  // A bot over a header or an empty department goes into it, so the target lights up whole.
  const dropsInto = dragging?.kind === "bot";

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToFirstScrollableAncestor]}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => gt`Picked up ${{ item: name(active.id) }}.`,
          onDragOver: ({ active, over }) =>
            over === null || over.id === active.id
              ? undefined
              : gt`${{ item: name(active.id) }} is over ${{ target: name(over.id) }}.`,
          onDragMove: () => undefined,
          onDragEnd: ({ active, over }) =>
            over === null || over.id === active.id
              ? gt`Put ${{ item: name(active.id) }} back.`
              : gt`Dropped ${{ item: name(active.id) }} at ${{ target: name(over.id) }}.`,
          onDragCancel: ({ active }) => gt`Put ${{ item: name(active.id) }} back.`,
        },
      }}
      onDragStart={({ active }) => setDragging(rows.find((row) => row.id === active.id) ?? null)}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <SortableContext items={rows.map((row) => row.id)}>
        <ul className="flex flex-col px-(--sidebar-content-inset) pb-(--sidebar-content-inset)">
          {rows.map((row) =>
            row.kind === "bot" ? (
              <BotRow
                key={row.id}
                rowId={row.id}
                store={store}
                bot={row.bot}
                sections={sections}
                canEdit={props.canEdit}
                onMove={(to) => save(moveBot(sections, row.bot.id, to))}
              />
            ) : row.kind === "department" ? (
              <DepartmentHeader
                key={row.id}
                rowId={row.id}
                section={row.section}
                expanded={!collapsed.has(row.section.id!)}
                canEdit={props.canEdit}
                renaming={props.renaming === row.section.id}
                onToggle={() => toggle(row.section.id!)}
                onStartRename={() => props.onRenamingChange(row.section.id)}
                onRename={(next) => {
                  props.onRenamingChange(null);
                  const trimmed = next.trim();
                  if (trimmed && trimmed !== row.section.name) {
                    save(renameDepartment(layout, row.section.id!, trimmed.slice(0, 64)));
                  }
                }}
                onDelete={() => save(deleteDepartment(layout, row.section.id!))}
                onMove={(step) => {
                  const ids = layout.departments.map((d) => d.id);
                  const at = ids.indexOf(row.section.id!);
                  const before = step < 0 ? ids[at - 1] : ids[at + 2];
                  if (step < 0 ? at > 0 : at < ids.length - 1) {
                    save(moveDepartment(layout, row.section.id!, before ?? null));
                  }
                }}
                first={layout.departments[0]?.id === row.section.id}
                last={layout.departments.at(-1)?.id === row.section.id}
                dropsInto={dropsInto}
              />
            ) : row.kind === "empty" ? (
              <SortableRow key={row.id} id={row.id} draggable={false} dropsInto={dropsInto}>
                {({ over }) => (
                  <div
                    className={cn(
                      "flex h-8 items-center rounded-(--control-radius) px-(--sidebar-row-content-inset) text-xs text-sidebar-muted-foreground",
                      over && DROP_TARGET_CLASS,
                    )}
                  >
                    <T>No bots yet. Drag one here.</T>
                  </div>
                )}
              </SortableRow>
            ) : (
              <SortableRow
                key={row.id}
                id={row.id}
                draggable={false}
                dropsInto={dropsInto}
                className="mt-2"
              >
                {({ over }) => (
                  <div
                    className={cn(
                      "flex h-8 items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-sm font-medium text-sidebar-muted-foreground",
                      over && DROP_TARGET_CLASS,
                    )}
                  >
                    <FolderIcon aria-hidden className="size-4 shrink-0 opacity-60" />
                    <T>No department</T>
                  </div>
                )}
              </SortableRow>
            ),
          )}
        </ul>
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {dragging ? (
          <div className="rounded-md bg-sidebar-row-active px-2 py-1 text-sm font-medium text-sidebar-foreground shadow-md">
            {dragging.kind === "bot"
              ? dragging.bot.name
              : dragging.kind === "department"
                ? dragging.section.name
                : null}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * A row that can be dragged, or only dropped on, with a line where it would land. A row that
 * `dropsInto` takes the dragged row inside it instead, so it says so by lighting up.
 */
function SortableRow(props: {
  id: string;
  draggable: boolean;
  dropsInto?: boolean;
  className?: string;
  children: (drag: {
    readonly handle: object;
    readonly dragging: boolean;
    readonly over: boolean;
  }) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging, isOver, index, activeIndex } = useSortable(
    { id: props.id, disabled: { draggable: !props.draggable, droppable: false } },
  );
  const into = isOver && !isDragging && props.dropsInto === true;
  return (
    <li
      ref={setNodeRef}
      className={cn("relative list-none", isDragging && "opacity-50", props.className)}
    >
      {isOver && !isDragging && !into ? (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full bg-primary",
            activeIndex < index ? "-bottom-px" : "-top-px",
          )}
        />
      ) : null}
      {props.children({
        handle: { ...attributes, ...listeners },
        dragging: isDragging,
        over: into,
      })}
    </li>
  );
}

function DepartmentHeader(props: {
  rowId: string;
  section: BotSection;
  expanded: boolean;
  canEdit: boolean;
  renaming: boolean;
  onToggle: () => void;
  onStartRename: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onMove: (step: -1 | 1) => void;
  first: boolean;
  last: boolean;
  dropsInto: boolean;
}) {
  const gt = useGT();
  const { section } = props;
  // A collapsed department still says it has unread replies.
  const unread = section.bots.reduce((sum, bot) => sum + bot.unreadCount, 0);
  // Laid out as T3's project folder row: icon, name, a count while closed, then the chevron.
  return (
    <SortableRow
      id={props.rowId}
      draggable={props.canEdit && !props.renaming}
      dropsInto={props.dropsInto}
      className="mt-2 first:mt-0"
    >
      {({ handle, over }) =>
        props.renaming ? (
          <div className="flex h-8 items-center gap-2.5 px-(--sidebar-row-content-inset)">
            <FolderIcon aria-hidden className="size-4 shrink-0 text-sidebar-muted-foreground" />
            <input
              autoFocus
              defaultValue={section.name ?? ""}
              maxLength={64}
              dir="auto"
              aria-label={gt`Department name`}
              className="min-w-0 flex-1 rounded-sm bg-card px-1 text-sm font-medium text-card-foreground outline-none ring-1 ring-inset ring-input focus:ring-foreground"
              onFocus={(event) => event.currentTarget.select()}
              onBlur={(event) => props.onRename(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  event.currentTarget.value = section.name ?? "";
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
        ) : (
          <div className="group/department relative">
            <button
              type="button"
              {...handle}
              aria-expanded={props.expanded}
              className={cn(
                "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                over && DROP_TARGET_CLASS,
              )}
              onClick={props.onToggle}
              onDoubleClick={props.canEdit ? props.onStartRename : undefined}
            >
              <FolderIcon aria-hidden className="size-4 shrink-0 text-sidebar-muted-foreground" />
              <span
                className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90"
                dir="auto"
              >
                {section.name}
              </span>
              {props.expanded ? null : unread > 0 ? (
                <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 font-medium text-2xs text-primary-foreground tabular-nums group-hover/department:invisible">
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : (
                <span className="shrink-0 text-xs tabular-nums text-sidebar-muted-foreground group-hover/department:invisible">
                  {section.bots.length}
                </span>
              )}
              <ChevronDownIcon
                aria-hidden
                className={cn(
                  "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
                  !props.expanded && "-rotate-90",
                )}
              />
            </button>
            {props.canEdit ? (
              <span className="absolute inset-y-0 right-6 flex items-center opacity-0 has-[:focus-visible]:opacity-100 group-hover/department:opacity-100 has-[[data-popup-open]]:opacity-100">
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt`${{ name: section.name ?? "" }} actions`}
                      />
                    }
                  >
                    <EllipsisIcon />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuItem onClick={props.onStartRename}>
                      <PencilIcon />
                      <T>Rename</T>
                    </MenuItem>
                    <MenuItem disabled={props.first} onClick={() => props.onMove(-1)}>
                      <ArrowUpIcon />
                      <T>Move up</T>
                    </MenuItem>
                    <MenuItem disabled={props.last} onClick={() => props.onMove(1)}>
                      <ArrowDownIcon />
                      <T>Move down</T>
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem variant="destructive" onClick={props.onDelete}>
                      <Trash2Icon />
                      <T>Delete department</T>
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              </span>
            ) : null}
          </div>
        )
      }
    </SortableRow>
  );
}

function CompactTime({ timestamp }: { timestamp: string }) {
  const nowMinute = useNowMinute();
  const resolve = useMessages();
  const parts = formatRelativeTime(timestamp, Date.parse(`${nowMinute}:00.000Z`), resolve);
  if (parts === null) return null;
  return parts.suffix === null ? resolve(msg({ context: "relative time" })`now`) : parts.value;
}

/** What a bot waits on across its conversations, as a primitive so rows re-render only on change. */
function botStatus(s: BotsSnapshot, botId: string): "approval" | "input" | "working" | null {
  const prefix = `${botId}\u0000`;
  const pending = (byKey: Readonly<Record<string, ReadonlyArray<{ readonly outcome: unknown }>>>) =>
    Object.entries(byKey).some(
      ([key, cards]) => key.startsWith(prefix) && cards.some((card) => card.outcome === null),
    );
  if (pending(s.approvals)) return "approval";
  if (pending(s.questions)) return "input";
  return Object.entries(s.activity).some(
    ([key, activity]) => key.startsWith(prefix) && activity.state === "working",
  )
    ? "working"
    : null;
}

function BotRow(props: {
  rowId: string;
  store: BotsStore;
  bot: Bot;
  sections: ReadonlyArray<BotSection>;
  canEdit: boolean;
  onMove: (to: string | null) => void;
}) {
  const { store, bot } = props;
  const departments = props.sections.filter((section) => section.id !== null);
  const home =
    props.sections.find((section) => section.bots.some((b) => b.id === bot.id))?.id ?? null;
  const gt = useGT();
  const params = useParams({ strict: false });
  const open = useOpenBotConversation();
  const latest = useBotsSnapshot(store, (s) => s.conversations[bot.id]?.[0]);
  const status = useBotsSnapshot(store, (s) => botStatus(s, bot.id));
  const rules = useBotsSnapshot(store, (s) => s.rules);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const muted = isBotMuted(rules, bot.id);
  const setMuted = (next: boolean) => {
    if (!rules) return;
    void store.setRules(withBotMuted(rules, bot.id, next)).catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: next
          ? gt`Could not mute ${{ name: bot.name }}`
          : gt`Could not unmute ${{ name: bot.name }}`,
        description: error instanceof Error ? error.message : gt`An error occurred.`,
      }),
    );
  };
  const isActive = params.botId === bot.id;
  const shownKey =
    isActive && params.conversationId
      ? conversationKey({ botId: bot.id, conversationId: params.conversationId })
      : null;
  const hasDraft = useBotDraftStore((s) => botDraftKeys(s.drafts, bot.id, shownKey).length > 0);
  const discardDrafts = () =>
    discardBotDrafts(botDraftKeys(useBotDraftStore.getState().drafts, bot.id, shownKey));
  // The gateway counts a reply once its turn ends; the count stays hidden while one runs.
  const unread = status === "working" ? 0 : bot.unreadCount;
  const shown =
    status === "working"
      ? {
          label: gt({ context: "thread status" })`Working`,
          Icon: CircleDashedIcon,
          className: "text-info-foreground",
        }
      : status === "approval"
        ? {
            label: gt({ context: "thread status: needs approval" })`Approval`,
            Icon: ShieldQuestionIcon,
            className: "text-warning-foreground",
          }
        : status === "input"
          ? {
              label: gt({ context: "thread status: needs user input" })`Input`,
              Icon: MessageCircleQuestionIcon,
              className: "text-indigo-600 dark:text-indigo-300",
            }
          : null;
  // Before its conversations load, the bot carries its newest preview.
  const last = latest ? latest.lastMessage : bot.lastMessage;
  const updatedAt = latest ? latest.updatedAt : bot.updatedAt;
  const lastText = last ? markdownPlainText(last.text.slice(0, 300)) : "";
  const preview = last?.role === "user" ? gt`You: ${{ text: lastText }}` : lastText;
  const openLatest = () =>
    void store
      .ensureConversations(bot.id)
      .then(() => open(bot.id, store.getSnapshot().conversations[bot.id]?.[0]?.id ?? "new"));
  const handleKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openLatest();
    }
  };
  const labels = [
    bot.name,
    bot.online === false ? gt`Offline` : null,
    muted ? gt`Muted` : null,
    hasDraft ? gt`Unsent draft` : null,
    shown?.label,
    unread > 0 ? gt`${{ count: unread }} unread` : null,
  ];

  return (
    <SortableRow id={props.rowId} draggable={props.canEdit}>
      {({ handle }) => (
        <div className="py-0.5">
          <div
            {...handle}
            role="button"
            tabIndex={0}
            data-sidebar-row={`bot:${bot.id}`}
            aria-label={labels.filter(Boolean).join(", ")}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "group/sidebar-row relative flex w-full cursor-pointer items-center gap-2.5 rounded-md px-(--sidebar-row-content-inset) py-1.5 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              isActive
                ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
                : hasDraft
                  ? cn(draftSurfaceClassName, "text-sidebar-foreground")
                  : "text-sidebar-foreground hover:bg-sidebar-row-hover",
            )}
            onClick={openLatest}
            onKeyDown={handleKeyDown}
          >
            <BotPresenceAvatar bot={bot} className="size-8 text-sm" dotClassName="ring-sidebar" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex h-5 min-w-0 items-center gap-1.5">
                <span className="flex min-w-0 flex-1 items-center gap-1">
                  {hasDraft ? (
                    <SharedTooltipTrigger
                      render={
                        <span
                          role="img"
                          aria-label={gt`Unsent draft`}
                          className="inline-flex shrink-0 items-center"
                        />
                      }
                      label={<T>Unsent draft</T>}
                    >
                      <SquarePenIcon aria-hidden className={draftPenClassName} />
                    </SharedTooltipTrigger>
                  ) : null}
                  <span className="min-w-0 truncate text-sm font-medium">{bot.name}</span>
                  {muted ? (
                    <BellOffIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                  ) : null}
                </span>
                <span className="relative flex h-5 shrink-0 items-center text-xs">
                  <span className="flex items-center tabular-nums text-secondary-label group-has-[:focus-visible]/sidebar-row:invisible group-any-hover/sidebar-row:invisible">
                    {shown ? (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 font-medium",
                          shown.className,
                        )}
                      >
                        <shown.Icon aria-hidden className="size-3.5 shrink-0" />
                        {shown.label}
                      </span>
                    ) : updatedAt ? (
                      <CompactTime timestamp={updatedAt} />
                    ) : null}
                  </span>
                  <span className="absolute inset-y-0 right-0 flex items-center opacity-0 has-[:focus-visible]:opacity-100 group-any-hover/sidebar-row:opacity-100">
                    {hasDraft ? (
                      <SharedTooltipTrigger
                        render={
                          <Button
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={gt`Discard draft`}
                            onClick={(event) => {
                              event.stopPropagation();
                              discardDrafts();
                            }}
                          />
                        }
                        label={<T>Discard draft</T>}
                      >
                        <XIcon />
                      </SharedTooltipTrigger>
                    ) : null}
                    <Menu>
                      <MenuTrigger
                        render={
                          <Button
                            size="icon-xs"
                            variant="ghost-muted"
                            className="-me-1"
                            aria-label={gt`${{ name: bot.name }} actions`}
                            onClick={(event) => event.stopPropagation()}
                          />
                        }
                      >
                        <EllipsisIcon />
                      </MenuTrigger>
                      <MenuPopup align="end">
                        <MenuItem onClick={() => open(bot.id, "new")}>
                          <SquarePenIcon />
                          <T>New conversation</T>
                        </MenuItem>
                        <MenuSeparator />
                        <MenuItem disabled={rules === null} onClick={() => setMuted(!muted)}>
                          {muted ? <BellIcon /> : <BellOffIcon />}
                          {muted ? <T>Unmute notifications</T> : <T>Mute notifications</T>}
                        </MenuItem>
                        {props.canEdit && departments.length > 0 ? (
                          <MenuSub>
                            <MenuSubTrigger>
                              <FolderInputIcon />
                              <T>Move to</T>
                            </MenuSubTrigger>
                            <MenuSubPopup>
                              {departments.map((department) => (
                                <MenuItem
                                  key={department.id}
                                  disabled={department.id === home}
                                  onClick={() => props.onMove(department.id)}
                                >
                                  {department.name}
                                </MenuItem>
                              ))}
                              <MenuSeparator />
                              <MenuItem disabled={home === null} onClick={() => props.onMove(null)}>
                                <T>No department</T>
                              </MenuItem>
                            </MenuSubPopup>
                          </MenuSub>
                        ) : null}
                        <MenuItem onClick={() => setSettingsOpen(true)}>
                          <SettingsIcon />
                          <T>Bot settings…</T>
                        </MenuItem>
                      </MenuPopup>
                    </Menu>
                  </span>
                </span>
              </div>
              <div className="flex h-4 min-w-0 items-center gap-2 text-xs">
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    unread > 0 ? "text-sidebar-foreground" : "text-secondary-label",
                  )}
                >
                  {preview}
                </span>
                {unread > 0 ? (
                  <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 font-medium text-2xs text-primary-foreground tabular-nums">
                    {unread > 99 ? "99+" : unread}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          {/* Outside the row, so clicks in the dialog don't bubble to it. */}
          <BotSettingsDialog botId={bot.id} open={settingsOpen} onOpenChange={setSettingsOpen} />
        </div>
      )}
    </SortableRow>
  );
}
