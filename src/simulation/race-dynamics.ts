import { canManage } from "./pitwall-decisions";
import type { RaceCarState, RaceEvent, RaceSnapshot, RadioMessage } from "@/domain/race";
import { FAULTS, type DriverDynamics, type Fault } from "@/domain/race-dynamics";
import { character, initialDynamics } from "./driver-character";
import { hashNoise } from "./random";
import { circuitById } from "./track";
import { DRIVER_BY_ID } from "@/fixtures/grid";
import { estimateLivePitLossSeconds } from "./live-strategy";

const name = (car: RaceCarState) => DRIVER_BY_ID.get(car.driverId)?.shortName ?? car.driverId;
const onTrack = (car?: RaceCarState): car is RaceCarState =>
  !!car && !car.finished && car.pitStatus === "TRACK" && car.incidentStatus === "RUNNING";

export function respondToStop(car: RaceCarState, rival: RaceCarState, snapshot: RaceSnapshot) {
  const exit = car.gapToLeader + estimateLivePitLossSeconds(snapshot.raceControl);
  const traffic = snapshot.cars.filter(other => onTrack(other) && other.teamId !== car.teamId
    && Math.abs(other.gapToLeader - exit) < 2.5).length;
  const delta = (hashNoise(snapshot.seed, car.gridPosition + 7800, rival.currentLap) - 0.5) * 8;
  return traffic >= 2 || car.tyreLife > 47 + character(car).aggression * 16 + delta ? "Overcut" : "Cover";
}

function updateMood(car: RaceCarState, state: DriverDynamics, green: boolean) {
  const traits = character(car);
  const following = green && car.gapToCarAhead > 0 && car.gapToCarAhead < 1.4;
  state.blocked = following ? state.blocked + 1 : Math.max(0, state.blocked - 2);
  state.momentum *= 0.99;
  const patience = 38 + traits.patience * 92;
  if (state.trust < 30 || state.blocked > patience * 2.5) state.mood = "FURIOUS";
  else if (state.blocked > patience || state.momentum < -1.2) state.mood = "FRUSTRATED";
  else if (green && car.gapToCarBehind > 0 && car.gapToCarBehind < 0.75 - traits.composure * 0.45) state.mood = "UNDER PRESSURE";
  else if (state.momentum > 1.35) state.mood = "IN THE ZONE";
  else if (state.momentum > 0.4) state.mood = "CONFIDENT";
  else state.mood = "FOCUSED";
}

function rememberRival(state: DriverDynamics, opponent: string, amount: number) {
  state.heat = Math.min(1, (state.rival === opponent ? state.heat : 0) + amount);
  state.rival = opponent;
}

function newFault(car: RaceCarState, snapshot: RaceSnapshot): Fault | null {
  const risk = 0.002 + (car.thermalRiskPercent + (car.reliabilityRiskPercent ?? 0)) * 0.00016
    + (car.tyreLife < 18 ? 0.05 : 0);
  if (hashNoise(snapshot.seed, car.gridPosition + 9000, car.currentLap) > risk) return null;
  if (car.tyreLife < 18) return "Puncture";
  if (car.thermalRiskPercent > 25) return car.brakeTemperature > 850 ? "Brake fade" : "Cooling leak";
  return FAULTS[Math.floor(hashNoise(snapshot.seed, car.gridPosition + 9100, car.currentLap) * 7)];
}

export function advanceFault(state: DriverDynamics, car: RaceCarState) {
  if (!state.issue) return;
  const reversible = canManage(state.issue);
  const rate = state.management === "Cool" ? -0.004 : state.management === "Limit power" ? -0.0012
    : car.paceMode === "ATTACK" ? 0.003 : 0.001;
  if (reversible) state.severity = Math.min(1, Math.max(0, state.severity + rate));
  if (state.severity === 0) {
    state.issue = null;
    state.management = "Race";
  }
}

