import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { ago } from "../client/ago";
import { blockTint } from "../client/color";
import { splitProjects } from "../client/groups";
import { createPublisher, emptyMirror, mergeMirror, type Seen } from "../client/mirror";
import { mountSidebar } from "../client/sidebar";
import type { StoreOptions } from "../client/store";
import type { Mirror } from "../shared/mirror";
import { readyStore, settle, sleep } from "./helpers";

const mirror = (patch: Partial<Seen>): Seen => ({ ...emptyMirror(), letters: {}, ...patch });

function host(values: unknown = {}) {
  const state = { values, revision: 1, writes: 0, conflicts: 0 };
  const rpc = (async (contract: { name: string }, input: { values: unknown }) => {
    if (contract.name.endsWith(".read"))
      return { status: "ready", revision: String(state.revision), values: state.values };
    if (state.conflicts-- > 0) return { status: "conflict", error: "Revision changed" };
    state.values = input.values;
    state.writes++;
    return { status: "saved", revision: String(++state.revision), values: state.values };
  }) as unknown as StoreOptions["rpc"];
  return { state, rpc };
}

test("Mirror: a folded project keeps the workspaces and colour it last showed", () => {
  const saved = mirror({
    projects: ["api", "gone"],
    tints: { api: "rgb(1, 2, 3)", gone: "rgb(4, 5, 6)" },
    workspaces: { api: ["h:w1"], gone: ["h:w2"] },
    agents: { "h:w1": ["a1"], "h:w2": ["a2"] },
  });
  const merged = mergeMirror(saved, mirror({ projects: ["web", "api"], folded: ["web", "api"] }));
  assert.deepEqual(merged, {
    projects: ["web", "api"],
    folded: ["web", "api"],
    tints: { api: "rgb(1, 2, 3)" },
    workspaces: { api: ["h:w1"] },
    agents: { "h:w1": ["a1"] },
  });
});

test("Mirror: a letter's colour is saved until an image's is known, and never replaces it", () => {
  const letter = mirror({ projects: ["a"], letters: { a: "rgb(1, 1, 1)" } });
  const image = mirror({ projects: ["a"], tints: { a: "rgb(2, 2, 2)" } });
  const first = mergeMirror(emptyMirror(), letter);
  assert.deepEqual(first.tints, { a: "rgb(1, 1, 1)" });
  const second = mergeMirror(first, image);
  assert.deepEqual(second.tints, { a: "rgb(2, 2, 2)" });
  assert.deepEqual(mergeMirror(second, letter).tints, { a: "rgb(2, 2, 2)" });
});

test("Mirror: a workspace whose agent lines are gone lists none", () => {
  const saved = mirror({ agents: { "h:w1": ["a1"] } });
  const seen = mirror({
    projects: ["api"],
    workspaces: { api: ["h:w1"] },
    agents: { "h:w1": [] },
  });
  assert.deepEqual(mergeMirror(saved, seen).agents, {});
});

test("Mirror: it is saved once settled, only when something changed, and again after a conflict", async () => {
  const { state, rpc } = host();
  const publisher = createPublisher(rpc, 5, 5);
  publisher.show(mirror({ projects: ["a"] }));
  publisher.show(mirror({ projects: ["b", "a"] }));
  await sleep(30);
  assert.equal(state.writes, 1);
  publisher.show(mirror({ projects: ["b", "a"] }));
  publisher.show(mirror({}));
  await sleep(30);
  assert.equal(state.writes, 1);
  state.conflicts = 1;
  publisher.show(mirror({ projects: ["a", "b"] }));
  await sleep(50);
  assert.deepEqual((state.values as Mirror).projects, ["a", "b"]);
  publisher.stop();
});

test("Mirror: the desktop sidebar says its order, folds, colours, workspaces and agents", async () => {
  const { document } = parseHTML(`<html><body>
<div data-testid="sidebar-project-workspace-list-scroll"><div>
<div role="group"><div data-testid="sidebar-project-row-web"><i data-testid="project-icon-only"></i>Web</div>
<div data-testid="sidebar-workspace-row-h:w1"><b data-testid="agent-tree-row-a1"></b><b data-testid="agent-tree-row-a2"></b></div>
<div data-testid="sidebar-workspace-row-h:w2"></div></div>
<div role="group"><div data-testid="sidebar-project-row-api">API</div></div>
</div></div></body></html>`);
  const { store } = await readyStore({});
  let seen: Seen | undefined;
  const unmount = mountSidebar(document as unknown as Document, store, {
    observe: () => ({ disconnect() {} }),
    onShow: (value) => void (seen = value),
  });
  await settle();
  assert.deepEqual(seen, {
    projects: ["web", "api"],
    folded: ["api"],
    tints: {},
    letters: {},
    workspaces: { web: ["h:w1", "h:w2"] },
    agents: { "h:w1": ["a1", "a2"], "h:w2": [] },
  });
  unmount();
});

test("Phone sidebar: projects and workspaces follow the desktop's order; new ones do not get lost", () => {
  const ref = (id: string) => ({ hostId: "h", id });
  const { others } = splitProjects({
    projects: ["a", "b", "c", "d"].map(ref),
    workspacesOf: (one) => (one?.id === "b" ? ["new", "w1", "w2"].map(ref) : []),
    projectKeys: { "h:a": "a", "h:b": "b", "h:c": "c", "h:d": "d" },
    recent: { projects: {}, workspaces: {} },
    suspended: {},
    order: { projects: ["d", "b"], workspaces: { b: ["h:w2", "h:w1"] } },
  });
  assert.deepEqual(
    others.map((one) => one.key),
    ["d", "b", "a", "c"],
  );
  assert.deepEqual(
    others[1].workspaces.map((one) => one.id),
    ["new", "w2", "w1"],
  );
});

test("Phone sidebar: block tint and times read as on the desktop", () => {
  assert.equal(blockTint("rgb(100, 200, 50)"), "rgba(80, 160, 40, 0.08)");
  assert.equal(blockTint("nonsense"), undefined);
  const now = Date.parse("2026-12-30T12:00:00Z");
  const at = (minutes: number) => ago(now - minutes * 60_000, now);
  assert.deepEqual([at(0), at(17), at(125), at(1500)], ["now", "17m", "2h", "1d"]);
});
