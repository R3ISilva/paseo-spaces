// Desktop and web sidebar: groups the projects under a heading for each Space, which folds them
// away (or, if chosen, leaves recent projects at the root and puts the rest under Others); tints each project's block with its icon's colour; numbers the workspaces on show for Paseo's jump shortcut; and adds the "Move to space"
// menu section. Paseo has no API for these, so they work on the sidebar's own elements, found by
// the test IDs Paseo gives them. Everything added is removed again when the plugin stops.
import { spaceFor } from "../shared/layout";
import { iconColors } from "./color";
import { emptyMirror, type Seen } from "./mirror";
import { OTHERS, RECENT, type Snapshot, type Store } from "./store";

const HIDDEN = "data-spaces-hidden";
/** On Paseo's own number badge, and on what our badge covers, while we number the rows. */
const COVERED = "data-spaces-covered";
const OWNED = "data-spaces-owned";
/** On a project block, where its Space puts it in the list. */
const ORDER = "data-spaces-order";
/** On the heading a dragged project would move to. */
const DROP = "data-spaces-drop";
/** On the column of projects, so that the "No project" group beside it can be ordered among them. */
const FLAT = "data-spaces-flat";
/** On a closed project's block, drawn as a plain compact row. */
const CLOSED = "data-spaces-closed";
/** On a project block with no workspace, which has nothing to fold. */
const EMPTY = "data-spaces-empty";
/** On a project block, tinted with its icon's colour. */
const TINT = "data-spaces-tint";
const TINT_COLOR = "--spaces-tint";
/** Paseo's brightest text colour, taken from a workspace's name, for the project names. */
const TITLE_COLOR = "--spaces-title";
/** Where that colour is kept, for a start with every project closed and so no name to take it from. */
const TITLE_MEMORY = "spaces:title-color";
/** On the list once that colour is known. */
const TITLED = "data-spaces-titled";
/** A closed project with work going on has its icon under the second of these IDs. */
const ICON_IDS = ["project-icon-only", "project-status-indicator-"];
const PROJECT_ICON = ICON_IDS.map((id) => `[data-testid^="${id}"]`).join(",");
/** How far the pointer travels before a press on a project is a drag. */
const DRAG_PX = 8;
const PROJECT_ROW = "sidebar-project-row-";
const WORKSPACE_ROW = "sidebar-workspace-row-";
/** A line of the Agent Tree plugin, inside a workspace's row. */
const AGENT_ROW = "agent-tree-row-";
/** Paseo's "New workspace" row, under an open project that has no workspaces. */
const GHOST_ROW = '[data-testid^="sidebar-project-new-workspace-row-"]';
/** Paseo's fold arrow on a project row: at its end, or after the name for touch. */
const CHEVRONS = [
  '[data-testid="sidebar-group-chevron"]',
  '[data-testid^="sidebar-project-chevron-"]',
];
/** Paseo's "new workspace" button on a project row. */
const NEW_WORKSPACE = "sidebar-project-new-worktree-";
const SUSPEND_LABEL = "Suspend until there is new activity";
/** Lucide's "pause". */
const PAUSE =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/></svg>';
const MENU_MARKER = "sidebar-project-menu-open-settings-";
const PROJECT_LIST = '[data-testid="sidebar-project-workspace-list-scroll"]';
const SECTION_HEADER = '[data-testid="sidebar-workspaces-section-header"]';
const SECTION_TITLE = '[data-testid="sidebar-workspaces-section-header-title"]';
const NO_PROJECT = '[data-testid="sidebar-no-project-group"]';
const NO_PROJECT_HEADER = '[data-testid="sidebar-no-project-group-header"]';
/** What tints the open "No project" group, which has no icon. */
const NEUTRAL = "rgb(128, 128, 128)";
/** The column of projects. */
const PROJECT_COLUMN = '[data-testid="sidebar-project-list"]';
const LIST_END = '[data-testid="sidebar-toast-clearance"]';

