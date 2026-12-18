import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveScheduler } from "@/lib/comms/use-live";

describe("liveScheduler (how fast a screen follows a database change)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reloads within 40 ms of a change, once for a burst, and once more as a catch-up", async () => {
    const run = vi.fn(async () => {});
    const live = liveScheduler(run);
    for (let i = 0; i < 8; i++) live.schedule(); // one transaction, several messages
    await vi.advanceTimersByTimeAsync(40);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("never overlaps reloads: changes during a reload queue exactly one more", async () => {
    let finish: () => void = () => {};
    const run = vi.fn(() => new Promise<void>((done) => (finish = done)));
    const live = liveScheduler(run);
    live.schedule(false);
    await vi.advanceTimersByTimeAsync(40);
    live.schedule(false);
    live.schedule(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("stops when the screen closes", async () => {
    const run = vi.fn(async () => {});
    const live = liveScheduler(run);
    live.schedule();
    live.cancel();
    await vi.advanceTimersByTimeAsync(6000);
    expect(run).not.toHaveBeenCalled();
  });
});
