import assert from "node:assert/strict";
import test from "node:test";
import { splitProjects } from "../client/groups";
import { fakeHost, project, readyStore } from "./helpers";

const ref = (hostId: string, id: string) => ({ hostId, id });
const api = ref("h1", "p-api");
const apiOnLaptop = ref("h2", "p-api2");
const web = ref("h1", "p-web");
const docs = ref("h1", "p-docs");
const projectKeys = {
  "h1:p-api": "api",
  "h2:p-api2": "api",
  "h1:p-web": "web",
  "h1:p-docs": "docs",
};
const workspaces = new Map([
  [api, [ref("h1", "w1")]],
  [apiOnLaptop, [ref("h2", "w2")]],
  [web, [ref("h1", "w3")]],
]);
const loose = [ref("h1", "w9")];

const split = (
  recent: { projects?: Record<string, number>; workspaces?: Record<string, number> },
  suspended: Record<string, number> = {},
  none: typeof loose = [],
) => {
  const { recent: top, others } = splitProjects({
    projects: [api, docs, web, apiOnLaptop],
    workspacesOf: (one) => (one ? (workspaces.get(one) ?? []) : none),
    projectKeys,
    recent: { projects: {}, workspaces: {}, ...recent },
    suspended,
  });
  return { recent: top.map((b) => b.key), others: others.map((b) => b.key), top };
};

test("Phone sidebar: projects used lately are in Recent, the rest in Others, in the order given", () => {
  const { recent, others } = split({ projects: { api: 10, web: 20 } });
  assert.deepEqual(recent, ["api", "web"]);
  assert.deepEqual(others, ["docs"]);
});

test("Phone sidebar: a project on two hosts is one block with the workspaces of both", () => {
  const { top } = split({ workspaces: { "h2:w2": 5 } });
  assert.deepEqual(top[0].projects, [api, apiOnLaptop]);
  assert.deepEqual(
    top[0].workspaces.map((one) => one.id),
    ["w1", "w2"],
  );
});

test("Phone sidebar: a suspended project is in Others until it is used again", () => {
  assert.deepEqual(split({ projects: { api: 10 } }, { api: 10 }).recent, []);
  assert.deepEqual(split({ projects: { api: 11 } }, { api: 10 }).recent, ["api"]);
});

test("Phone sidebar: workspaces with no project are recent by their own agents", () => {
  assert.equal(split({}, {}, loose).others[0], "");
  assert.deepEqual(split({ workspaces: { "h1:w9": 3 } }, {}, loose).recent, [""]);
});

test("Phone sidebar: the store says which view key each host's project has", async () => {
  const hosts: Record<string, ReturnType<typeof fakeHost>> = {
    h1: fakeHost([project("p1", "api")], []),
    h2: fakeHost([project("p2", "api"), project("p3", null)], []),
  };
  const { store } = await readyStore({}, { lookup: (id) => hosts[id] });
  await store.track(["h1", "h2"]);
  assert.deepEqual(store.getSnapshot().projectKeys, {
    "h1:p1": "api",
    "h2:p2": "api",
    "h2:p3": JSON.stringify(["h2", "p3"]),
  });
});
