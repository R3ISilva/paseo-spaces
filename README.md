# Project Groups for Paseo

Group the projects in [Paseo](https://paseo.sh)'s sidebar into collapsible groups, colored by
their icons, and drag projects between them. In the app the groups are called spaces. Folding only changes what the sidebar
shows: agents keep running and the open chat stays put.

**Desktop and web only, for now.** Paseo's phone app doesn't let plugins change its sidebar, so
on a phone every project stays visible. The Spaces row there opens the screen where you sort
projects into Spaces. If you don't want the row on your phone, turn it off in the phone's
Settings, Sidebar, Header. That setting is kept per device, so the desktop keeps its switcher.

![The grouped sidebar](assets/sidebar.png)

## What it does

- **Switcher.** A button beside the sidebar's Workspaces settings. Press it for the list of Spaces,
  plus New space, Rename, Remove (with a confirmation) and Manage spaces.
- **Keyboard (desktop app on macOS).** ⌘J opens the switcher, then 1 to 9 pick a Space and focus
  goes back to where you were. ⌘⌥↑ and ⌘⌥↓ go to the previous or next Space.
- **Command center.** ⌘K lists "Switch to space: …", "New space" and "Manage spaces".
- **Sidebar.** Each Space is a section heading with its projects under it; press it to fold or open
  them, and drag a project under another heading to move it there. Each open project's block is tinted
  with the main colour of its icon; closed projects are compact rows. Workspaces with no project
  sit at the top of the first space. Paseo's jump shortcut (⌘1 to ⌘9 on the Mac app) counts the workspaces on show, top to
  bottom. Each project's menu gets a "Move to space" section. Pinned workspaces stay in Pinned.
- **Manage screen.** Every Space, with arrows to reorder them, and every project on every
  connected host, each with a Space picker. On phones, where the sidebar can't be filtered, the Spaces row opens this screen
  instead of a switcher.
- **Follows you.** Opening a workspace from the command center, a notification or another plugin
  switches to its Space and unfolds its project. Switching Spaces yourself leaves the open chat
  alone.

Projects are matched by the key Paseo's sidebar uses for them, so a project checked out on two
hosts belongs to one Space. A project you create joins the Space you are in; projects you have
not sorted otherwise belong to the first Space.

## Recent and Others

**Recent (2 days) and Others**, in the Spaces menu, groups by use instead of by space. It starts on.
Projects that had an agent in the last two days, archived agents included, stay at the top right
under Workspaces, and **Others** holds the rest under a collapsible heading. Switch it off to get
your spaces back as they were. The choice is remembered per device.

Hover a recent project and press the pause button beside "new workspace" to suspend it. It moves to
Others, and comes back when you start a chat or send a message there.

## Install

Requires Paseo 0.15 or later.

```sh
paseo plugin add git:R3ISilva/paseo-spaces
```

Plugins are off until you turn them on (`paseo daemon config set pluginsEnabled true`). The
menu's button sits beside the Workspaces settings. Keep Spaces shown in Settings, Sidebar, Header:
the row there is hidden while the button is in place, but the menu comes from it.

Install it on one host per desktop. Each host keeps its own Spaces, and with two copies the
sidebar would follow whichever loaded first.

## How it works

- The layout (Spaces and which project is in which) is stored in the host's plugin settings,
  with revision checks so two clients can't overwrite each other.
- The current Space is per client, remembered in local storage.
- The switcher, popover and manage screen use Paseo's plugin API. Grouping projects,
  numbering workspaces and the project menu section have no API, so they work on the sidebar's own elements,
  found by the test IDs Paseo gives them. A Paseo update that changes the sidebar can break
  those parts; the switcher and manage screen keep working.

[docs/BEHAVIOUR.md](docs/BEHAVIOUR.md) describes every behaviour in detail.

## Development

```sh
npm install
npm run check                    # typecheck, lint and tests
paseo plugin add "$PWD"          # run it from this checkout
paseo plugin reload spaces       # after a change
```

Tests run in Node against a sidebar shaped like Paseo's, using
[linkedom](https://github.com/WebReflection/linkedom).

## Credits

Project Groups started as a fork of [Spaces](https://github.com/multiplehats/paseo-spaces) by
Chris Jayden, which provides the spaces, switcher and manage screen. The plugin keeps the ID
`spaces`, so an existing layout carries over; don't install both on one host.

The idea of grouping Paseo's projects into Spaces comes from
[Workspace Spaces](https://paseo.sh/plugins/hieppp/workspace-spaces) by
[HiepPP](https://github.com/HiepPP); Spaces was a separate implementation of it, written from scratch.

## License

[MIT](LICENSE)