function manoeuvre(car: RaceCarState, ahead: RaceCarState, third: RaceCarState | undefined, snapshot: RaceSnapshot) {
  const segment = circuitById(snapshot.circuitId).segments[car.currentSegment];
  if (onTrack(third) && ahead.gapToCarAhead < 0.16 && car.gapToCarAhead < 0.16) return "Three wide";
  if ((ahead.overtakeOpponentTimes?.[car.carId] ?? -100) > snapshot.elapsedTime - 24) return "Counterattack";
  if (segment.kind === "STRAIGHT") return car.overtakeActive || car.boostActive ? "Battery pass" : "Slipstream";
  if (segment.kind === "FAST") return "Outside";
  if (ahead.driverMoment === "LOCK_UP" || car.currentSpeed < ahead.currentSpeed) return "Switchback";
  return character(car).aggression > 0.62 ? "Divebomb" : "Late braking";
}

const faultCalls: Record<Fault, string> = {
  "Gear shift": "It's hanging between gears on the upshift. Can we turn it down?",
  "Brake fade": "The pedal's getting long. I need to brake earlier every lap.",
  "Power loss": "No pull at the top end. I'm a sitting duck on the straight.",
  "Cooling leak": "Water temperature is climbing even in clean air.",
  "ERS recovery": "I'm getting almost nothing back under braking.",
  "Floor damage": "The floor took a hit. I've lost load in the fast corners.",
  "Steering pull": "It's pulling to one side every time I hit the brakes.",
  "Flat spot": "Big vibration after that lock-up. I can barely see the braking boards.",
  "Puncture": "Puncture! I'm crawling back to the pits.",
  "Front wing": "I've clipped the front wing. Have a new nose ready.",
};