const CSS = `
[${HIDDEN}]{display:none!important}
[${COVERED}]{visibility:hidden!important}
[${OWNED}="move"]{display:flex;flex-direction:column;gap:1px;margin-top:4px;padding:4px 0 2px;border-top:1px solid rgba(128,128,128,.25)}
[${OWNED}="move"]>span{padding:4px 8px 2px 38px;font-size:11px;opacity:.6}
[${OWNED}="move"] button{display:flex;align-items:center;gap:10px;width:100%;padding:6px 8px 6px 14px;border:0;border-radius:6px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
[${OWNED}="move"] button:hover:not(:disabled){background:rgba(128,128,128,.14)}
[${OWNED}="move"] button:disabled{opacity:.5;cursor:default}
[${OWNED}="move"] button>span:first-child{flex:0 0 14px;text-align:center}
[${OWNED}="move"] button>span:last-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[${OWNED}="move"] [role=alert]{padding:2px 8px 2px 38px;font-size:12px;color:#e5484d}
[${OWNED}="space"]{display:flex;align-items:center;gap:6px;box-sizing:border-box;width:100%;margin:18px 0 4px;padding:4px 9px;text-transform:uppercase;letter-spacing:.07em;border:0;border-radius:6px;background:none;color:inherit;text-align:left;cursor:pointer}
[${OWNED}="space"]{font-size:11.5px!important;font-weight:400!important}
[${OWNED}="space"]::after{content:"";flex:1;height:1px;margin-left:4px;background:rgba(128,128,128,.3)}
[${TITLED}] [${OWNED}="space"]{color:color-mix(in srgb,var(${TITLE_COLOR}) 85%,transparent)!important}
${CHEVRONS.map((chevron) => `[${EMPTY}] [data-testid^="${PROJECT_ROW}"] ${chevron}`).join(",")}{display:none!important}
[${EMPTY}] [data-testid^="${NEW_WORKSPACE}"]{opacity:1!important}
[${EMPTY}] :has(>[data-testid^="${NEW_WORKSPACE}"]),[${EMPTY}] [data-testid^="${NEW_WORKSPACE}"]{pointer-events:auto!important}
[${EMPTY}] :has(>[data-testid^="${NEW_WORKSPACE}"]):has(+${CHEVRONS[0]}){margin-right:-10px!important}
[${CLOSED}][role="group"],[${CLOSED}] [role="group"]{padding-bottom:0!important}
[${TINT}][role="group"],[${TINT}] [role="group"]{padding-bottom:6px!important}
[${FLAT}]{display:contents!important}
[${OWNED}="menu"]{display:flex;align-items:center;justify-content:center;align-self:center;margin:0 6px 0 0;padding:4px;border:0;border-radius:6px;background:none;cursor:pointer}
[${OWNED}="menu"]:hover{background:rgba(128,128,128,.14)}
[${OWNED}="space"]:hover{background:rgba(128,128,128,.14)}
[${OWNED}="suspend"]{display:flex;align-items:center;justify-content:center;margin:0;padding:3px;border:0;border-radius:6px;background:none;color:inherit;opacity:0;pointer-events:none;cursor:pointer}
[data-testid^="${PROJECT_ROW}"]:hover [${OWNED}="suspend"],[${OWNED}="suspend"]:focus-visible{opacity:.6;pointer-events:auto}
[data-testid^="${PROJECT_ROW}"] [${OWNED}="suspend"]:hover{opacity:1;background:rgba(128,128,128,.14)}
@media (hover:none){[data-testid^="${PROJECT_ROW}"] [${OWNED}="suspend"]{opacity:.6;pointer-events:auto}}
[${TITLED}] [${OWNED}="suspend"]{color:var(${TITLE_COLOR})}
[${OWNED}="space"][${DROP}]{background:rgba(128,128,128,.25);box-shadow:inset 0 0 0 1px rgba(128,128,128,.6)}
[${OWNED}="space"]>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[${TITLED}] [${ORDER}] [data-testid^="${PROJECT_ROW}"] [data-testid]:is(${PROJECT_ICON})+* [dir="auto"],[${TITLED}] [${ORDER}] ${NO_PROJECT_HEADER} [dir="auto"]{color:var(${TITLE_COLOR})!important;font-weight:400!important;font-size:14.5px!important}
[${ORDER}] [data-testid^="sidebar-workspace-title-"]{opacity:.65}
[${ORDER}] [data-testid^="sidebar-workspace-list-"]{padding-left:12px}
[${ORDER}] [aria-selected="true"] [data-testid^="sidebar-workspace-title-"]{opacity:1;font-weight:600!important}
[${TINT}]{--spaces-shade:color-mix(in srgb,var(${TINT_COLOR}) 80%,black);border-radius:8px;margin:2px 0 4px;background:color-mix(in srgb,var(--spaces-shade) 8%,transparent)}
[${TINT}] [data-testid^="${PROJECT_ROW}"]{border-radius:8px;background:transparent!important}
[${TINT}] [data-testid^="${PROJECT_ROW}"]:hover{background:color-mix(in srgb,var(--spaces-shade) 20%,transparent)!important}
[${ORDER}] [data-testid^="${WORKSPACE_ROW}"][aria-selected="true"]{background:transparent!important}
`;

// The address Paseo gives an open workspace.
const WORKSPACE_PATH = /^\/h\/([^/]+)\/workspace\/([^/]+)\/?$/;
/** On a row being unfolded, so another plugin doing the same does not press it closed again. */
const UNFOLDING = "data-paseo-unfolding";
const UNFOLDING_MS = 1_500;
const RENDER_MS = 150;

/** The modifier Paseo's "jump to workspace" shortcut uses with a digit on this client. */
export type JumpModifier = "meta" | "ctrl" | "alt";
const MODIFIERS = ["meta", "ctrl", "alt", "shift"] as const;
const JUMPS = 9;

/**
 * Paseo's number badge inside a workspace row: a lone digit in a box of its own, laid over the
 * end of the row. Returns that overlay.
 */
function badgeIn(row: Element): Element | null {
  for (const leaf of row.querySelectorAll("*")) {
    if (leaf.children.length > 0 || !/^[1-9]$/.test(leaf.textContent ?? "")) continue;
    const overlay = leaf.parentElement?.parentElement;
    if (!overlay || overlay === row || !row.contains(overlay) || overlay.hasAttribute(OWNED))
      continue;
    if (leaf.parentElement!.children.length !== 1 || overlay.children.length !== 1) continue;
    // Last in its parent, but for a badge of ours beside it.
    const after = overlay.nextElementSibling;
    if (!after || (after.hasAttribute(OWNED) && !after.nextElementSibling)) return overlay;
  }
  return null;
}

