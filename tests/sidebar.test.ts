import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { mountSidebar } from "../client/sidebar";
import { createStore } from "../client/store";
import { fakeHost, fakeSettings, memoryOf, project, readyStore, settle, sleep } from "./helpers";

// Shaped like Paseo's sidebar: the same test IDs, project blocks as role="group".
const page = ({ pinned = "", more = "" } = {}) => `<html><head></head><body><aside>
<div id="nav"><div data-testid="sidebar-sessions">History</div></div>
<div data-testid="sidebar-pinned-section" id="pinned"><div>Pinned</div>${pinned}${more}</div>
<div id="section-header"><div><span>Workspaces</span></div><button data-testid="sidebar-display-preferences-menu"><svg></svg></button></div>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group" id="web"><div data-testid="sidebar-project-row-remote:github.com/acme/web">Acme web</div><div>fix-login</div></div>
<div role="group" id="api"><div data-testid="sidebar-project-row-host:srv_mini:/dev/api">API</div></div>
</div></aside><main>Chat</main>
<div role="menu" id="menu"><div data-testid="sidebar-project-menu-open-settings-remote:github.com/acme/web">Open settings</div></div>
</body></html>`;

const layout = {
  spaces: [
    { id: "s1", name: "Main" },
    { id: "s2", name: "Clients" },
  ],
  assignments: { "remote:github.com/acme/web": "s2" },
};
const mini = fakeHost(
  [project("p1", "remote:github.com/acme/web"), project("p2", "host:srv_mini:/dev/api")],
  [
    { id: "w_team", projectId: "p1" },
    { id: "w_api", projectId: "p2" },
  ],
);

async function setup(html = page(), values: unknown = layout) {
  const { document, window } = parseHTML(html);
  const settings = fakeSettings(values);
  const store = createStore({ rpc: settings.rpc, lookup: () => mini });
  await store.reload();
  let changed = () => {};
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: (onChange) => {
      changed = onChange;
      return { disconnect() {} };
    },
  });
  await settle();
  const $ = (selector: string) => document.querySelector(selector)!;
  const isHidden = (selector: string) => $(selector).hasAttribute("data-spaces-hidden");
  return { document, window, store, settings, unmount, $, isHidden, rerender: () => changed() };
}

const headings = (document: Document) =>
  [...document.querySelectorAll('[data-spaces-owned="space"]')].map(
    (button) => `${button.textContent} ${button.getAttribute("aria-expanded")}`,
  );
const orderOf = (element: Element) => Number(element.getAttribute("data-spaces-order"));

test("Sidebar: each Space is a heading with its projects under it", async () => {
  const { $, document, isHidden, unmount } = await setup();
  assert.deepEqual(headings(document as unknown as Document), ["Main⌄ true", "Clients⌄ true"]);
  const [main, clients] = document.querySelectorAll('[data-spaces-owned="space"]');
  const places = [main, $("#api"), clients, $("#web")].map(orderOf);
  assert.deepEqual(
    [...places].sort((a, b) => a - b),
    places,
  );
  assert.equal(isHidden("#web"), false);
  assert.equal(isHidden("#api"), false);
  unmount();
});

test("Sidebar: a heading folds its projects away and opens them again", async () => {
  const { document, window, store, isHidden, unmount } = await setup();
  const press = async (index: number) => {
    document
      .querySelectorAll('[data-spaces-owned="space"]')
      [index].dispatchEvent(new window.Event("click", { bubbles: true }));
    await settle();
  };
  await press(0);
  assert.equal(isHidden("#api"), true);
  assert.equal(isHidden("#web"), false);
  assert.deepEqual(headings(document as unknown as Document), ["Main› false", "Clients⌄ true"]);
  await press(1);
  assert.equal(isHidden("#web"), true);
  await press(1);
  assert.equal(isHidden("#web"), false);
  assert.equal(isHidden("#api"), true, "each folds on its own");
  assert.equal(store.getSnapshot().current, "s2", "the one opened is current");
  unmount();
});

test("Sidebar: what is marked hidden or covered is styled so", async () => {
  const { $, unmount } = await setup();
  const css = $('style[data-spaces-owned="style"]').textContent!;
  assert.match(css, /\[data-spaces-hidden\]\{display:none!important\}/);
  assert.match(css, /\[data-spaces-covered\]\{visibility:hidden!important\}/);
  unmount();
});

