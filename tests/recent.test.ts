import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { type HostAgentEntry, listHostRecent } from "../client/hosts";
import { mountSidebar } from "../client/sidebar";
import { createStore } from "../client/store";
import { fakeHost, fakeSettings, memoryOf, project, settle } from "./helpers";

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

test("Recent: the sidebar groups into Recent and Others, and back into Spaces", async () => {
  const { document } = parseHTML(`<html><head></head><body>
<div data-testid="sidebar-project-workspace-list-scroll">
<div role="group" id="web"><div data-testid="sidebar-project-row-web">Web</div></div>
<div role="group" id="api"><div data-testid="sidebar-project-row-api">API</div></div>
</div></body></html>`);
  const view = memoryOf();
  const store = createStore({
    rpc: fakeSettings({}).rpc,
    lookup: () => fakeHost(projects, [], 200, [agent("w2", "p2", 1)]),
    view,
    now: () => NOW,
  });
  await store.reload();
  await store.setHosts(["srv"]);
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
  });
  const headings = () =>
    [...document.querySelectorAll('[data-spaces-owned="space"]')].map((h) => h.textContent);
  const orderOf = (id: string) =>
    Number(document.querySelector(`#${id}`)!.getAttribute("data-spaces-order"));

  await store.setRecentView(true);
  await settle();
  assert.equal(view.value, "on");
  assert.deepEqual(headings(), ["Recent⌄", "Others⌄"]);
  assert.ok(orderOf("api") < orderOf("web"));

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
  const button = () => document.querySelector('[data-spaces-owned="suspend"]') as HTMLElement | null;
  const orderOf = () =>
    Number(document.querySelector("#web")!.getAttribute("data-spaces-order"));
  const RECENT_PLACE = 3;
  const OTHERS_PLACE = 5;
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
