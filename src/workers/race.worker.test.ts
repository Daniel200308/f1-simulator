import { afterEach, expect, it, vi } from "vitest";
import type { WorkerCommand, WorkerEvent } from "@/simulation/protocol";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("starts and resets at 4×, honouring manual changes and explicit restore speeds", async () => {
  vi.useFakeTimers();
  const postMessage = vi.fn<(event: WorkerEvent) => void>();
  const context = { postMessage, onmessage: null as null | ((event: { data: WorkerCommand }) => void) };
  vi.stubGlobal("self", context);
  await import("./race.worker");
  const send = (data: WorkerCommand) => {
    context.onmessage!({ data });
    const event = postMessage.mock.lastCall![0];
    if (event.type !== "SNAPSHOT") throw new Error(event.message);
    return event;
  };
  const { snapshot, speed } = send({ type: "INIT", seed: 37 });
  expect(speed).toBe(4);
  send({ type: "PLAY" });
  vi.advanceTimersByTime(160);
  expect(send({ type: "PAUSE" }).snapshot.tick).toBe(6);
  expect(send({ type: "SET_SPEED", speed: 2 }).speed).toBe(2);
  expect(send({ type: "RESET", seed: 37 })).toMatchObject({ paused: true, speed: 4 });
  expect(send({ type: "LOAD_SNAPSHOT", snapshot, speed: 1 }).speed).toBe(1);
  expect(send({ type: "LOAD_SNAPSHOT", snapshot }).speed).toBe(4);
});