test("Sidebar: a project dragged under another heading moves to that Space", async () => {
  const { $, document, window, store, unmount } = await setup();
  const [main, clients] = document.querySelectorAll('[data-spaces-owned="space"]');
  for (const [button, top] of [
    [main, 100],
    [clients, 200],
  ] as const)
    Object.assign(button, {
      getBoundingClientRect: () => ({ top, left: 0, right: 300 }),
    });
  const fire = (type: string, target: unknown, clientY: number, clientX = 50) => {
    const event = new window.Event(type, { bubbles: true });
    Object.assign(event, { clientX, clientY, button: 0 });
    (target as EventTarget).dispatchEvent(event);
  };
  const api = $('#api [data-testid^="sidebar-project-row-"]');
  const space = () => store.getSnapshot().layout.assignments["host:srv_mini:/dev/api"];
  const drag = async (to: number, x?: number) => {
    fire("pointerdown", api, 130);
    fire("pointermove", document.body, to, x);
    fire("pointerup", document.body, to, x);
    await settle();
  };

  await drag(150);
  assert.equal(space(), undefined, "let go in its own Space: nothing changes");
  await drag(260, 900);
  assert.equal(space(), undefined, "let go outside the sidebar: nothing changes");

  fire("pointerdown", api, 130);
  fire("pointermove", document.body, 260);
  assert.equal(clients.hasAttribute("data-spaces-drop"), true);
  fire("pointerup", document.body, 260);
  await settle();
  assert.equal(space(), "s2");
  assert.equal(clients.hasAttribute("data-spaces-drop"), false);
  unmount();
});

test("Sidebar: folded Spaces are remembered", async () => {
  const folds = memoryOf();
  const { store } = await readyStore(layout, { folds });
  store.toggle("s2");
  assert.equal(folds.value, '["s2"]');
  const again = await readyStore(layout, { folds });
  assert.deepEqual(again.store.getSnapshot().collapsed, ["s2"]);
  again.store.select("s2");
  assert.equal(folds.value, "[]", "switching to a Space opens it");
});

test("Sidebar: with Paseo's section folded, a heading opens it and the Space", async () => {
  const html = page()
    .replace(/<div role="group".*<\/div>\n/g, "")
    .replace(
      'data-testid="sidebar-project-workspace-list-scroll">',
      `data-testid="sidebar-project-workspace-list-scroll">
<button data-testid="sidebar-workspaces-section-header" aria-expanded="false"></button>`,
    );
  const { $, document, window, store, unmount } = await setup(html);
  assert.deepEqual(headings(document as unknown as Document), ["Main› false", "Clients› false"]);
  let unfolded = 0;
  $('[data-testid="sidebar-workspaces-section-header"]').addEventListener(
    "click",
    () => unfolded++,
  );
  document
    .querySelectorAll('[data-spaces-owned="space"]')[1]
    .dispatchEvent(new window.Event("click", { bubbles: true }));
  await settle();
  assert.equal(unfolded, 1);
  assert.equal(store.getSnapshot().current, "s2");
  unmount();
});

test("Sidebar: the project menu moves a project and then closes", async () => {
  const { $, store, unmount } = await setup();
  const section = $('#menu [data-spaces-owned="move"]');
  assert.match(section.textContent!, /Move to space/);
  const items = [...section.querySelectorAll('[role="menuitemradio"]')];
  assert.deepEqual(
    items.map((item) => [item.textContent, item.getAttribute("aria-checked")]),
    [
      ["Main", "false"],
      ["✓Clients", "true"],
    ],
  );
  let escaped = 0;
  $("#menu").addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape") escaped++;
  });
  (items[0] as HTMLElement).click();
  await settle();
  assert.equal(store.getSnapshot().layout.assignments["remote:github.com/acme/web"], "s1");
  assert.equal(escaped, 1, "the host menu is asked to close");
  unmount();
});

test("Sidebar: a failed move keeps the menu open and says why", async () => {
  const { $, settings, unmount } = await setup();
  let escaped = 0;
  $("#menu").addEventListener("keydown", () => escaped++);
  settings.host.offline = true;
  ($('#menu [data-spaces-owned="move"] [role="menuitemradio"]') as HTMLElement).click();
  await settle();
  await settle();
  assert.equal(escaped, 0);
  assert.match($('#menu [role="alert"]').textContent!, /Transport not connected/);
  unmount();
});

