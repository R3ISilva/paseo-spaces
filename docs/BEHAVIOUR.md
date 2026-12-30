# Project Groups: behaviour

What the plugin does, written before the code and kept in step with it. Tests cite these
sections.

## Data

- A **layout** is stored once per host, in host settings `layout` (version 1):
  `{ spaces: [{ id, name }], assignments: { [projectViewKey]: spaceId }, home?: spaceId }`.
- A project is identified by its **sidebar view key**, the key Paseo's own sidebar uses for a
  project row: the project key when it is unique on its host, otherwise
  `JSON.stringify([serverId, projectId])`. The same project on two hosts shares one key.
- A project without an assignment, or assigned to a Space that no longer exists, belongs to the
  **first** Space.
- **New projects** join the current Space. A project that appears on a host after a desktop or
  web window first listed that host gets the window's current Space, as soon as its row shows
  in the sidebar. When no window has focus at that moment (a folder picker is open, say), the
  next window to get focus places it as soon as it does. Only the window with focus places
  projects, so two open windows do not race. Phones never place projects: their sidebar is not filtered.
- Projects a host already has when a window first lists it keep their place, and a project
  whose key already has a Space (one removed and added again, say) keeps that Space. A project
  created while no desktop or web window is open belongs to the first Space.
- **Reordering** moves a Space one place up or down the list, stopping at either end. Only the
  order changes: every project stays in its Space. Projects without an assignment stay too, so
  when a move takes their Space off the top the layout records it as `home`, and drops `home`
  again once that Space is back on top. Removing the `home` Space moves its unsorted projects
  with the rest, to the first remaining Space.
- The default layout is one Space, "Main".
- Space names are trimmed, 1 to 60 characters. A new Space is named "Space N", N being one more
  than the number of Spaces, or the next number not already taken.
- Removing a Space needs at least two. Its projects move to the first remaining Space.

## Current Space

- Each client keeps its own **current Space**. It is remembered across restarts where the client
  has local storage, and falls back to the first Space when the remembered one is gone.
- Switching never touches agents, workspaces or the open chat.

## Switcher (sidebar header item)

- Only while the sidebar is grouped by Space. With Recent and Others on, there is no button, row
  or shortcut, as there is nothing to set.
- On the desktop app and web, a "layers" button beside Paseo's Workspaces settings opens the
  menu, which hangs from it. The plugin's header row is then left empty. Where that settings
  button is not in the sidebar, the row shows instead: built on Paseo's `SidebarRow`, labelled
  with the current Space and a chevrons icon.
- The menu belongs to the row, so hiding Spaces in Settings, Sidebar leaves the button with
  nothing to open.
- **Phones (the native apps)** have no switcher and no row: see "Phone sidebar".
- Pressing it opens a popover (a bottom sheet on compact layouts) with:
  - every Space, the current one checked; on keyboard clients each of the first nine shows the
    digit that picks it
  - New space, which creates and switches to it
  - Rename "X"…, an inline field: Enter or Save saves, Cancel or Escape discards, blank is refused
  - Remove "X"…, a confirmation: "Remove “X”? Its projects move to Y." with Remove and Cancel
    (Cancel holds focus). Disabled when only one Space is left.
  - Manage spaces…, which opens the manage screen
- Spaces load when the app starts. A host reached through another host (a phone paired with
  one host, using a plugin on a second) can take a while to reconnect, so a failed first load
  is tried again after 1, 2, 4 and 8 seconds, then every 15, and shows as loading meanwhile.
  Only after about 45 seconds of failures does the popover show the error, with Try again,
  which starts over.
- Once loaded, Spaces refresh every 15 seconds and whenever the app comes back to the
  foreground. A refresh that fails keeps the Spaces as they were and shows nothing.
- A change that cannot be saved shows why in the popover.
- Except on compact layouts, the popover closes as soon as anything outside it takes focus,
  such as Paseo's command center or one of its menus opened with a shortcut. While open it
  does not take focus back: Paseo's overlays do, and two parts of the app each taking focus
  back would never finish. Closing still returns focus to where it was before the popover
  opened; an open Paseo overlay then takes it again.

## Keyboard (desktop app on macOS)

- ⌘J opens the switcher, or closes it when open. While it is open, 1 to 9 pick that Space and
  focus returns to where it was before ⌘J.
- ⌘⌥↑ and ⌘⌥↓ switch to the previous or next Space, stopping at the first and last.
- Paseo binds ⌘[ and ⌘] (previous and next workspace) and ⌘⇧ with arrows, so these are not used.
- Keys are handled before the focused element, so a terminal or editor does not swallow them.

## Command center (⌘K)

- "Switch to space: X" for every Space, "New space" and "Manage spaces". Phones get only
  "New space" and "Manage spaces".
- On desktop and web, "Group projects by space" or "Show Recent and Others" changes the view. With
  Recent and Others on show, it is the only entry.

## Sidebar (desktop app and web)

- Each Space is a heading with its projects under it. Pressing a heading folds them away or
  opens them; which are folded is remembered per client. Opening one, switching to it, or
  opening one of its workspaces makes it the current Space, which new projects join.
- An open project's block is tinted with the most common colour of its icon: the square behind its
  letter, or the pixels of its image, where a real colour counts over black, white and grey. A
  closed project is a plain compact row.
