"use client";

import type { ResponseAction } from "@/simulation/pitwall-decisions";
import type { SeasonHistory } from "@/domain/race-dynamics";
import { useCallback, useEffect, useRef } from "react";

import { DEFAULT_SIMULATION_SPEED } from "@/domain/race";
import type { CoolingMode, EnergyMode, PaceMode, RaceReliabilityInput, RaceSnapshot, SimulationSpeed, TeamOrderType, TyreCompound, TyreMode, WeekendTyreInventory, WeekendTyreUsage } from "@/domain/race";
import { DEFAULT_PLAYER_TEAM_ID } from "@/fixtures/grid";
import { DEFAULT_SEED } from "@/simulation/engine";
import type { WorkerCommand, WorkerEvent } from "@/simulation/protocol";
import type { EnergyDebugAction } from "@/simulation/protocol";
import { useRaceStore } from "@/store/race-store";

export function useRaceWorker() {
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    const worker = new Worker(new URL("../workers/race.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    // A slow display can fall behind the worker at high simulation rates.
    // Render the latest running state once per paint, keeping pauses, finishes
    // and background-tab recording independent of requestAnimationFrame.
    let pending: Extract<WorkerEvent, { type: "SNAPSHOT" }> | null = null;
    let frame: number | null = null;
    function flush() {
      frame = null;
      if (!pending) return;
      const { snapshot, speed, paused, autoPauseEnabled, autoPauseReason } = pending;
      pending = null;
      useRaceStore.getState().setSnapshot(snapshot, speed, paused, autoPauseEnabled, autoPauseReason);
    }
    worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => {
      if (data.type === "ERROR") {
        pending = null;
        useRaceStore.getState().setError(data.message);
        return;
      }
      pending = data;
      if (data.paused || data.snapshot.status !== "RUNNING" || document.hidden) {
        if (frame !== null) cancelAnimationFrame(frame);
        flush();
      } else if (frame === null) {
        frame = requestAnimationFrame(flush);
      }
    };
    worker.onerror = (event) => useRaceStore.getState().setError(event.message || "Simulation worker crashed");
    worker.postMessage({ type: "INIT", seed: DEFAULT_SEED, playerTeamId: DEFAULT_PLAYER_TEAM_ID } satisfies WorkerCommand);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const send = useCallback((command: WorkerCommand) => workerRef.current?.postMessage(command), []);

  return {
    respond: (carId: string, opened: number, action: ResponseAction) => send({ type: "RESPOND", carId, opened, action }),
    play: () => send({ type: "PLAY" }),
    pause: () => send({ type: "PAUSE" }),
    setAutoPause: (enabled: boolean) => send({ type: "SET_AUTO_PAUSE", enabled }),
    setSpeed: (speed: SimulationSpeed) => send({ type: "SET_SPEED", speed }),
    setPace: (carId: string, mode: PaceMode) => send({ type: "SET_PACE", carId, mode }),
    setTeamOrder: (order: TeamOrderType) => send({ type: "SET_TEAM_ORDER", order }),
    setTyreMode: (carId: string, mode: TyreMode) => send({ type: "SET_TYRE_MODE", carId, mode }),
    setEnergyMode: (carId: string, mode: EnergyMode) => send({ type: "SET_ENERGY_MODE", carId, mode }),
    debugEnergy: (carId: string, action: EnergyDebugAction) => send({ type: "DEBUG_ENERGY", carId, action }),
    setCoolingMode: (carId: string, mode: CoolingMode) => send({ type: "SET_COOLING_MODE", carId, mode }),
    box: (carId: string, compound: TyreCompound, tyreSetId?: string) => send({ type: "BOX", carId, compound, tyreSetId }),
    servePenalty: (carId: string) => send({ type: "SERVE_PENALTY", carId }),
    stayOut: (carId: string) => send({ type: "CANCEL_PIT", carId }),
    setStartingTyre: (carId: string, compound: TyreCompound, tyreSetId?: string) => send({ type: "SET_START_TYRE", carId, compound, tyreSetId }),
    loadSnapshot: (snapshot: RaceSnapshot, speed: SimulationSpeed = DEFAULT_SIMULATION_SPEED, paused = true) => send({ type: "LOAD_SNAPSHOT", snapshot, speed, paused }),
    reset: (seed = DEFAULT_SEED, gridOrder?: readonly string[], weekendTyreUsage?: WeekendTyreUsage, setupPerformanceByCar?: Readonly<Record<string, number>>, playerTeamId = DEFAULT_PLAYER_TEAM_ID, weekendTyreInventory?: WeekendTyreInventory, circuitId?: string, reliabilityByCar?: Readonly<Record<string, RaceReliabilityInput>>, history?: SeasonHistory) => send({ type: "RESET", history, seed, circuitId, playerTeamId, gridOrder, weekendTyreUsage, weekendTyreInventory, setupPerformanceByCar, reliabilityByCar }),
  };
}