test("Sidebar: nothing is hidden while the layout cannot be loaded", async () => {
  const { document } = parseHTML(page());
  const settings = fakeSettings(layout);
  settings.host.offline = true;
  const store = createStore({ rpc: settings.rpc });
  await store.reload();
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
  });
  await settle();
  assert.equal(document.querySelector("[data-spaces-hidden]"), null);
  assert.equal(document.querySelector('[data-spaces-owned="space"]'), null);
  unmount();
});

test("Sidebar: stopping removes everything the plugin added", async () => {
  const { document, store, unmount } = await setup();
  store.toggle("s2");
  await settle();
  unmount();
  assert.equal(document.querySelector("[data-spaces-hidden]"), null);
  assert.equal(document.querySelector("[data-spaces-owned]"), null);
  assert.equal(document.querySelector("[data-spaces-order]"), null);
  assert.equal(document.querySelector("#menu")!.textContent, "Open settings");
});

test("Sidebar: a project created in the sidebar shows up in the current Space", async () => {
  const { document } = parseHTML(page());
  const settings = fakeSettings(layout);
  const projects = [
    project("p1", "remote:github.com/acme/web"),
    project("p2", "host:srv_mini:/dev/api"),
  ];
  const store = createStore({
    rpc: settings.rpc,
    lookup: () => fakeHost(projects, []),
    placeNew: () => true,
  });
  await store.reload();
  await store.setHosts(["srv_mini"]);
  store.select("s2");
  let changed = () => {};
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: (onChange) => {
      changed = onChange;
      return { disconnect() {} };
    },
  });
  await settle();
  assert.equal(settings.host.writes, 0, "the projects already there are left alone");

  projects.push(project("p3", "host:srv_mini:/dev/new"));
  const group = document.createElement("div");
  group.setAttribute("role", "group");
  group.id = "new";
  group.innerHTML = '<div data-testid="sidebar-project-row-host:srv_mini:/dev/new">New</div>';
  document.querySelector('[data-testid="sidebar-project-workspace-list-scroll"]')!.append(group);
  changed();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(store.getSnapshot().layout.assignments["host:srv_mini:/dev/new"], "s2");
  assert.equal(document.querySelector("#new")!.hasAttribute("data-spaces-hidden"), false);
  assert.equal(
    document.querySelector("#new")!.getAttribute("data-spaces-order"),
    document.querySelector("#web")!.getAttribute("data-spaces-order"),
  );
  unmount();
});

// A workspace row as Paseo renders it: details at the end of the title row and, while the jump
// modifier is held, a number badge laid over them on the first nine rows of the whole sidebar.
const workspaceRow = (key: string, number?: number) =>
  `<div data-testid="sidebar-workspace-row-${key}" id="${key}"><div class="content">` +
  `<div class="main"><i></i><div class="column"><div class="title"><div>${key}</div>` +
  `<div class="trailing"><div>3</div></div></div><div class="meta"></div></div></div>` +
  (number ? `<div class="theirs"><div class="badge"><div>${number}</div></div></div>` : "") +
  `</div></div>`;
// Main holds ten workspaces, so Paseo numbers nine of them and none of Clients'.
// Folding Main away leaves Clients' rows the only ones on show.
const numbered = (held: boolean) => `<html><head></head><body><aside>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group" id="api"><div data-testid="sidebar-project-row-host:srv_mini:/dev/api">API</div>
${Array.from({ length: 10 }, (_, i) => workspaceRow(`a${i + 1}`, held && i < 9 ? i + 1 : undefined)).join("")}</div>
<div role="group" id="web"><div data-testid="sidebar-project-row-remote:github.com/acme/web">Acme web</div>
${workspaceRow("w1")}${workspaceRow("w2")}</div>
</div></aside><main></main></body></html>`;