/** Child positions leading from `from` down to `to`. */
function pathBetween(from: Element, to: Element): number[] {
  const path: number[] = [];
  for (let node = to; node !== from; node = node.parentElement!)
    path.unshift([...node.parentElement!.children].indexOf(node));
  return path;
}
function walk(from: Element, path: readonly number[]): Element | null {
  let node: Element | null = from;
  for (const index of path) node = node?.children[index] ?? null;
  return node;
}

const PREFERENCES = '[data-testid="sidebar-display-preferences-menu"]';
/** Our button beside Paseo's sidebar settings, which opens the Spaces menu. */
export const HEADER_BUTTON = `[${OWNED}="menu"]`;
/** Lucide's "layers", the icon the Spaces row has. */
const LAYERS =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>';

export interface HeaderMenu {
  /** Whether the button is in the sidebar, so the Spaces row need not be. */
  shown(value: boolean): void;
  toggle(button: Element): void;
}

export interface SidebarOptions {
  /** The Spaces menu, to be opened from a button beside Paseo's sidebar settings. */
  menu?: HeaderMenu;
  /**
   * Number the workspaces of the current Space for Paseo's jump shortcut, which uses this
   * modifier with a digit. Left out, Paseo's own numbers stay.
   */
  jump?: JumpModifier;
  /** Told what the sidebar shows, for phones to show the same. */
  onShow?: (seen: Seen) => void;
  /** Where the jump keys are listened for. Defaults to the window, where Paseo listens. */
  keyTarget?: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  /** The event being dispatched right now. Defaults to the window's. */
  currentEvent?: () => Event | undefined;
  /** Calls `onChange` when the sidebar may have re-rendered. Defaults to a MutationObserver. */
  observe?: (onChange: () => void) => { disconnect(): void };
  /** The address the app is showing. Defaults to the window's. */
  path?: () => string;
}

