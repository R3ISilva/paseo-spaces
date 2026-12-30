import assert from "node:assert/strict";
import test from "node:test";
import { chooseOnce } from "../client/choose";
import type { StoreOptions } from "../client/store";
import { sleep } from "./helpers";

function host() {
  const state = { offline: false, values: {} as unknown, revision: 1 };
  const rpc = (async (contract: { name: string }, input: { values: unknown }) => {
    if (state.offline) throw new Error("Transport not connected");
    if (contract.name.endsWith(".read"))
      return { status: "ready", revision: String(state.revision), values: state.values };
    state.values = input.values;
    return { status: "saved", revision: String(++state.revision), values: state.values };
  }) as unknown as StoreOptions["rpc"];
  return { state, rpc };
}

test("Phone sidebar: it is chosen the first time only", async () => {
  const { rpc } = host();
  let chosen = 0;
  const select = async () => void chosen++;
  chooseOnce(rpc, select, []);
  await sleep(20);
  chooseOnce(rpc, select, []);
  await sleep(20);
  assert.equal(chosen, 1);
});

test("Phone sidebar: choosing waits for a host that is still connecting", async () => {
  const { state, rpc } = host();
  state.offline = true;
  let chosen = 0;
  chooseOnce(rpc, async () => void chosen++, [20, 20, 20]);
  await sleep(10);
  assert.equal(chosen, 0);
  state.offline = false;
  await sleep(60);
  assert.equal(chosen, 1);
});