async function jumping(held = false, values: unknown = layout) {
  const { document, window } = parseHTML(numbered(held));
  // A browser's document says whether the page is visible.
  Object.defineProperty(Object.getPrototypeOf(document), "visibilityState", {
    configurable: true,
    get: () => "visible",
  });
  const store = createStore({ rpc: fakeSettings(values).rpc });
  await store.reload();
  const pressed: string[] = [];
  for (const row of document.querySelectorAll('[data-testid^="sidebar-workspace-row-"]'))
    row.addEventListener("click", () => pressed.push(row.id));
  // Paseo's own listener: there first, standing aside only while the page is not visible.
  let dispatching: Event | undefined;
  const paseo: string[] = [];
  document.addEventListener(
    "keydown",
    (event) => {
      dispatching = event;
      if ((document as unknown as Document).visibilityState === "visible")
        paseo.push((event as KeyboardEvent).code);
    },
    true,
  );
  let changed = () => {};
  const unmount = mountSidebar(document as unknown as Document, store, {
    jump: "meta",
    keyTarget: document as unknown as Document,
    currentEvent: () => dispatching,
    observe: (onChange) => {
      changed = onChange;
      return { disconnect() {} };
    },
  });
  await settle();
  const press = (code: string, mods: Partial<KeyboardEvent> = { metaKey: true }) => {
    const event = new window.Event("keydown", { bubbles: true, cancelable: true });
    Object.assign(event, { code, metaKey: false, altKey: false, ctrlKey: false, shiftKey: false });
    Object.assign(event, mods);
    document.querySelector("main")!.dispatchEvent(event);
    dispatching = undefined;
    return event.defaultPrevented;
  };
  const badges = () =>
    [...document.querySelectorAll('[data-spaces-owned="number"]')].map(
      (badge) => `${badge.closest("[data-testid]")!.id}=${badge.textContent}`,
    );
  return { document, store, pressed, paseo, press, badges, unmount, rerender: () => changed() };
}

test("Sidebar: the jump digits count the workspaces of the current Space", async () => {
  const { store, pressed, paseo, press, unmount } = await jumping();
  store.toggle("s1");
  await settle();
  assert.equal(press("Digit1"), true);
  assert.equal(press("Digit2"), true);
  assert.deepEqual(pressed, ["w1", "w2"]);
  assert.equal(press("Digit3"), false, "no third workspace here: nothing opens");
  assert.deepEqual(pressed, ["w1", "w2"]);
  assert.deepEqual(paseo, [], "Paseo does not also jump, to the workspaces it numbers 1 to 3");

  press("Digit1", { metaKey: true, shiftKey: true });
  press("Digit1", { altKey: true });
  press("KeyK");
  assert.deepEqual(paseo, ["Digit1", "Digit1", "KeyK"], "other keys stay Paseo's");
  assert.deepEqual(pressed, ["w1", "w2"]);

  unmount();
  press("Digit1");
  assert.deepEqual(paseo.at(-1), "Digit1", "stopped, the digits are Paseo's again");
  assert.deepEqual(pressed, ["w1", "w2"]);
});

test("Sidebar: with nothing hidden the jump digits stay Paseo's", async () => {
  // Every project in one Space: Paseo's numbers are already right.
  const { document, pressed, paseo, press, badges, unmount } = await jumping(true, {});
  assert.equal(press("Digit1"), false);
  assert.deepEqual(pressed, []);
  assert.deepEqual(paseo, ["Digit1"]);
  assert.deepEqual(badges(), []);
  assert.equal(document.querySelector("[data-spaces-covered]"), null);
  unmount();
});

test("Sidebar: the jump digits follow the grouped order", async () => {
  // Paseo lists API first; with API in the second Space, Web shows above it.
  const moved = { ...layout, assignments: { "host:srv_mini:/dev/api": "s2" } };
  const { pressed, press, unmount } = await jumping(false, moved);
  press("Digit1");
  press("Digit3");
  assert.deepEqual(pressed, ["w1", "a1"]);
  unmount();
});

