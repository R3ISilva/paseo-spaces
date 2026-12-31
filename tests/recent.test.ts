import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { type HostAgentEntry, listHostRecent } from "../client/hosts";
import { mountSidebar } from "../client/sidebar";
import { createStore } from "../client/store";
import { fakeHost, fakeSettings, memoryOf, project, readyStore, settle } from "./helpers";

const NOW = Date.parse("2026-03-10T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const agent = (
  workspaceId: string,
  projectId: string,
  used: number,
  updated = used,
  status = "idle",
): HostAgentEntry => ({
  agent: {
    workspaceId,
    status,
    createdAt: daysAgo(30),
    lastUserMessageAt: daysAgo(used),
    updatedAt: daysAgo(updated),
  },
  project: { projectKey: projectId },
});
const projects = [project("p1", "web"), project("p2", "api")];

test("Recent: agents count by when they were written to, not by when they last changed", async () => {
  const host = fakeHost(projects, [], 200, [
    agent("w1", "p1", 3),
    agent("w2", "p2", 9, 1),
    agent("w3", "p2", 5),
  ]);
  const found = await listHostRecent(host, "srv", NOW - 4 * 86_400_000);
  assert.deepEqual([...found.projects.keys()], ["web"]);
  assert.deepEqual([...found.workspaces.keys()], ["srv:w1"]);
});

test("Recent: a running agent counts however long ago it was written to", async () => {
  const host = fakeHost(projects, [], 200, [agent("w2", "p2", 9, 0, "running")]);
  const found = await listHostRecent(host, "srv", NOW - 4 * 86_400_000);
  assert.deepEqual([...found.projects.keys()], ["api"]);
});

test("Recent: recent projects stay at the root above Others, and switch back to Spaces", async () => {
  const { document } = parseHTML(`<html><head></head><body>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group" id="web"><div data-testid="sidebar-project-row-web">Web</div></div>
<div role="group" id="api"><div data-testid="sidebar-project-row-api">API</div></div>
</div></body></html>`);
  const view = memoryOf();
  const folds = memoryOf('["recent"]');
  const store = createStore({
    rpc: fakeSettings({}).rpc,
    lookup: () => fakeHost(projects, [], 200, [agent("w2", "p2", 1)]),
    view,
    folds,
    now: () => NOW,
  });
  await store.reload();
  await store.setHosts(["srv"]);
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
  });
  const headings = () =>
    [...document.querySelectorAll('[data-spaces-owned="space"]')].map((h) => h.textContent);
  const orderOf = (selector: string) =>
    Number(document.querySelector(selector)!.getAttribute("data-spaces-order"));

  await store.setRecentView(true);
  await settle();
  assert.equal(view.value, "on");
  assert.deepEqual(headings(), ["Others⌄"]);
  assert.ok(orderOf("#api") < orderOf('[data-spaces-owned="space"]'));
  assert.ok(orderOf('[data-spaces-owned="space"]') < orderOf("#web"));
  assert.equal(
    document.querySelector("#api")!.hasAttribute("data-spaces-hidden"),
    false,
    "a stale recent fold does not hide root projects",
  );

  store.toggleGroup("others");
  await settle();
  assert.equal(document.querySelector("#web")!.hasAttribute("data-spaces-hidden"), true);
  assert.equal(document.querySelector("#api")!.hasAttribute("data-spaces-hidden"), false);

  await store.setRecentView(false);
  await settle();
  assert.deepEqual(headings(), ["Main⌄"]);
  assert.equal(document.querySelector("#web")!.hasAttribute("data-spaces-hidden"), false);
  unmount();
});

test("Recent: open, Others keeps its projects below its heading however deep Paseo wraps them", async () => {
  const wrapped = (key: string) =>
    `<div id="${key}"><div><div><div role="group"><div data-testid="sidebar-project-row-${key}">${key}</div></div></div></div></div>`;
  for (const keys of [["web", "api"], ["web"]]) {
    const { document } = parseHTML(`<html><head></head><body>
<div data-testid="sidebar-project-workspace-list-scroll">
<div data-testid="sidebar-project-list">${keys.map(wrapped).join("")}</div></div></body></html>`);
    const store = createStore({
      rpc: fakeSettings({}).rpc,
      lookup: () => fakeHost(projects, [], 200, [agent("w2", "p2", 1)]),
      view: memoryOf(),
      now: () => NOW,
    });
    await store.reload();
    await store.setHosts(["srv"]);
    const unmount = mountSidebar(document as unknown as Document, store, {
      observe: () => ({ disconnect() {} }),
    });
    await settle();
    const column = document.querySelector('[data-testid="sidebar-project-list"]')!;
    const shown = () =>
      ([...column.children] as HTMLElement[])
        .filter((one) => !one.hasAttribute("data-spaces-hidden"))
        .sort((a, b) => Number(a.style.order) - Number(b.style.order))
        .map((one) => one.id || "Others");
    const open = [...keys.filter((key) => key === "api"), "Others", "web"];
    assert.deepEqual(shown(), open);
    store.toggleGroup("others");
    await settle();
    assert.deepEqual(shown(), open.slice(0, -1));
    store.toggleGroup("others");
    await settle();
    assert.deepEqual(shown(), open);
    unmount();
  }
});