function workspaceAt(path: string) {
  const match = WORKSPACE_PATH.exec(path);
  if (!match) return null;
  try {
    return { serverId: decodeURIComponent(match[1]), workspaceId: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

/**
 * What holds a project in the column, and so is what can be ordered there. Paseo wraps each
 * project to drag it, in more or fewer layers by version.
 */
function blockOf(row: Element): HTMLElement {
  const group = row.closest('[role="group"]') ?? row;
  const column = group.closest(PROJECT_COLUMN);
  let block = group;
  if (column) while (block.parentElement !== column) block = block.parentElement!;
  else if (group.parentElement!.children.length === 1) block = group.parentElement!;
  return block as HTMLElement;
}

const keyOf = (element: Element, prefix: string) =>
  (element.getAttribute("data-testid") ?? "").slice(prefix.length);

/** The first element under `root` whose content is only text, outside `skip`. */
function textLeaf(root: Element, skip: Element): Element | null {
  for (const element of root.querySelectorAll("*")) {
    if (skip.contains(element) || element.children.length > 0) continue;
    if (element.textContent?.trim()) return element;
  }
  return null;
}

export function mountSidebar(doc: Document, store: Store, options: SidebarOptions = {}) {
  const style = doc.createElement("style");
  style.setAttribute(OWNED, "style");
  style.textContent = CSS;
  doc.head.appendChild(style);

  const hidden = new Set<Element>();
  const sections = new Set<Element>();
  let failedMove: string | null = null;
  const pathNow = options.path ?? (() => doc.defaultView?.location?.pathname ?? "");
  const placeOf = (path: string) => {
    const workspace = workspaceAt(path);
    return workspace ? `${workspace.serverId}:${workspace.workspaceId}` : path;
  };
  let followed = placeOf(pathNow());
  let scheduled = false;
  let stopped = false;

  function hide(element: Element, hide: boolean) {
    if (hide && !element.hasAttribute(HIDDEN)) {
      element.setAttribute(HIDDEN, "");
      hidden.add(element);
    } else if (!hide && element.hasAttribute(HIDDEN)) {
      element.removeAttribute(HIDDEN);
      hidden.delete(element);
    }
  }
  function revealAll() {
    for (const element of hidden) element.removeAttribute(HIDDEN);
    hidden.clear();
  }

  // Every Space is a heading with its projects under it. Paseo draws the projects as one column,
  // so they are put in order with CSS and none of its own elements move.
  const headings = new Map<string, HTMLElement>();
  const ordered = new Set<HTMLElement>();

  function heading(id: string) {
    let button = headings.get(id);
    if (button) return button;
    button = doc.createElement("button");
    (button as HTMLButtonElement).type = "button";
    button.setAttribute(OWNED, "space");
    button.append(doc.createElement("span"), doc.createElement("span"));
    button.children[1].setAttribute("aria-hidden", "true");
    button.addEventListener("click", () => {
      // With Paseo's own section folded, a press opens it and this Space.
      const section = doc.querySelector(SECTION_HEADER) as HTMLElement | null;
      const group = id === OTHERS ? id : null;
      if (section?.getAttribute("aria-expanded") !== "false")
        return group ? store.toggleGroup(group) : store.toggle(id);
      if (group) store.unfold(group);
      else store.select(id);
      section.click();
    });
    headings.set(id, button);
    return button;
  }

  const colorOf = iconColors(doc, () => schedule());
  function tint(block: HTMLElement, color: string | null) {
    if (!color) {
      block.removeAttribute(TINT);
      block.style.removeProperty(TINT_COLOR);
      return;
    }
    if (!block.hasAttribute(TINT)) block.setAttribute(TINT, "");
    if (block.style.getPropertyValue(TINT_COLOR) !== color)
      block.style.setProperty(TINT_COLOR, color);
  }

  function order(element: HTMLElement, value: number) {
    if (element.getAttribute(ORDER) !== String(value)) element.setAttribute(ORDER, String(value));
    if (element.style.order !== String(value)) element.style.order = String(value);
    ordered.add(element);
  }
  // Paseo creates a row's "new workspace" button when the pointer first enters the row, and keeps
  // it from then on. For one that is to stay on show, the row is told the pointer came by.
  const woken = new WeakSet<Element>();
  function point(row: Element, type: "pointerover" | "pointerout") {
    const view = doc.defaultView;
    const Event = view?.PointerEvent ?? view?.Event;
    if (Event) row.dispatchEvent(new Event(type, { bubbles: true, pointerType: "mouse" }));
  }
  function showCreate(row: Element, wanted: boolean) {
    const created = row.querySelector(`[data-testid^="${NEW_WORKSPACE}"]`) !== null;
    if (wanted && !created) {
      woken.add(row);
      point(row, "pointerover");
    } else if (created && woken.delete(row)) point(row, "pointerout");
  }

  // A button before Paseo's "new workspace" one, on each project in Recent. Paseo only draws
  // that one once the row has been hovered, which is also when ours is wanted.
  const suspendButtons = new Map<Element, { button: HTMLElement; used: () => number }>();
  function placeSuspend(row: Element, key: string, used: (() => number) | null) {
    let entry = suspendButtons.get(row);
    const create = used
      ? [...row.querySelectorAll(`[data-testid^="${NEW_WORKSPACE}"]`)].find(
          (one) => keyOf(one, NEW_WORKSPACE) === key,
        )
      : undefined;
    // Paseo keeps a slot of its own around its button.
    const slot = create?.parentElement;
    if (!used || !slot?.parentElement) {
      entry?.button.remove();
      suspendButtons.delete(row);
      return;
    }
    if (!entry) {
      const button = doc.createElement("button");
      button.setAttribute("type", "button");
      button.setAttribute(OWNED, "suspend");
      button.setAttribute("aria-label", SUSPEND_LABEL);
      button.setAttribute("title", SUSPEND_LABEL);
      button.innerHTML = PAUSE;
      // The row folds, drags and opens its menu: keep the press to ourselves.
      for (const type of ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup"])
        button.addEventListener(type, (event) => event.stopPropagation());
      const added = { button, used };
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        void store.suspend(keyOf(row, PROJECT_ROW), added.used());
      });
      suspendButtons.set(row, added);
      entry = added;
    }
    entry.used = used;
    if (entry.button.nextElementSibling !== slot)
      slot.parentElement.insertBefore(entry.button, slot);
  }
  function clearSuspends() {
    for (const { button } of suspendButtons.values()) button.remove();
    suspendButtons.clear();
  }

  function clearGroups() {
    clearSuspends();
    for (const element of ordered) {
      element.style.order = "";
      element.removeAttribute(ORDER);
      tint(element, null);
      element.removeAttribute(CLOSED);
      element.removeAttribute(EMPTY);
      hide(element, false);
    }
    ordered.clear();
    for (const element of doc.querySelectorAll(`[${FLAT}]`)) element.removeAttribute(FLAT);
    for (const button of headings.values()) button.remove();
    headings.clear();
    const root = (doc.querySelector(PROJECT_LIST) ?? doc.body) as HTMLElement;
    root.style.removeProperty(TITLE_COLOR);
    root.removeAttribute(TITLED);
    revealAll();
  }

  // Storage can be missing or refuse: the names then stay muted until a project is opened.
  function recall(): string | null {
    try {
      return doc.defaultView?.localStorage?.getItem(TITLE_MEMORY) ?? null;
    } catch {
      return null;
    }
  }
  function remember(color: string) {
    try {
      if (recall() !== color) doc.defaultView?.localStorage?.setItem(TITLE_MEMORY, color);
    } catch {
      /* Not allowed: see recall. */
    }
  }

  /**
   * What the sidebar is grouped into: the Spaces, or recent projects ungrouped at the root with
   * the rest under Others once recency is known.
   */
  function grouping({ layout, recentView, recent, suspended }: Snapshot) {
    const lately = recentView ? recent : null;
    const groups = lately ? [{ id: OTHERS, name: "Others" }] : layout.spaces;
    /** When a project, or with no key the "No project" workspaces, was last used lately. */
    const usedAt = (key: string, block: Element) => {
      let used = lately?.projects[key] ?? 0;
      for (const row of block.querySelectorAll(`[data-testid^="${WORKSPACE_ROW}"]`))
        used = Math.max(used, lately?.workspaces[keyOf(row, WORKSPACE_ROW)] ?? 0);
      return used;
    };
    /** The group of a project, or with no key of the "No project" workspaces. */
    const groupOf = (key: string, block: Element) => {
      if (!lately) return spaceFor(layout, key);
      return usedAt(key, block) > (suspended[key] ?? 0) ? RECENT : OTHERS;
    };
    /** Where a group's projects sit among the headings. Recent sits at the root (before Others). */
    const placeIn = (id: string) =>
      id === RECENT ? 1 : (groups.findIndex((one) => one.id === id) + 1) * 2 + 1;
    return { groups, groupOf, placeIn, usedAt };
  }
  type Grouping = ReturnType<typeof grouping>;

  // The workspaces with no project go where unsorted projects do, above them. Paseo draws them
  // outside the column of projects, so the column gives up its own box for the two to be ordered.
  function groupLoose(snapshot: Snapshot, { groupOf, placeIn }: Grouping, column: Element) {
    const loose = doc.querySelector(NO_PROJECT) as HTMLElement | null;
    if (!loose || loose.parentElement !== column.parentElement) return;
    if (!column.hasAttribute(FLAT)) column.setAttribute(FLAT, "");
    const group = groupOf("", loose);
    order(loose, placeIn(group));
    hide(loose, group !== RECENT && snapshot.collapsed.includes(group));
    const open = loose.querySelector(`[data-testid^="${WORKSPACE_ROW}"]`) !== null;
    if (loose.hasAttribute(CLOSED) === open) loose.toggleAttribute(CLOSED, !open);
    tint(loose, open ? NEUTRAL : null);
  }

  const keysIn = (root: ParentNode, prefix: string) =>
    [...root.querySelectorAll(`[data-testid^="${prefix}"]`)].map((one) => keyOf(one, prefix));

  function report() {
    if (!options.onShow) return;
    const seen: Seen = { ...emptyMirror(), letters: {} };
    for (const row of doc.querySelectorAll(`[data-testid^="${PROJECT_ROW}"]`)) {
      const key = keyOf(row, PROJECT_ROW);
      const block = row.closest('[role="group"]') ?? row;
      const icon = row.querySelector(PROJECT_ICON);
      const color = icon && colorOf(icon);
      const workspaces = keysIn(block, WORKSPACE_ROW);
      seen.projects.push(key);
      if (color) (icon.querySelector("img") ? seen.tints : seen.letters)[key] = color;
      if (workspaces.length) seen.workspaces[key] = workspaces;
      else seen.folded.push(key);
    }
    for (const row of doc.querySelectorAll(`[data-testid^="${WORKSPACE_ROW}"]`))
      seen.agents[keyOf(row, WORKSPACE_ROW)] = keysIn(row, AGENT_ROW);
    options.onShow(seen);
  }

  function groupProjects(snapshot: Snapshot) {
    const { collapsed } = snapshot;
    const grouped = grouping(snapshot);
    const { groups, groupOf, placeIn, usedAt } = grouped;
    const list = doc.querySelector(PROJECT_LIST) ?? doc.body;
    const keys: string[] = [];
    let column: Element | null = null;
    for (const row of doc.querySelectorAll(`[data-testid^="${PROJECT_ROW}"]`)) {
      const key = keyOf(row, PROJECT_ROW);
      keys.push(key);
      const block = blockOf(row);
      column = block.parentElement;
      const own = groupOf(key, block);
      order(block, placeIn(own));
      hide(block, own !== RECENT && collapsed.includes(own));
      const icon = row.querySelector(PROJECT_ICON);
      const open = block.querySelector(`[data-testid^="${WORKSPACE_ROW}"]`) !== null;
      if (block.hasAttribute(CLOSED) === open) block.toggleAttribute(CLOSED, !open);
      tint(block, open && icon ? colorOf(icon) : null);
      // Folded, a project has no rows to tell by: that takes what its hosts listed.
      const empty =
        !open && (block.querySelector(GHOST_ROW) !== null || snapshot.empty.includes(key));
      if (block.hasAttribute(EMPTY) !== empty) block.toggleAttribute(EMPTY, empty);
      showCreate(row, empty);
      placeSuspend(row, key, own === RECENT ? () => usedAt(key, block) : null);
    }
    if (column) groupLoose(snapshot, grouped, column);
    // Project names are titles: give them the colour of the text, not Paseo's muted one.
    const name = list.querySelector('[data-testid^="sidebar-workspace-title-"]');
    const seen = name && doc.defaultView?.getComputedStyle?.(name)?.color;
    const text = seen || recall();
    if (seen) remember(seen);
    const root = list as HTMLElement;
    if (text && root.style.getPropertyValue(TITLE_COLOR) !== text)
      root.style.setProperty(TITLE_COLOR, text);
    if (text && !root.hasAttribute(TITLED)) root.setAttribute(TITLED, "");
    // A row the store has not heard of may be a project just created, for the current Space.
    void store.notice(keys);

    // Without project rows the headings belong only to a folded section, not to other views.
    const section = doc.querySelector(SECTION_HEADER);
    const folded = section?.getAttribute("aria-expanded") === "false";
    const end = list.querySelector(LIST_END);
    const parent = column ?? (folded ? (end?.parentElement ?? list) : null);
    if (!parent) return clearGroups();
    // Look like Paseo's own section heading, in whichever theme is on.
    const title = doc.querySelector(SECTION_TITLE);
    const look = title && doc.defaultView?.getComputedStyle?.(textLeaf(title, doc.head) ?? title);
    for (const [id, button] of headings)
      if (!groups.some((group) => group.id === id)) {
        button.remove();
        headings.delete(id);
      }
    groups.forEach((space, index) => {
      const button = heading(space.id);
      if (button.parentElement !== parent)
        parent.insertBefore(button, parent === end?.parentElement ? end : null);
      order(button, (index + 1) * 2);
      if (look && (button.style.color !== look.color || button.style.font !== look.font))
        Object.assign(button.style, { color: look.color, font: look.font });
      const open = !folded && !collapsed.includes(space.id);
      const [name, chevron] = button.children;
      if (name.textContent !== space.name) name.textContent = space.name;
      if (chevron.textContent !== (open ? "⌄" : "›")) chevron.textContent = open ? "⌄" : "›";
      if (button.getAttribute("aria-expanded") !== String(open))
        button.setAttribute("aria-expanded", String(open));
    });
  }

  // Paseo drags project blocks to reorder them. Where one is let go also says which Space it
  // is for: the one whose heading is last above the pointer. The headings stay put while Paseo
  // shuffles the blocks, so they are what is measured.
  let drag: { key: string; x: number; y: number; moved: boolean } | null = null;

  function spaceAt({ clientX, clientY }: PointerEvent): string | null {
    const { layout } = store.getSnapshot();
    let found: string | null = null;
    for (const space of layout.spaces) {
      const box = headings.get(space.id)?.getBoundingClientRect();
      if (!box || clientX < box.left || clientX > box.right) return null;
      if (found === null || clientY >= box.top) found = space.id;
    }
    return found;
  }
  function markDrop(id: string | null) {
    for (const [space, button] of headings) {
      if (space !== id) button.removeAttribute(DROP);
      else if (!button.hasAttribute(DROP)) button.setAttribute(DROP, "");
    }
  }
  /** The Space the drag would move its project to, if that is not where it is. */
  function destination(event: PointerEvent) {
    if (!drag?.moved) return null;
    const id = spaceAt(event);
    return id === spaceFor(store.getSnapshot().layout, drag.key) ? null : id;
  }
  function endDrag() {
    drag = null;
    markDrop(null);
  }
  const dragEvents = {
    pointerdown(event: PointerEvent) {
      endDrag();
      const row = (event.target as Element | null)?.closest?.(`[data-testid^="${PROJECT_ROW}"]`);
      if (row && !event.button && !(event.target as Element).closest(`[${OWNED}="suspend"]`))
        drag = {
          key: keyOf(row, PROJECT_ROW),
          x: event.clientX,
          y: event.clientY,
          moved: false,
        };
    },
    pointermove(event: PointerEvent) {
      if (!drag) return;
      drag.moved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= DRAG_PX;
      markDrop(destination(event));
    },
    pointerup(event: PointerEvent) {
      const target = destination(event);
      const key = drag?.key;
      endDrag();
      if (target && key) void store.assign(key, target);
    },
    pointercancel: endDrag,
    // Escape calls Paseo's drag off.
    keydown(event: KeyboardEvent) {
      if (event.key === "Escape") endDrag();
    },
  };
  for (const [type, listener] of Object.entries(dragEvents))
    doc.addEventListener(type, listener as EventListener, true);

  // Paseo's menus close on Escape and hand focus back themselves.
  function closeMenu(menu: Element) {
    const view = doc.defaultView;
    const Event = view?.KeyboardEvent ?? view?.Event;
    if (!Event) return;
    const escape = new Event("keydown", { key: "Escape", bubbles: true, cancelable: true });
    if ((escape as KeyboardEvent).key !== "Escape")
      Object.defineProperty(escape, "key", { value: "Escape" });
    menu.dispatchEvent(escape);
  }

  function decorateMenus({ layout, saving, error, recentView }: Snapshot) {
    // Recent and Others sort themselves: there is no Space to move to.
    if (recentView) for (const section of sections) section.remove();
    if (recentView) return sections.clear();
    for (const marker of doc.querySelectorAll(`[data-testid^="${MENU_MARKER}"]`)) {
      const key = keyOf(marker, MENU_MARKER);
      const menu = marker.closest('[role="menu"]') ?? marker.parentElement;
      if (!menu) continue;
      let section = [...menu.children].find((child) => child.getAttribute(OWNED) === "move");
      const problem = failedMove === key ? error : null;
      const stamp = JSON.stringify([key, layout.spaces, spaceFor(layout, key), saving, problem]);
      if (section?.getAttribute("data-stamp") === stamp) continue;
      if (!section) {
        section = doc.createElement("div");
        section.setAttribute(OWNED, "move");
        menu.appendChild(section);
        sections.add(section);
      }
      section.setAttribute("data-stamp", stamp);
      // The menu colours its items inline per theme; borrow its own text style.
      const look = doc.defaultView?.getComputedStyle?.(textLeaf(marker, section) ?? marker);
      if (look)
        Object.assign((section as HTMLElement).style, { color: look.color, font: look.font });
      section.replaceChildren();
      const label = doc.createElement("span");
      label.textContent = "Move to space";
      section.appendChild(label);
      for (const space of layout.spaces) {
        const item = doc.createElement("button");
        item.type = "button";
        item.setAttribute("role", "menuitemradio");
        const checked = spaceFor(layout, key) === space.id;
        item.setAttribute("aria-checked", String(checked));
        item.disabled = saving;
        // Check in the icon column, where Paseo's own menu items put their icons.
        const check = doc.createElement("span");
        check.textContent = checked ? "✓" : "";
        const name = doc.createElement("span");
        name.textContent = space.name;
        item.append(check, name);
        item.addEventListener("click", () => {
          void store.assign(key, space.id).then((ok) => {
            failedMove = ok ? null : key;
            if (ok && menu.isConnected) closeMenu(menu);
            else schedule();
          });
        });
        section.appendChild(item);
      }
      if (problem) {
        const alert = doc.createElement("div");
        alert.setAttribute("role", "alert");
        alert.textContent = problem;
        section.appendChild(alert);
      }
    }
    for (const section of sections) if (!section.isConnected) sections.delete(section);
  }

  // --- Workspace numbers -------------------------------------------------------------------
  // Paseo numbers the first nine workspaces of the whole sidebar, hidden ones included, so in
  // grouped or folded Spaces the numbers would be out of order or missing. Then we take the
  // shortcut over: the digits count the rows on show, top to bottom.

  /** The workspace rows on show, top to bottom, when that is not Paseo's list; otherwise null. */
  function shownRows(): HTMLElement[] | null {
    if (store.getSnapshot().status !== "ready") return null;
    const all = doc.querySelectorAll(`[data-testid^="${WORKSPACE_ROW}"]`);
    const rows: HTMLElement[] = [];
    const seen = new Set<string>();
    for (const row of all) {
      const key = keyOf(row, WORKSPACE_ROW);
      if (row.closest(`[${HIDDEN}]`) || seen.has(key)) continue;
      seen.add(key);
      rows.push(row as HTMLElement);
    }
    const place = (row: Element) => Number(row.closest(`[${ORDER}]`)?.getAttribute(ORDER) ?? 0);
    const sorted = [...rows].sort((a, b) => place(a) - place(b));
    const moved = sorted.some((row, index) => row !== rows[index]);
    return moved || rows.length < all.length ? sorted : null;
  }

  /** The digit of a jump key press that is ours to answer, or 0. */
  function jumpDigit(event: Event | undefined): number {
    const key = event as KeyboardEvent | undefined;
    if (!options.jump || !key || key.type !== "keydown" || key.isComposing) return 0;
    const digit = /^Digit([1-9])$/.exec(key.code ?? "");
    if (!digit) return 0;
    for (const modifier of MODIFIERS)
      if (Boolean(key[`${modifier}Key`]) !== (modifier === options.jump)) return 0;
    // Paseo leaves Ctrl with a digit to a focused terminal.
    const target = key.target as Element | null;
    if (options.jump === "ctrl" && target?.closest?.('[data-testid="terminal-surface"], .xterm'))
      return 0;
    return shownRows() ? Number(digit[1]) : 0;
  }

  function onJump(event: Event) {
    const digit = jumpDigit(event);
    if (!digit) return;
    // Paseo must not also jump, to the workspace it numbers this way.
    event.stopImmediatePropagation();
    const row = shownRows()?.[digit - 1];
    if (!row) return;
    event.preventDefault();
    row.click();
  }

  // Paseo's key listener is on the window too and may run before ours; it has no way for a
  // plugin to claim a key. It does stand aside while the page is not visible, so for the length
  // of a jump key press that is ours, the page says it is hidden.
  function claimJumps() {
    const view = doc.defaultView;
    const target = options.keyTarget ?? view;
    if (!options.jump || !target) return () => {};
    const current = options.currentEvent ?? (() => view?.event);
    let inherited: PropertyDescriptor | undefined;
    for (let proto = Object.getPrototypeOf(doc); proto && !inherited; ) {
      inherited = Object.getOwnPropertyDescriptor(proto, "visibilityState");
      proto = Object.getPrototypeOf(proto);
    }
    let claimed = false;
    try {
      Object.defineProperty(doc, "visibilityState", {
        configurable: true,
        get: () => (jumpDigit(current()) ? "hidden" : (inherited?.get?.call(doc) ?? "visible")),
      });
      claimed = true;
    } catch {
      /* Not allowed: Paseo may jump first, and our jump then follows it. */
    }
    target.addEventListener("keydown", onJump, true);
    return () => {
      target.removeEventListener("keydown", onJump, true);
      if (claimed) delete (doc as unknown as Record<string, unknown>).visibilityState;
    };
  }

  const badges = new Set<Element>();
  const covered = new Set<Element>();
  function cover(element: Element, keep: Set<Element>) {
    keep.add(element);
    if (!element.hasAttribute(COVERED)) element.setAttribute(COVERED, "");
    covered.add(element);
  }
  function clearNumbers(keepBadges = new Set<Element>(), keepCovered = new Set<Element>()) {
    for (const badge of badges)
      if (!keepBadges.has(badge)) {
        badge.remove();
        badges.delete(badge);
      }
    for (const element of covered)
      if (!keepCovered.has(element)) {
        element.removeAttribute(COVERED);
        covered.delete(element);
      }
  }

  // Paseo shows its badges while the jump modifier is held. Ours go up with them: a copy of
  // Paseo's badge on each of the first nine rows on show, Paseo's own covered.
  function numberRows() {
    const rows = options.jump ? shownRows() : null;
    const all = rows ? [...doc.querySelectorAll(`[data-testid^="${WORKSPACE_ROW}"]`)] : [];
    const theirs = new Map<Element, Element>();
    for (const row of all) {
      const badge = badgeIn(row);
      if (badge) theirs.set(row, badge);
    }
    const sample = theirs.entries().next().value;
    if (!rows || !sample) return clearNumbers();
    const [sampleRow, sampleBadge] = sample;
    // Where a row keeps its badge, and what Paseo fades under it: the row's trailing details.
    const place = pathBetween(sampleRow, sampleBadge.parentElement!);
    const trailingOf = (content: Element) =>
      content.firstElementChild?.lastElementChild?.firstElementChild?.lastElementChild ?? null;
    const keepBadges = new Set<Element>();
    const keepCovered = new Set<Element>();
    rows.forEach((row, index) => {
      const their = theirs.get(row);
      if (their) cover(their, keepCovered);
      if (index >= JUMPS) return;
      const content = their?.parentElement ?? walk(row, place);
      if (!content) return;
      let badge = [...content.children].find((child) => child.getAttribute(OWNED) === "number");
      if (!badge) {
        badge = sampleBadge.cloneNode(true) as Element;
        badge.removeAttribute(COVERED);
        badge.setAttribute(OWNED, "number");
        badge.setAttribute("aria-hidden", "true");
        content.appendChild(badge);
        badges.add(badge);
      }
      keepBadges.add(badge);
      const digit = badge.firstElementChild!.firstElementChild!;
      if (digit.textContent !== String(index + 1)) digit.textContent = String(index + 1);
      // A row Paseo left unnumbered still shows its details where the badge goes.
      const trailing = their ? null : trailingOf(content);
      if (trailing && trailing !== badge && !trailing.contains(badge)) cover(trailing, keepCovered);
    });
    clearNumbers(keepBadges, keepCovered);
  }

  function rowFor(prefix: string, key: string) {
    for (const row of doc.querySelectorAll(`[data-testid^="${prefix}"]`))
      if (keyOf(row, prefix) === key) return row as HTMLElement;
    return null;
  }

  function unfold(project: string, workspaceKey: string) {
    const row = rowFor(PROJECT_ROW, project);
    const group = row?.closest('[role="group"]');
    // A folded project renders no workspace rows, and pressing an open one would fold it.
    if (
      row &&
      group &&
      !rowFor(WORKSPACE_ROW, workspaceKey) &&
      !group.querySelector(`[data-testid^="${WORKSPACE_ROW}"]`) &&
      !row.hasAttribute(UNFOLDING)
    ) {
      row.setAttribute(UNFOLDING, "");
      row.click();
      setTimeout(() => row.removeAttribute(UNFOLDING), UNFOLDING_MS);
    }
    // Once the sidebar has rendered, a long one may need to scroll to the row.
    setTimeout(
      () => rowFor(WORKSPACE_ROW, workspaceKey)?.scrollIntoView?.({ block: "nearest" }),
      RENDER_MS,
    );
  }

  // A workspace opened from outside the sidebar (⌘K, a notification, another plugin) is shown
  // here. Only a change of workspace counts: switching Spaces must not snap back to the open one.
  function follow() {
    const path = pathNow();
    const place = placeOf(path);
    if (place === followed) return;
    followed = place;
    const workspace = workspaceAt(path);
    if (!workspace) return;
    void store.reveal(workspace.serverId, workspace.workspaceId).then((project) => {
      if (project !== null && !stopped) unfold(project, place);
    });
  }

  let menuButton: HTMLElement | null = null;
  function placeMenuButton() {
    const { menu } = options;
    if (!menu) return;
    // Recent and Others has nothing to set, so it has no menu.
    const preferences = store.getSnapshot().recentView ? null : doc.querySelector(PREFERENCES);
    // Paseo wraps its button in a column of its own; ours goes in the row that holds that.
    let before = preferences;
    const wrapper = before?.parentElement;
    if (wrapper && doc.defaultView?.getComputedStyle?.(wrapper)?.flexDirection === "column")
      before = wrapper;
    const parent = before?.parentElement;
    if (!preferences || !before || !parent) {
      menuButton?.remove();
      return menu.shown(false);
    }
    if (!menuButton) {
      const button = doc.createElement("button");
      button.setAttribute("type", "button");
      button.setAttribute(OWNED, "menu");
      button.setAttribute("aria-label", "Spaces");
      button.setAttribute("title", "Spaces");
      button.innerHTML = LAYERS;
      // The header folds Paseo's section when pressed: keep the press to ourselves.
      button.addEventListener("pointerdown", (event) => event.stopPropagation());
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        menu.toggle(button);
      });
      menuButton = button;
    }
    if (menuButton.nextElementSibling !== before || menuButton.parentElement !== parent)
      parent.insertBefore(menuButton, before);
    // The colour of Paseo's icon beside it, in whichever theme is on.
    const stroke = preferences.querySelector("svg")?.getAttribute("stroke");
    if (stroke && menuButton.style.color !== stroke) menuButton.style.color = stroke;
    menu.shown(true);
  }

  function apply() {
    scheduled = false;
    if (stopped) return;
    const snapshot = store.getSnapshot();
    if (snapshot.status !== "ready") {
      clearGroups();
      clearNumbers();
      return;
    }
    groupProjects(snapshot);
    report();
    numberRows();
    decorateMenus(snapshot);
    follow();
    placeMenuButton();
  }
  function schedule() {
    if (scheduled || stopped) return;
    scheduled = true;
    queueMicrotask(apply);
  }

  const observer =
    options.observe?.(schedule) ??
    (() => {
      const observer = new MutationObserver(schedule);
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      return observer;
    })();
  const unsubscribe = store.subscribe(schedule);
  const unclaim = claimJumps();
  apply();

  return () => {
    stopped = true;
    observer.disconnect();
    unsubscribe();
    for (const [type, listener] of Object.entries(dragEvents))
      doc.removeEventListener(type, listener as EventListener, true);
    unclaim();
    clearGroups();
    clearNumbers();
    menuButton?.remove();
    options.menu?.shown(false);
    for (const section of sections) section.remove();
    sections.clear();
    style.remove();
  };
}
