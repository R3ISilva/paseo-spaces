import { settingsRpc } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { phoneChoice } from "../shared/phone";

const RETRY_DELAYS = [1_000, 2_000, 4_000, 8_000, 15_000, 15_000];

/**
 * Switches this phone to our sidebar list, the first time only. The host remembers that it was
 * done; while the host cannot be reached, nothing is switched. Returns what gives up.
 */
export function chooseOnce(
  rpc: PluginClientContext["rpc"],
  select: () => Promise<void>,
  retryDelays: readonly number[] = RETRY_DELAYS,
) {
  const contract = settingsRpc(phoneChoice.id);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = async (tries: number): Promise<void> => {
    try {
      const saved = await rpc(contract.read, {});
      if (stopped) return;
      if (saved.status !== "ready") throw new Error(saved.error);
      if (phoneChoice.schema.parse(saved.values).chosen) return;
      await select();
      const values = { chosen: true };
      const result = await rpc(contract.write, { revision: saved.revision, values });
      if (result.status !== "saved") throw new Error("Not remembered");
    } catch {
      if (!stopped && tries < retryDelays.length)
        timer = setTimeout(() => void attempt(tries + 1), retryDelays[tries]);
    }
  };
  // Not before the plugin has finished loading, which is when its views can be selected.
  timer = setTimeout(() => void attempt(0), 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
