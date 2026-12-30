import type { PluginClientContext } from "@getpaseo/plugin/client";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { AppState, Platform } from "react-native";
import { chooseOnce } from "./client/choose";
import { registerCommands } from "./client/commands";
import type { HostApi } from "./client/hosts";
import { bindKeys } from "./client/keys";
import { createManageScreen } from "./client/manage";
import { createPublisher } from "./client/mirror";
import { createPhoneView } from "./client/phone";
import { type JumpModifier, mountSidebar } from "./client/sidebar";
import { createStore, type Memory, type Store } from "./client/store";
import { createSwitcher } from "./client/switcher";

const web = Platform.OS === "web" && typeof document !== "undefined";
// The native apps: there is no page to rearrange, so they get a sidebar list of our own.
const phone = Platform.OS !== "web";
const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
const desktop = web && /Electron\//.test(agent);
const desktopMac = desktop && /Mac/.test(agent);
// Paseo's "jump to workspace" shortcut: ⌘ with a digit on the Mac app, Ctrl on the other desktop
// apps, Alt in a browser.
const jump: JumpModifier = desktopMac ? "meta" : desktop ? "ctrl" : "alt";

// The current Space and the folded ones are per client, so they live in this client's storage
// when there is any.
const remember = (key: string): Memory | undefined =>
  typeof localStorage === "undefined"
    ? undefined
    : {
        read: () => {
          try {
            return localStorage.getItem(key);
          } catch {
            return null;
          }
        },
        write: (value) => {
          try {
            localStorage.setItem(key, value);
          } catch {
            /* Storage full or blocked: it is just not remembered. */
          }
        },
      };

// Adding a project opens a folder picker, so the window may not have focus when the project
// appears. It waits, and is placed as soon as the window has focus again.
function placeOnFocus(store: Store) {
  const place = () => {
    if (document.visibilityState === "visible") void store.placeNow();
  };
  window.addEventListener("focus", place);
  document.addEventListener("visibilitychange", place);
  return () => {
    window.removeEventListener("focus", place);
    document.removeEventListener("visibilitychange", place);
  };
}

// Back in the foreground (the phone app reopened, a laptop woken), the host connection may have
// been down: catch up now rather than at the next refresh.
function resumeOnForeground(store: Store) {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") store.resume();
  });
  return () => subscription.remove();
}

// Paseo before 0.16 has no such views, and before 0.21 they can only be chosen in Settings.
function addPhoneView(client: PluginClientContext, store: Store) {
  if (typeof client.addSidebarView !== "function") return () => {};
  const id = "recent";
  const remove = client.addSidebarView({
    id,
    title: "Recent and Others",
    description: "Projects used in the last two days under Recent, the rest under Others.",
    Component: createPhoneView(store, client.rpc.bind(client)),
  });
  const giveUp = client.sidebarView
    ? chooseOnce(client.rpc.bind(client), () => client.sidebarView.select(id))
    : () => {};
  return () => {
    giveUp();
    void remove();
  };
}

export default function contribute(client: PluginClientContext) {
  const store = createStore({
    rpc: client.rpc.bind(client),
    lookup: (serverId) => getPaseoClient(serverId) as HostApi,
    memory: remember("paseo-spaces:current"),
    folds: remember("paseo-spaces:collapsed"),
    view: remember("paseo-spaces:recent"),
    suspends: remember("paseo-spaces:suspended"),
    // New projects join the current Space of the window in use. Phones do not hide projects,
    // so their current Space says nothing about where someone is working.
    placeNew: web ? () => document.hasFocus() : undefined,
  });
  const switcher = createSwitcher(store, { keyboard: web, shortcut: desktopMac });
  const publisher = createPublisher(client.rpc.bind(client));
  const cleanups = [
    () => publisher.stop(),
    store.start(),
    phone
      ? addPhoneView(client, store)
      : client.addSidebarHeaderItem({ id: "switcher", title: "Spaces", Component: switcher.Item }),
    client.addScreen({
      id: "manage",
      title: "Spaces",
      Component: createManageScreen(store, { phone }),
    }),
    registerCommands(client, store, { switching: !phone, views: web }),
    web
      ? mountSidebar(document, store, { jump, menu: switcher.headerMenu, onShow: publisher.show })
      : () => {},
    desktopMac ? bindKeys(document, store, switcher.control) : () => {},
    web ? placeOnFocus(store) : () => {},
    resumeOnForeground(store),
  ];
  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}
