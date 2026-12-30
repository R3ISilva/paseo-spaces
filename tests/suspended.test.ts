import assert from "node:assert/strict";
import test from "node:test";
import { createStore, type StoreOptions } from "../client/store";
import { memoryOf } from "./helpers";

/** One host's shared record. `before` runs once, just before the next write. */
function sharedHost() {
  const host = { projects: {} as Record<string, number>, revision: 1, writes: 0, away: false };
  const hooks: { before?: () => void } = {};
  const rpc = (async (contract: { name: string }, input: { revision: string; values: any }) => {
    if (host.away || !contract.name.startsWith("settings.suspended.")) throw new Error("Away");
    if (contract.name.endsWith(".read"))
      return {
        status: "ready",
        revision: String(host.revision),
        values: { projects: host.projects },
      };
    hooks.before?.();
    hooks.before = undefined;
    if (input.revision !== String(host.revision)) return { status: "conflict", error: "Changed" };
    host.projects = input.values.projects;
    host.writes++;
    return { status: "saved", revision: String(++host.revision), values: input.values };
  }) as unknown as StoreOptions["rpc"];
  return { host, hooks, rpc };
}

test("Suspend: a project suspended on one client is suspended on the others", async () => {
  const { host, rpc } = sharedHost();
  const desktop = createStore({ rpc, suspends: memoryOf('{"old":5}') });
  const phone = createStore({ rpc });
  await phone.suspend("web", 10);
  await desktop.shareSuspended();
  assert.deepEqual(desktop.getSnapshot().suspended, { old: 5, web: 10 });
  await phone.shareSuspended();
  assert.deepEqual(phone.getSnapshot().suspended, { old: 5, web: 10 });
  const { writes } = host;
  await Promise.all([desktop.shareSuspended(), phone.shareSuspended()]);
  assert.equal(host.writes, writes, "nothing new, nothing saved");
});

test("Suspend: suspending again wins over an older mark, wherever that is", async () => {
  const { host, rpc } = sharedHost();
  const desktop = createStore({ rpc });
  const phone = createStore({ rpc });
  await phone.suspend("web", 10);
  await desktop.suspend("web", 20);
  await phone.adoptSuspended({ web: 10 });
  await phone.shareSuspended();
  assert.equal(phone.getSnapshot().suspended.web, 20);
  assert.deepEqual(host.projects, { web: 20 });
});

test("Suspend: two clients saving at once both count", async () => {
  const { host, hooks, rpc } = sharedHost();
  const phone = createStore({ rpc });
  hooks.before = () => {
    host.projects = { api: 7 };
    host.revision++;
  };
  await phone.suspend("web", 10);
  assert.deepEqual(host.projects, { api: 7, web: 10 });
});

test("Suspend: with the host away it still works here, and is shared later", async () => {
  const { host, rpc } = sharedHost();
  const phone = createStore({ rpc });
  host.away = true;
  await phone.suspend("web", 10);
  assert.deepEqual(phone.getSnapshot().suspended, { web: 10 });
  host.away = false;
  await phone.shareSuspended();
  assert.deepEqual(host.projects, { web: 10 });
});