test("Sidebar: number badges count the current Space's rows while Paseo shows its own", async () => {
  const { document, store, badges, rerender, unmount } = await jumping(true);
  // Everything open and in Paseo's order: its own numbers are right.
  assert.deepEqual(badges(), []);
  assert.equal(document.querySelector("[data-spaces-covered]"), null);

  store.toggle("s1");
  await settle();
  assert.deepEqual(badges(), ["w1=1", "w2=2"], "rows Paseo left unnumbered get numbers");
  assert.equal(
    document.querySelector("#w1 .trailing")!.hasAttribute("data-spaces-covered"),
    true,
    "the details under the badge make way, as under Paseo's",
  );
  assert.equal(
    document.querySelector("#w1 .title > div")!.hasAttribute("data-spaces-covered"),
    false,
  );
  rerender();
  await settle();
  assert.deepEqual(badges(), ["w1=1", "w2=2"], "and are not added twice");

  // The modifier is let go: Paseo takes its badges down, and ours go with them.
  for (const badge of document.querySelectorAll(".theirs")) badge.remove();
  rerender();
  await settle();
  assert.deepEqual(badges(), []);
  assert.equal(document.querySelector("[data-spaces-covered]"), null);

  unmount();
});

test("Sidebar: stopping takes the number badges down and uncovers Paseo's", async () => {
  const moved = { ...layout, assignments: { "host:srv_mini:/dev/api": "s2" } };
  const { document, badges, unmount } = await jumping(true, moved);
  assert.equal(badges().length, 9);
  unmount();
  assert.deepEqual(badges(), []);
  assert.equal(document.querySelector("[data-spaces-covered]"), null);
  assert.equal(document.querySelectorAll(".theirs").length, 9);
});

for (const id of ["project-icon-only", "project-status-indicator-running"])
  test(`Sidebar: a project's block is tinted from ${id}`, async () => {
    const icon = `<div data-testid="${id}"><div style="background-color: rgb(200, 80, 40)">A</div></div>`;
    const html = page()
      .replace("Acme web</div>", `${icon}Acme web</div>`)
      .replace("fix-login", '<div data-testid="sidebar-workspace-row-srv:w_team">fix-login</div>');
    const { $, window, rerender, unmount } = await setup(html);
    Object.assign(window, {
      getComputedStyle: (element: HTMLElement) => ({
        backgroundColor: element.getAttribute("style")?.match(/rgb\([^)]*\)/)?.[0] ?? "transparent",
      }),
    });
    rerender();
    await settle();
    assert.equal($("#web").hasAttribute("data-spaces-tint"), true);
    assert.match($("#web").getAttribute("style")!, /--spaces-tint:\s*rgb\(200, 80, 40\)/);
    assert.equal($("#api").hasAttribute("data-spaces-tint"), false, "no icon, no tint");
    unmount();
    assert.equal($("#web").hasAttribute("data-spaces-tint"), false);
  });

test("Sidebar: a closed project is a plain row, and is tinted once opened", async () => {
  const icon = `<div data-testid="project-icon-only"><div style="background-color: rgb(200, 80, 40)">A</div></div>`;
  const { $, window, document, rerender, unmount } = await setup(
    page().replace("Acme web</div>", `${icon}Acme web</div>`),
  );
  Object.assign(window, {
    getComputedStyle: () => ({ backgroundColor: "rgb(200, 80, 40)" }),
  });
  rerender();
  await settle();
  assert.equal($("#web").hasAttribute("data-spaces-closed"), true);
  assert.equal($("#web").hasAttribute("data-spaces-tint"), false);
  const row = document.createElement("div");
  row.setAttribute("data-testid", "sidebar-workspace-row-srv:w_team");
  $("#web").appendChild(row);
  rerender();
  await settle();
  assert.equal($("#web").hasAttribute("data-spaces-closed"), false);
  assert.equal($("#web").hasAttribute("data-spaces-tint"), true);
  unmount();
  assert.equal(document.querySelector("[data-spaces-closed]"), null);
});

test("Sidebar: project names stay bright when every project starts closed", async () => {
  const { $, window, rerender, unmount } = await setup();
  const list = '[data-testid="sidebar-project-workspace-list-scroll"]';
  Object.assign(window, {
    getComputedStyle: () => ({ color: "" }),
    localStorage: { getItem: () => "rgb(250, 250, 250)", setItem: () => {} },
  });
  rerender();
  await settle();
  assert.match($(list).getAttribute("style")!, /--spaces-title:\s*rgb\(250, 250, 250\)/);
  assert.equal($(list).hasAttribute("data-spaces-titled"), true);
  unmount();
});