- A project with no workspaces has no fold arrow: the + takes its place and is always shown.
- Headings are small capitals with a line beside them. Project names are slightly larger and
  brighter than workspace names, which are indented and dimmed until selected. The bright colour
  is taken from a workspace's name and remembered for a start with every project closed.
- Workspaces with no project (Paseo's "No project" group) sit at the top of the space that unsorted
  projects belong to, the first one unless reordered, and fold with it.
- A project dragged and let go under another Space's heading moves to that Space. The heading
  it would move to is highlighted. Escape calls the drag off.
- Each project's menu gains a "Move to space" section listing every Space, the current one
  checked. Choosing one saves and closes the menu; a failed save keeps it open with the error.
- **Workspace numbers.** Paseo's "jump to workspace" shortcut (⌘ with 1 to 9 on the Mac app, Ctrl
  on the other desktop apps, Alt in a browser) numbers the first nine workspaces of the whole
  sidebar, hidden ones included. While rows are hidden, the digits count the workspaces the
  current Space shows instead, top to bottom, pinned rows first. A digit with no workspace
  behind it opens nothing.
- The number badges Paseo shows while the modifier is held follow: each of the first nine rows on
  show gets a badge with its number in the Space, and Paseo's own are covered. They go up and
  come down with Paseo's.
- With nothing hidden (one Space, or every project in the current one) the shortcut and its
  badges are left to Paseo. So are keys pressed inside an embedded browser pane.
- A jump shortcut rebound in Paseo's settings is not followed: the new keys use Paseo's numbers,
  and the default keys still jump by Space.
- Paseo has no way for a plugin to claim a key and its listener may run first. It stands aside
  while the page is not visible, so for the length of a jump key press that is ours the document
  reports itself hidden. If a Paseo update stops honouring that, Paseo jumps first and ours
  follows.
- While the layout cannot be loaded, nothing is hidden.
- Stopping the plugin removes everything it added and shows every row again.
- Opening a workspace from outside the sidebar (the command center, a notification, another
  plugin) switches to the Space holding its project and unfolds that project. Only a change of
  workspace counts, so switching Spaces leaves the open chat alone. An unknown workspace changes
  nothing, and a project just created is left to join the current Space.

## Recent view (desktop app and web)

- On by default, switched in the command center, remembered per client.
- On, recent projects stay at the root directly under Workspaces with no heading, and the rest sit
  under a collapsible **Others** heading in place of the Spaces. Space assignments are not changed.
  Dragging between headings and "Move to space" are off.
- A project is recent if any of its agents, archived ones included, is running, or was created or
  sent a message in the last two days, on any connected host.
- "No project" workspaces stay at the root when one on show had such an agent, and go to Others
  otherwise.
- **Suspend.** Each recent project has a button beside Paseo's "new workspace" one, shown on hover.
  It moves the project to Others, as if its two days had passed. It comes back once one of its
  agents is created or sent a message after that; an agent that only goes on running does not bring
  it back. Shared by every desktop, browser and phone through the host: another client shows it
  within 15 seconds. What a client suspended while the host was away is shared once it is back.
- A project moves as soon as its host reports the new chat or message. Everything is also
  refreshed every 15 seconds. Projects keep Paseo's order within a group.

## Phone sidebar (the native apps)

- A sidebar view, "Recent and Others", chosen per device in Settings, Sidebar, Sidebar view.
  The plugin chooses it by itself the first time a phone connects, once per host, so going back
  to Paseo's list lasts. It takes the place of Paseo's own list.
- It is drawn to look like the desktop's sidebar. Pinned workspaces come first, then the recent
  projects under **Workspaces**, as on the desktop, then **Others**, folded at first. What counts
  as recent, and Suspend, are as in the Recent view. Until the hosts have answered, every project
  is listed under Workspaces.
- A phone cannot see the desktop's order, folds or icon colours, so the desktop app and web save
  them on the host about two seconds after they change, and the phone reads them every 15 seconds
  and when the app is reopened. Project and workspace order, block tints, which projects start open,
  and the Agent Tree plugin's lines come from there. A folded project keeps what it last showed.
  With several desktops, the last to change something is followed.
- The colour behind a letter never replaces a saved one: a window may not have the image yet.
- What the desktop has not shown yet goes last, by name; a new workspace goes first in its project.
  Without a known colour a block is grey. With nothing saved, recent projects start open.
- Status marks, the waiting count and times are live, not saved. A folded project shows its most
  urgent status on its icon. The waiting count is read every 15 seconds.
- Pressing a project folds or opens it, on this phone only. A long press shows its Suspend and
  + buttons, which the desktop shows under the pointer; + always shows on a project with no
  workspaces. A project checked out on several hosts is one entry.
- Pressing a workspace opens it; pressing an agent's line opens that agent. Paseo's display
  settings button and its long-press menus belong to its own list and are not available here.
- Hosts are only asked what was used lately while this view is chosen.

## Manage screen (all clients)

- Lists the Spaces (move up, move down, rename, remove, add) and every project on every connected
  host, each with a Space picker. On clients where the sidebar cannot be filtered, this is how
  Spaces are used.
- The order set here is the order everywhere: the switcher, its digits 1 to 9, ⌘⌥↑ and ⌘⌥↓, the
  command center and each project's "Move to space" section. The arrows show once there are two
  Spaces; the first has no way up and the last no way down.

## Data access

- Reads the project and workspace lists of every connected host through the client's own
  connection. Stores the layout in this host's plugin settings. No network access of its own.
