import type { RaceCarState, RaceSnapshot, TyreCompound } from "@/domain/race";
import { circuitById } from "./track";
import { projectedStint } from "./starting-tyre-strategy";
import { wetCompound } from "./weather-surface";

// Infer from the timing board and crew activity. Never read the AI's reserved set,
// private strategy, battery charge, actual remaining tyre life or future weather.
export function rivalIntel(snapshot: RaceSnapshot, player: RaceCarState) {
  const laps = circuitById(snapshot.circuitId).totalLaps;
  return snapshot.cars.filter(other => other.teamId !== player.teamId && !other.finished).map(other => {
    const gap = other.gapToLeader - player.gapToLeader;
    const age = Math.floor(other.tyreAgeLaps);
    const [early, late] = projectedStint(other.tyreCompound, "BALANCED");
    const last = other.lastLapTime;
    const prior = other.dynamics?.previousLap;
    const change = last && prior && age >= 2 && Math.abs(last - prior) < 4 && snapshot.raceControl === "GREEN"
      ? last - prior : null;
    const fade = change && change > 0.6 ? 2 : 0;
    const target = wetCompound(snapshot.weather, other.tyreCompound);
    const crossover = target ? target !== other.tyreCompound : ["INTERMEDIATE", "WET"].includes(other.tyreCompound);
    const inPit = other.pitStatus !== "TRACK";
    const start = other.currentLap + (crossover ? 0 : Math.max(0, early - age - fade - 1));
    const end = Math.min(laps - 1, crossover ? start + 1 : Math.max(start, other.currentLap + late - age - fade - 1));
    const left = laps - start;
    const next: TyreCompound | null = inPit || start > end ? null : target ?? (left <= 14 && other.tyreCompound !== "SOFT"
      ? "SOFT" : left <= 26 && other.tyreCompound !== "MEDIUM" ? "MEDIUM" : "HARD");
    const nearby = Math.abs(gap) < 2.5;
    const cue = inPit ? "In pits" : other.dynamics?.response === "Feint" ? "Crew ready"
      : crossover ? "Crossover" : nearby && start <= other.currentLap + 2 && next ? "Undercut"
      : nearby && gap > 0 && (other.boostActive || other.overtakeActive) ? "Deploying"
      : nearby ? (gap > 0 ? "Closing range" : "Within reach") : "Monitor";
    const confidence = !next ? "—" : change === null || age < 4 ? "Low" : start <= other.currentLap + 2 ? "High" : "Medium";
    return { id: other.driverId, position: other.racePosition, compound: other.tyreCompound, age, gap,
      change, window: next ? "L" + start + (end > start ? "–" + end : "") : inPit ? "Box" : "To flag",
      next, confidence, cue, threat: nearby && !inPit };
  }).sort((a,b) => Math.abs(a.gap) - Math.abs(b.gap));
}