test("Sidebar: the No project group goes under the first Space, and folds with it", async () => {
  const loose = `<div role="group" data-testid="sidebar-no-project-group" id="loose"><div data-testid="sidebar-workspace-row-srv:w_loose">Test</div></div>`;
  const html = page()
    .replace(
      '<div data-testid="sidebar-project-workspace-list-scroll">',
      `$&<div id="both">${loose}<div id="column">`,
    )
    .replace("</div></aside><main>", "</div></div></div></aside><main>");
  const { $, document, isHidden, store, unmount } = await setup(html);
  assert.equal($("#column").hasAttribute("data-spaces-flat"), true);
  assert.equal(orderOf($("#loose")), orderOf($("#api")));
  store.toggle("s1");
  await settle();
  assert.equal(isHidden("#loose"), true);
  unmount();
  assert.equal(document.querySelector("[data-spaces-flat]"), null);
  assert.equal(isHidden("#loose"), false);
});

test("Sidebar: a button beside the sidebar settings opens the Spaces menu", async () => {
  const { document, window } = parseHTML(page());
  const store = createStore({ rpc: fakeSettings(layout).rpc, lookup: () => mini });
  await store.reload();
  const shown: boolean[] = [];
  const opened: Element[] = [];
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
    menu: { shown: (value) => shown.push(value), toggle: (button) => opened.push(button) },
  });
  await settle();
  const button = document.querySelector('[data-spaces-owned="menu"]')!;
  assert.equal(
    button.nextElementSibling?.getAttribute("data-testid"),
    "sidebar-display-preferences-menu",
  );
  assert.equal(shown.at(-1), true, "the row can go");
  button.dispatchEvent(new window.Event("click"));
  assert.deepEqual(opened, [button]);
  unmount();
  assert.equal(document.querySelector('[data-spaces-owned="menu"]'), null);
  assert.equal(shown.at(-1), false, "the row comes back");
});

test("Sidebar: a project with no workspaces is marked as having nothing to fold", async () => {
  const { document } = parseHTML(`<html><head></head><body>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group" id="folded"><div data-testid="sidebar-project-row-empty">Empty</div></div>
<div role="group" id="busy"><div data-testid="sidebar-project-row-busy">Busy</div></div>
<div role="group" id="open"><div data-testid="sidebar-project-row-new">New</div>
<div data-testid="sidebar-project-new-workspace-row-new">New workspace</div></div>
</div></body></html>`);
  const host = fakeHost(
    [project("p1", "empty"), project("p2", "busy")],
    [{ id: "w1", projectId: "p2" }],
  );
  const store = createStore({ rpc: fakeSettings({}).rpc, lookup: () => host });
  await store.reload();
  await store.setHosts(["srv"]);
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
  });
  await settle();
  const marked = () =>
    ["#folded", "#busy", "#open"].map((id) =>
      document.querySelector(id)!.hasAttribute("data-spaces-empty"),
    );
  assert.deepEqual(marked(), [true, false, true]);
  unmount();
  assert.deepEqual(marked(), [false, false, false]);
});

test("Sidebar: an empty project's row is pointed at until Paseo creates its + button", async () => {
  const { document } = parseHTML(`<html><head></head><body>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group"><div data-testid="sidebar-project-row-empty">Empty</div></div>
</div></body></html>`);
  const row = document.querySelector('[data-testid="sidebar-project-row-empty"]')!;
  const seen: string[] = [];
  for (const type of ["pointerover", "pointerout"])
    row.addEventListener(type, () => seen.push(type));
  const host = fakeHost([project("p1", "empty")], []);
  const store = createStore({ rpc: fakeSettings({}).rpc, lookup: () => host });
  await store.reload();
  await store.setHosts(["srv"]);
  let changed = () => {};
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: (onChange) => {
      changed = onChange;
      return { disconnect() {} };
    },
  });
  await settle();
  assert.equal(seen.at(-1), "pointerover");

  // Paseo creates the button: the pointer leaves again, and that is the end of it.
  const button = document.createElement("div");
  button.setAttribute("data-testid", "sidebar-project-new-worktree-empty");
  row.appendChild(button);
  changed();
  await sleep(200);
  assert.equal(seen.at(-1), "pointerout");
  const count = seen.length;
  changed();
  await sleep(200);
  assert.equal(seen.length, count);
  unmount();
});
