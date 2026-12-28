import type { RaceCarState, RaceSnapshot, SimulationSpeed, TyreCompound } from "@/domain/race";
import type { Fault, Management, RaceDecision } from "@/domain/race-dynamics";
import { circuitById } from "./track";
import { targetWetCompound, weatherSurfaceSignal } from "./weather-surface";
import { estimateLivePitLossSeconds } from "./live-strategy";
import { projectedStint } from "./starting-tyre-strategy";

export function canManage(fault: Fault) {
  return ["Cooling leak", "Brake fade", "ERS recovery", "Power loss", "Gear shift"].includes(fault);
}

export type ResponseAction = "Stay out" | "Retire" | Management | TyreCompound;
export function effectiveSpeed(snapshot: RaceSnapshot, speed: SimulationSpeed): SimulationSpeed {
  return snapshot.decision ? 1 : speed;
}

export function clearDecision(snapshot: RaceSnapshot): RaceSnapshot {
  return { ...snapshot, decision: null, nextDecisionTick: snapshot.tick + 1200 };
}

export function pitOptions(snapshot: RaceSnapshot, car: RaceCarState) {
  const surface = weatherSurfaceSignal({ weather: snapshot.weather, trackWetness: snapshot.weather.trackWetness });
  const wet = targetWetCompound(surface, car.tyreCompound);
  const compounds: TyreCompound[] = wet ? [wet] : ["HARD", "MEDIUM", "SOFT"];
  const laps = circuitById(snapshot.circuitId).totalLaps - car.currentLap;
  return compounds.flatMap(compound => {
    const life = Math.max(0, ...car.tyreSets.filter(set => set.compound === compound &&
      (set.status === "AVAILABLE" || set.status === "USED")).map(set => set.condition));
    if (life < 36) return [];
    const reach = Math.floor(projectedStint(compound, "BALANCED")[1] * life / 100);
    const needsDifferentSlick = !wet && car.pitStops === 0 && compound === car.tyreCompound;
    return [{ compound, reach, covers: reach >= laps && !needsDifferentSlick, needsDifferentSlick }];
  }).sort((a,b) => Number(a.needsDifferentSlick) - Number(b.needsDifferentSlick) || Math.abs(a.reach - laps) - Math.abs(b.reach - laps)).slice(0,2);
}

export function estimatedRejoin(snapshot: RaceSnapshot, car: RaceCarState) {
  const target = car.gapToLeader + estimateLivePitLossSeconds(snapshot.raceControl) + (car.dynamics?.issue === "Front wing" ? 7 : 0);
  return 1 + snapshot.cars.filter(other => other.carId !== car.carId && other.incidentStatus !== "RETIRED"
    && (other.finished || other.gapToLeader < target)).length;
}

export function updateDecision(snapshot: RaceSnapshot, previousControl = snapshot.raceControl): RaceSnapshot {
  const { decision, tick, cars } = snapshot;
  if (decision) {
    const car = cars.find(candidate => candidate.carId === decision.carId);
    const mechanical = decision.reason === "Mechanical alert";
    if (snapshot.raceControl === "RED_FLAG" || tick >= decision.expires || !car || car.finished || car.incidentStatus !== "RUNNING" || car.pitStatus !== "TRACK" || car.scheduledPitCompound
      || (mechanical ? !car.dynamics?.issue : !snapshot.pitLaneOpen)
      || (decision.reason === "Neutralisation" && snapshot.raceControl === "GREEN")) return clearDecision(snapshot);
    return snapshot;
  }
  if ((tick % 10 && previousControl === snapshot.raceControl) || snapshot.status === "FINISHED" || snapshot.raceControl === "RED_FLAG") return snapshot;
  const circuit = circuitById(snapshot.circuitId);
  const players = cars.filter(car => car.teamId === snapshot.playerTeamId)
    .sort((a,b) => (b.dynamics?.severity ?? 0) - (a.dynamics?.severity ?? 0) || a.tyreLife - b.tyreLife);
  for (const car of players) {
    if (car.finished || car.pitStatus !== "TRACK" || car.scheduledPitCompound
      || car.incidentStatus !== "RUNNING" || car.servePenaltyRequested) continue;
    let reason: RaceDecision["reason"] | null = null;
    const state = car.dynamics;
    // An acknowledged fault should not obscure weather calls. Re-open only
    // when it deteriorates into the critical band or a new fault appears.
    const previousAlert = state?.alertedSeverity ?? 0;
    if (state?.issue && state.management === "Race" && state.severity >= 0.3
      && (!previousAlert || (previousAlert < 0.75 && state.severity >= 0.75))) {
      reason = "Mechanical alert";
    } else {
      if (!snapshot.pitLaneOpen || car.currentLap >= circuit.totalLaps || tick < (snapshot.nextDecisionTick ?? 0)) continue;
      const toEntry = (circuit.pitLane.entryStart - car.lapDistance + circuit.lengthMeters) % circuit.lengthMeters;
      if (car.lapDistance > circuit.pitLane.entryStart || toEntry < Math.max(250, car.currentSpeed * 3.5)) continue;
      const surface = weatherSurfaceSignal({ weather: snapshot.weather, trackWetness: snapshot.weather.trackWetness });
      const wet = targetWetCompound(surface, car.tyreCompound);
      if (wet ? wet !== car.tyreCompound : ["WET","INTERMEDIATE"].includes(car.tyreCompound)) reason = "Weather crossover";
      else if (["SAFETY_CAR","VSC"].includes(snapshot.raceControl) && car.tyreLife < 78) reason = "Neutralisation";
      else if (state?.opponent && (state.response === "Cover" || state.response === "Overcut") && car.tyreLife < 70) reason = "Rival boxed";
      else if (car.tyreLife < 26) reason = "Tyre limit";
      if (!reason || !pitOptions(snapshot, car).length) continue;
    }
    const updated = reason === "Mechanical alert" && state
      ? cars.map(other => other === car ? { ...car, dynamics: { ...state, alertedSeverity: state.severity } } : other)
      : cars;
    return { ...snapshot, cars: updated, decision: { carId: car.carId, reason, opened: tick, expires: tick + 120 } };
  }
  return snapshot;
}
