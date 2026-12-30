Project Groups turns the projects in your sidebar into collapsible, colored groups. In the app the
groups are called spaces.

It groups the projects in your sidebar into named sets, such as Work, Clients and Personal,
each shown as a heading you can fold away. Folding only changes what the sidebar shows: agents
keep running and the open chat stays where it is.

**On phones** the sidebar shows two groups, Recent and Others, switched on by itself the first time
(Paseo 0.21.2 or later is best), drawn like the one on your computer: same order, colours and folds,
once the desktop or web app has been open. Go back to Paseo's list in Settings, Sidebar, Sidebar view.
Spaces themselves show on desktop and web only.

## Switching

On the desktop and web apps, a button beside the Workspaces settings opens the Spaces menu. Press it to see every Space and pick
one, create a new Space, rename or remove the current one, or open the manage screen. Removing a
Space asks first and moves its projects to the first remaining Space.

On the desktop app for macOS, ⌘J opens the switcher and the digits 1 to 9 then pick a Space,
returning focus to where you were. ⌘⌥↑ and ⌘⌥↓ go to the previous or next Space. The command
center (⌘K) lists "Switch to space" for every Space, "New space" and "Manage spaces".

Opening a workspace from the command center, a notification or another plugin opens its
Space and unfolds its project on the desktop and web apps.

## Sorting projects

Each project's menu in the sidebar has a "Move to space" section. The manage screen lists every
project on every connected host with a Space picker for each. A project checked out on two hosts
belongs to one Space. A project you create joins the Space you are in, and projects you have not
sorted otherwise belong to the first Space.

The manage screen also sets the order of your Spaces, with the arrows beside each one. The
switcher, the digits 1 to 9 and ⌘⌥↑ and ⌘⌥↓ follow that order. Reordering never moves a project
to another Space.

## What changes in the sidebar

On the desktop app and the web app, each Space is a heading with its projects under it. Press a
heading to fold or open them; each device remembers which are folded. Drag a project under another heading to move it there. Each open project's
block is tinted with the main colour of its icon, and closed projects are compact rows. Pinned workspaces stay in
the Pinned section. Paseo's shortcut for jumping to a workspace by number (⌘1 to ⌘9 on the Mac
app, Ctrl on other desktop apps, Alt in a browser) counts the workspaces on show, top to bottom.
On phones, spaces do not show in the sidebar; Recent and Others does.

## Recent and Others

The sidebar starts grouped by use: projects that had an agent in the last two days stay at the top
right under Workspaces, and **Others** holds the rest under a collapsible heading. Your spaces are
untouched and come back when you run "Group projects by space" in the command center.

Hover a recent project and press pause to suspend it: it moves to Others on all your devices until
you start a chat or send a message there. On a phone, long-press the project to see the button.

## Setup

Keep Spaces shown in Settings, Sidebar, Header: its row is hidden while the button is in place,
but the menu comes from it. Install it on one host per desktop: each host keeps its own Spaces.

Requires Paseo 0.15 or later.

## Data and limits

It reads the project and workspace lists of the hosts you are connected to, using the
app's own connection. The Spaces and which project belongs to which are stored in this host's
plugin settings. The current Space is stored on each device. It makes no network requests of
its own.

Grouping projects, the workspace numbers and the menu section rely on how Paseo's sidebar is built, so a
Paseo update can affect them. The switcher and the manage screen use Paseo's plugin API. The
keyboard shortcuts are not part of Paseo's shortcut list and cannot be changed there.