// One-second observations keep reactions independent of playback speed and render rate.
export function advanceDynamics(snapshot: RaceSnapshot): RaceSnapshot {
  const { tick, elapsedTime, seed } = snapshot;
  const field = snapshot.cars.filter(car => !car.finished).sort((a,b) => a.racePosition - b.racePosition);
  const updates = new Map<string, DriverDynamics>();
  const events: RaceEvent[] = [];
  const radio: RadioMessage[] = [];
  const { referenceLapSeconds: lapSeconds, totalLaps } = circuitById(snapshot.circuitId);
  const green = snapshot.raceControl === "GREEN";
  function note(car: RaceCarState, type: RaceEvent["type"], message: string) {
    events.push({ id: `${tick}-${car.carId}-story-${events.length}`, carId: car.carId, elapsedTime, type, message });
  }
  for (const car of field) updates.set(car.carId, { ...car.dynamics ?? initialDynamics() });
  const entering = field.filter(other => other.pitStatus !== "TRACK" && other.pitLaneTimer <= 1.01);
  let contact = false;
  for (const [index, car] of field.entries()) {
    const state = updates.get(car.carId)!;
    const prior = car.dynamics;
    const ahead = field[index - 1];
    const behind = field[index + 1];
    const traits = character(car);
    const player = car.teamId === snapshot.playerTeamId;
    function call(message: string) {
      if (!player || elapsedTime - state.lastCall < 90) return;
      state.lastCall = elapsedTime;
      radio.push({ id: `${tick}-${car.carId}-feel-${radio.length}`, carId: car.carId, elapsedTime,
        source: "DRIVER", priority: "NORMAL", message });
    }
    if (state.responseUntil <= elapsedTime || car.pitStatus !== "TRACK") {
      state.response = "None";
      state.opponent = null;
    }
    if (state.moveUntil <= elapsedTime || !green || !onTrack(car)) state.move = null;
    if (car.pitStops > state.lastService) {
      state.lastService = car.pitStops;
      state.pitCallAt = null;
      state.blocked = 0;
      if (state.issue === "Puncture" || state.issue === "Flat spot" || state.issue === "Front wing") {
        state.issue = null;
        state.severity = 0;
        state.management = "Race";
      }
      if (car.pitStopIssue !== "NONE" && car.pitStopIssue !== "WING_CHANGE") {
        state.trust = Math.max(0, state.trust - 10);
        state.momentum -= 1.5;
        call("What happened in the box? We've lost time there.");
      }
    }
    if (!onTrack(car)) continue;
    if (car.currentLap !== state.lapSample) {
      state.lapSample = car.currentLap;
      state.previousLap = state.previousTime;
      state.previousTime = car.lastLapTime;
      if (green && !state.issue && car.currentLap > 3) state.issue = newFault(car, snapshot);
      if (car.lastLapTime && car.bestLapTime && car.lastLapTime <= car.bestLapTime + 0.12) state.momentum += 0.55;
    }
    if (car.driverMoment === "LOCK_UP" && !state.issue && hashNoise(seed, 9200 + car.gridPosition, tick) < 0.022) {
      state.issue = "Flat spot";
    }
    updateMood(car, state, green);
    if (green && car.currentLap === totalLaps && prior?.lapSample !== car.currentLap) {
      call(ahead && car.gapToCarAhead < 1.5 ? `Last lap. One shot at ${name(ahead)}. I'm using everything.` :
        behind && car.gapToCarBehind < 1.5 ? `${name(behind)} is right there. I'll cover the inside.` :
        car.racePosition === 1 ? "One lap to go. Just keep me posted on the gap." : "Last lap. Bringing it home.");
    }
    if (green && state.mood !== prior?.mood) {
      if (state.mood === "FRUSTRATED") call(ahead && state.blocked > 30 ? `I'm stuck behind ${name(ahead)}. Can we jump them in the pits?` : "I've lost the rhythm. Give me a lap to settle it down.");
      if (state.mood === "FURIOUS") call("We need to change this plan. I'm losing time out here!");
      if (state.mood === "IN THE ZONE") call("I can hit that apex every lap now. Let me push.");
      if (state.mood === "UNDER PRESSURE" && behind) call(`${name(behind)} is filling my mirrors. How much battery can I spend?`);
    }
    const rival = entering.find(other => other.teamId !== car.teamId && Math.abs(other.totalDistance - car.totalDistance) < 175);
    if (rival && car.currentLap > 4 && !car.scheduledPitCompound && green) {
      state.response = respondToStop(car, rival, snapshot);
      state.responseUntil = elapsedTime + lapSeconds * (state.response === "Cover" ? 1.3 : 1.6);
      state.opponent = rival.carId;
    } else if (!player && green && state.response === "None" && car.currentLap > 4 && !car.scheduledPitCompound) {
      if (ahead?.teamId === car.teamId && onTrack(behind) && car.gapToCarBehind < 1 && car.gapToCarAhead < 3) {
        state.response = "Shield";
        state.responseUntil = elapsedTime + 18;
        state.opponent = behind.carId;
      } else if (car.tyreLife < 64 && car.tyreLife > 43 && car.gapToCarAhead < 2.5 && hashNoise(seed, 9400 + car.gridPosition, tick) < 0.0006) {
        state.response = "Feint";
        state.responseUntil = elapsedTime + 16;
        note(car, "PIT", `${name(car)} crew in the pit lane · tyres ready`);
      }
    }
    if (prior?.response === "Feint" && state.response === "None" && !car.scheduledPitCompound) {
      note(car, "PIT", `${name(car)} crew stand down · car stays out`);
    }
    const duel = green && onTrack(ahead) && car.currentLap > 1 && car.gapToCarAhead < 0.36
      && car.gapToCarAhead > 0 && state.nextAttempt <= elapsedTime && state.response !== "Shield"
      && car.currentSpeed > 85 && !car.scheduledPitCompound && car.paceMode !== "COOL" && car.paceMode !== "CONSERVE";
    if (duel) {
      const heat = state.rival === ahead.carId ? state.heat : 0;
      const chance = 0.09 + traits.aggression * 0.16 + heat * 0.1 + (state.blocked > 50 ? 0.1 : 0);
      if (hashNoise(seed, 9500 + car.gridPosition, tick) < chance) {
        const move = manoeuvre(car, ahead, field[index - 2], snapshot);
        state.nextAttempt = elapsedTime + 12 + traits.patience * 12;
        const risk = (1 - traits.judgement) * 0.1 + snapshot.weather.trackWetness * 0.13 + (1 - car.tyreLife / 100) * 0.09
          + (state.mood === "FURIOUS" ? 0.14 : 0) + (move === "Three wide" ? 0.12 : 0);
        const roll = hashNoise(seed, 9600 + car.gridPosition, tick);
        const opponent = updates.get(ahead.carId)!;
        if (!contact && roll < risk * 0.025 && car.gapToCarAhead < 0.12 && !state.issue && !opponent.issue) {
          contact = true;
          state.issue = "Front wing";
          opponent.issue = "Floor damage";
          opponent.severity = 0.32;
          rememberRival(state, ahead.carId, 0.8);
          rememberRival(opponent, car.carId, 0.8);
          note(car, "INCIDENT", `${name(car)} and ${name(ahead)} touch in S${car.currentSector} · wing debris`);
          const third = field[index + 1];
          if (onTrack(third) && third.gapToCarAhead < 0.16 && !updates.get(third.carId)!.issue) {
            Object.assign(updates.get(third.carId)!, { issue: "Puncture", severity: 0.9 });
            note(third, "INCIDENT", `${name(third)} hits debris · puncture`);
          }
        } else if (roll < risk) {
          state.momentum -= 1;
          note(car, "BATTLE", `${name(car)} abandons ${move.toLowerCase()} against ${name(ahead)} · S${car.currentSector}`);
          if (move === "Divebomb" && roll < risk * 0.4 && !state.issue) state.issue = "Flat spot";
        } else {
          state.move = move;
          state.moveUntil = elapsedTime + 4;
        }
      }
    }
  }
  // Resolve damage after every duel so both cars receive the fault on the same tick.
  for (const car of field) {
    if (!onTrack(car)) continue;
    const state = updates.get(car.carId)!;
    if (state.issue && !state.severity) state.severity = state.issue === "Puncture" ? 0.9 : 0.35;
    if (state.issue && car.dynamics?.issue !== state.issue) {
      state.alertedSeverity = 0;
      note(car, "INCIDENT", `${name(car)} · ${state.issue}`);
      if (car.teamId === snapshot.playerTeamId) {
        state.lastCall = elapsedTime;
        radio.push({ id: `${tick}-${car.carId}-fault`, carId: car.carId, elapsedTime,
          source: "DRIVER", priority: "URGENT", message: faultCalls[state.issue] });
      } else if (canManage(state.issue)) {
        state.management = character(car).judgement > 0.5 ? "Cool" : "Limit power";
      }
    }
    const previousIssue = state.issue;
    advanceFault(state, car);
    if (previousIssue && !state.issue && car.teamId === snapshot.playerTeamId) {
      radio.push({ id: `${tick}-${car.carId}-recovered`, carId: car.carId, elapsedTime,
        source: "DRIVER", priority: "NORMAL", message: "That feels normal again. I'm back up to speed." });
    }
  }
  const cars = snapshot.cars.map(car => {
    const state = updates.get(car.carId);
    if (!state) return car;
    const failed = state.severity >= 1 && (car.reliabilityFailureDistance == null || car.reliabilityFailureDistance > car.totalDistance);
    return { ...car, dynamics: state, ...(failed ? { reliabilityFailureDistance: car.totalDistance, reliabilityFailureComponent: state.issue } : {}) };
  });
  return { ...snapshot, cars, events: events.length ? [...events, ...snapshot.events].slice(0,24) : snapshot.events,
    radioMessages: radio.length ? [...radio, ...snapshot.radioMessages].slice(0,30) : snapshot.radioMessages };
}