test("Recent: a suspended project stays in Others until it is used again", async () => {
  const { document } = parseHTML(`<html><head></head><body>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group" id="web"><div data-testid="sidebar-project-row-web">Web<div id="actions">
<div><div data-testid="sidebar-project-new-worktree-web"></div></div></div></div></div>
<div role="group"><div data-testid="sidebar-project-row-api">API</div></div>
</div></body></html>`);
  const agents = [agent("w1", "p1", 1)];
  const view = memoryOf();
  const suspends = memoryOf();
  const options = {
    rpc: fakeSettings({}).rpc,
    lookup: () => fakeHost(projects, [], 200, agents),
    view,
    suspends,
    now: () => NOW,
  };
  const store = createStore(options);
  await store.reload();
  await store.setHosts(["srv"]);
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
  });
  const button = () =>
    document.querySelector('[data-spaces-owned="suspend"]') as HTMLElement | null;
  const orderOf = () => Number(document.querySelector("#web")!.getAttribute("data-spaces-order"));
  const RECENT_PLACE = 1;
  const OTHERS_PLACE = 3;
  await settle();
  assert.equal(orderOf(), RECENT_PLACE);
  assert.equal(button()!.parentElement!.id, "actions");

  button()!.click();
  await settle();
  assert.equal(orderOf(), OTHERS_PLACE);
  assert.equal(button(), null);
  assert.deepEqual(createStore(options).getSnapshot().suspended, store.getSnapshot().suspended);

  // Still running, with nothing new sent to it.
  agents[0] = agent("w1", "p1", 1, 0, "running");
  await store.setRecentView(true);
  await settle();
  assert.equal(orderOf(), OTHERS_PLACE);

  agents.unshift(agent("w1", "p1", 0));
  await store.setRecentView(true);
  await settle();
  assert.equal(orderOf(), RECENT_PLACE);
  assert.ok(button());

  unmount();
  assert.equal(button(), null);
});

test("Recent: a project moves up as soon as its host reports a message", async () => {
  const agents = [agent("w2", "p2", 1)];
  let listings = 0;
  let released = 0;
  let report = (_: HostAgentEntry) => {};
  const host = fakeHost(projects, [], 200, agents);
  const list = host.agents.list;
  host.agents.list = async (options) => {
    if (!options.subscribe) listings++;
    const page = await list(options);
    if (!options.subscribe) return page;
    return {
      ...page,
      subscription: {
        subscribe({ update }) {
          report = (entry) =>
            update({ type: "agent_update", payload: { kind: "upsert", ...entry } });
          return () => {};
        },
        release: async () => void released++,
      },
    };
  };
  // Another host that never answers once the sidebar is showing.
  const slow = fakeHost([], []);
  const store = createStore({
    rpc: fakeSettings({}).rpc,
    lookup: (id) => (id === "srv" ? host : slow),
    view: memoryOf(),
    now: () => NOW,
  });
  await store.reload();
  await store.setHosts(["srv", "slow"]);
  await settle();
  const recent = () => Object.keys(store.getSnapshot().recent!.projects);
  assert.deepEqual(recent(), ["api"]);
  slow.agents.list = () => new Promise(() => {});

  const before = listings;
  report(agent("w2", "p2", 1, 0, "running"));
  await settle();
  assert.equal(listings, before, "an agent going on with its work is not listed again");

  agents.unshift(agent("w1", "p1", 0, 0, "running"));
  report(agents[0]);
  await settle();
  assert.deepEqual(recent(), ["api", "web"]);
  assert.equal(listings, before + 1);

  agents.unshift(agent("w3", "p1", 0));
  void store.setRecentView(true);
  await settle();
  assert.ok(store.getSnapshot().recent!.workspaces["srv:w3"], "a slow host holds nothing up");

  await store.setRecentView(false);
  assert.equal(released, 1);
});

test("Recent view: there is no Spaces button, and it returns with the Spaces", async () => {
  const { document } = parseHTML(`<html><head></head><body>
<div><div data-testid="sidebar-display-preferences-menu"></div></div>
<div data-testid="sidebar-project-workspace-list-scroll"></div></body></html>`);
  const { store } = await readyStore({}, { view: memoryOf() });
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
    menu: { shown() {}, toggle() {} },
  });
  const button = () => document.querySelector('[data-spaces-owned="menu"]');
  await settle();
  assert.equal(button(), null);
  await store.setRecentView(false);
  await settle();
  assert.ok(button());
  await store.setRecentView(true);
  await settle();
  assert.equal(button(), null);
  unmount();
});
