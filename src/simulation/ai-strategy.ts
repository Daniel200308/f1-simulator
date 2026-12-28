import type { RaceCarState, RaceControlStatus, StrategyIntent, TyreCompound, WeatherState } from "@/domain/race";
import { estimateLivePitLossSeconds } from "@/simulation/live-strategy";
import { circuitById } from "@/simulation/track";
import { doctrineFor, projectedStint } from "@/simulation/starting-tyre-strategy";
import { targetWetCompound, weatherSurfaceSignal } from "@/simulation/weather-surface";

const DRY_COMPOUNDS: readonly TyreCompound[] = ["SOFT", "MEDIUM", "HARD"];

export interface AiStrategyContext {
  seed?: number;
  trackWetness: number;
  weather?: WeatherState;
  raceControl: RaceControlStatus;
  pitLaneOpen: boolean;
  cars: readonly RaceCarState[];
}

export interface AiStrategyDecision {
  pitNow: boolean;
  compound: TyreCompound | null;
  intent: StrategyIntent;
  confidence: number;
  score: number;
  reason: string;
  plannedPitLap: number | null;
}

function teamAggression(teamId: string): number {
  let hash = 0;
  for (const character of teamId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return (hash % 5 - 2) / 2;
}

export type StrategyArchetype = "AGGRESSIVE" | "BALANCED" | "EXTENDER" | "OPPORTUNIST";

export interface StrategyPersonality {
  archetype: StrategyArchetype;
  tyreTriggerOffset: number;
  undercutBias: number;
  overcutBias: number;
  compoundBias: Readonly<Record<"SOFT" | "MEDIUM" | "HARD", number>>;
}

export function strategyPersonality(car: Pick<RaceCarState, "teamId" | "driverId">): StrategyPersonality {
  let hash = 2_166_136_261;
  for (const character of `${car.teamId}:${car.driverId}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16_777_619);
  const archetypes: readonly StrategyArchetype[] = ["AGGRESSIVE", "BALANCED", "EXTENDER", "OPPORTUNIST"];
  const archetype = archetypes[(hash >>> 0) % archetypes.length];
  const driverStagger = ((hash >>> 5) % 7) - 3;
  if (archetype === "AGGRESSIVE") return { archetype, tyreTriggerOffset: 9 + driverStagger, undercutBias: 8, overcutBias: -3, compoundBias: { SOFT: 8, MEDIUM: 3, HARD: -3 } };
  if (archetype === "EXTENDER") return { archetype, tyreTriggerOffset: -8 + driverStagger, undercutBias: -4, overcutBias: 8, compoundBias: { SOFT: -7, MEDIUM: 2, HARD: 9 } };
  if (archetype === "OPPORTUNIST") return { archetype, tyreTriggerOffset: driverStagger, undercutBias: 5, overcutBias: 4, compoundBias: { SOFT: 2, MEDIUM: 7, HARD: 1 } };
  return { archetype, tyreTriggerOffset: 2 + driverStagger, undercutBias: 2, overcutBias: 1, compoundBias: { SOFT: 1, MEDIUM: 5, HARD: 3 } };
}

function usableForStrategy(set: RaceCarState["tyreSets"][number]): boolean {
  return set.status === "AVAILABLE" || (set.status === "USED" && set.condition > 35);
}

function compoundScore(compound: TyreCompound, remainingLaps: number, wetness: number, aggression: number): number {
  if (wetness >= 0.58) return compound === "WET" ? 40 : compound === "INTERMEDIATE" ? 12 : -45;
  if (wetness >= 0.16) return compound === "INTERMEDIATE" ? 38 : compound === "WET" ? 18 : -32;
  if (!DRY_COMPOUNDS.includes(compound)) return -40;
  if (compound === "SOFT") return (remainingLaps <= 16 ? 24 : remainingLaps <= 23 ? 10 : -8) + aggression * 5;
  if (compound === "MEDIUM") return (remainingLaps <= 30 ? 22 : 10) + aggression;
  return (remainingLaps > 24 ? 24 : 13) - aggression * 3;
}

export function buildAiStrategyDecision(context: AiStrategyContext, car: RaceCarState): AiStrategyDecision {
  const circuit = circuitById(car.circuitId);
  const aggression = teamAggression(car.teamId);
  const personality = strategyPersonality(car);
  const remainingLaps = car.finished ? 0 : Math.max(0, circuit.totalLaps - car.currentLap + 1);
  const usableSets = car.tyreSets.filter(usableForStrategy);
  const compounds = [...new Set(usableSets.map((set) => set.compound))];
  const teammate = context.cars.find((candidate) => candidate.carId !== car.carId && candidate.teamId === car.teamId);
  const doubleStackRisk = Boolean(teammate?.scheduledPitCompound || teammate?.pitStatus === "PIT_LANE" || teammate?.pitStatus === "PIT_STOP");
  const cheapStop = context.raceControl === "SAFETY_CAR" || context.raceControl === "VSC";
  const undercut = car.gapToCarAhead > 0.3 && car.gapToCarAhead < 2.4;
  const overcutWindow = car.gapToCarAhead > 0.4 && car.gapToCarAhead < 3.2 && car.tyreLife > 45;
  const surface = weatherSurfaceSignal(context);
  const wetTyreFitted = car.tyreCompound === "INTERMEDIATE" || car.tyreCompound === "WET";
  const wetTarget = targetWetCompound(surface, car.tyreCompound);
  const returnToSlicks = wetTyreFitted && surface.stableDrySurface;
  const weatherTransition = returnToSlicks || (wetTarget !== null && wetTarget !== car.tyreCompound);
  const wetSurfaceEmergency = (surface.heavyCoverage >= 0.48 || surface.wetCoverage >= 0.72)
    && surface.strategicWetness >= 0.24;
  const activeHeavyRainEmergency = surface.heavyRainCoverage >= 0.48 && surface.rainCoverage >= 0.55;
  const weatherEmergency = !wetTyreFitted && (wetSurfaceEmergency || activeHeavyRainEmergency);
  // A scrubbed replacement retains its age. Measure commitment to this stop
  // separately so a used set cannot immediately trigger the reverse call.
  const lapsSinceService = car.lastPitStopCompletedAt == null ? car.tyreAgeLaps
    : Math.min(car.tyreAgeLaps, Math.max(0, car.totalRaceTime - car.lastPitStopCompletedAt) / circuit.referenceLapSeconds);
  const deepWaterEmergency = wetTarget === "WET" && surface.standingWater >= 0.28 && surface.heavyCoverage >= 0.7;
  const weatherTransitionReady = weatherTransition
    && (returnToSlicks || weatherEmergency || deepWaterEmergency || car.pitStops === 0 || lapsSinceService >= (wetTyreFitted ? 3 : 1.5));
  const doctrine = doctrineFor(context.seed ?? 0, car.teamId);
  const [windowStart, windowEnd] = projectedStint(car.tyreCompound, doctrine);
  const releaseGap = car.gapToLeader + estimateLivePitLossSeconds(context.raceControl);
  const rejoinTraffic = context.cars.filter((rival) => rival.teamId !== car.teamId
    && !rival.finished && rival.incidentStatus !== "RETIRED" && rival.pitStatus === "TRACK"
    && rival.gapToLeader > releaseGap - 4 && rival.gapToLeader < releaseGap + 1).length;
  const blockedExit = rejoinTraffic >= 2;
  const tacticalOffset = undercut && !blockedExit ? personality.undercutBias : -personality.overcutBias;
  const threshold = Math.min(65, 43 + personality.tyreTriggerOffset + aggression * 3
    + tacticalOffset + (cheapStop ? 20 : 0) - (blockedExit ? 6 : 0));
  const tyreCritical = car.tyreLife <= 35;
  const stintAge = car.pitStops === 0 ? car.currentLap : car.tyreAgeLaps + 1;
  const cheapWindow = Math.min(12, windowStart - 4);
  const earliest = cheapStop ? cheapWindow : windowStart - (undercut && !blockedExit ? 3 : 0);
  const hasTrackPosition = teammate && teammate.racePosition < car.racePosition;
  const stackConflict = doubleStackRisk || (hasTrackPosition && !teammate.finished
    && Math.abs(teammate.gapToLeader - car.gapToLeader) < 4 && teammate.tyreLife <= threshold);
  const reachedWindow = stintAge >= earliest && car.tyreLife <= (cheapStop ? Math.max(58, threshold) : threshold);
  const protectFinish = remainingLaps <= 3 && car.tyreLife > 12 + remainingLaps * 5;
  // Bridge a short gap to real rain on the current set when it has sufficient life.
  const shower = context.weather?.forecast?.find((point) => point.minutesAhead > 0
    && point.minutesAhead <= 5 && point.rainIntensity >= 0.18);
  const lapsToRain = shower ? Math.ceil(shower.minutesAhead * 60 / circuit.referenceLapSeconds) : 0;
  // In marginal rain the second car can hedge by stretching the dry stint.
  const rainGamble = shower && (shower.rainIntensity >= 0.35 || personality.archetype === "OPPORTUNIST"
    || !hasTrackPosition || teammate?.scheduledPitCompound);
  const bridgeToRain = Boolean(rainGamble) && !wetTyreFitted && lapsToRain > 0 && lapsToRain < remainingLaps
    && car.tyreLife > 18 + lapsToRain * 5;
  const response = car.dynamics?.response;
  const cover = response === "Cover" && !blockedExit && car.tyreLife <= 64 && stintAge >= Math.max(8, earliest - 3);
  const extend = response === "Overcut" || response === "Feint";
  const urgentService = car.dynamics?.issue === "Puncture" || car.dynamics?.issue === "Front wing"
    || (car.dynamics?.issue === "Flat spot" && car.tyreLife < 60);
  const routineStop = !weatherTransition && !protectFinish && !bridgeToRain
    && (tyreCritical || (!stackConflict && (cover || (reachedWindow && !extend))));
  const shouldPit = !car.finished && car.incidentStatus !== "RETIRED"
    && context.pitLaneOpen
    && car.pitStatus === "TRACK"
    && compounds.length > 0
    && car.currentLap < circuit.totalLaps
    && (weatherTransitionReady || routineStop || urgentService);

  const wetOptions = compounds.filter((compound) => !DRY_COMPOUNDS.includes(compound));
  const dryOptions = compounds.filter((compound) => DRY_COMPOUNDS.includes(compound));
  const options = wetTarget
    ? wetOptions.filter((compound) => compound === wetTarget || (!wetTyreFitted && wetTarget === "WET"))
    : dryOptions;
  const ranked = options
    .map((compound) => {
      const freshest = Math.max(...usableSets.filter((set) => set.compound === compound).map((set) => set.condition));
      const switchingBonus = wetTarget === compound ? 90 : 0;
      const teammateChoice = teammate?.scheduledPitCompound ?? (teammate && teammate.pitStops > car.pitStops ? teammate.tyreCompound : null);
      const splitBonus = doctrine === "SPLIT_COVERAGE" && teammateChoice === compound ? -8 : 0;
      const attackBonus = doctrine === "ATTACK" && compound === "SOFT" && remainingLaps <= 16 ? 5 : 0;
      const extensionBonus = doctrine === "LONG_STINT" && compound === "HARD" && remainingLaps > 20 ? 5 : 0;
      const reach = projectedStint(compound, doctrine)[1] * freshest / 100;
      const finishBonus = reach >= remainingLaps - 1 ? 6 : 0;
      const repeatPenalty = compound === car.tyreCompound && car.pitStops === 0 ? 24 : 0;
      const dryPersonalityBias = DRY_COMPOUNDS.includes(compound) ? personality.compoundBias[compound as "SOFT" | "MEDIUM" | "HARD"] : 0;
      const paceScore = compoundScore(compound, remainingLaps, wetTarget ? surface.strategicWetness : 0, aggression);
      const teamScore = splitBonus + attackBonus + extensionBonus + dryPersonalityBias;
      const score = paceScore + teamScore + finishBonus + freshest * 0.08 + switchingBonus - repeatPenalty;
      return { compound, score };
    })
    .sort((a, b) => b.score - a.score || a.compound.localeCompare(b.compound));
  const best = ranked[0] ?? null;
  const intent: StrategyIntent = weatherTransition
    ? "WEATHER"
    : extend && !shouldPit ? "OVERCUT"
    : cover && shouldPit ? "UNDERCUT"
    : cheapStop && shouldPit
      ? "CHEAP_STOP"
      : tyreCritical
        ? "TYRE_LIMIT"
        : undercut && shouldPit
          ? "UNDERCUT"
          : personality.overcutBias > personality.undercutBias && overcutWindow && car.tyreLife > threshold + 5
            ? "OVERCUT"
            : car.tyreLife > threshold + 12 ? "EXTEND" : "HOLD";
  const margin = best && ranked[1] ? best.score - ranked[1].score : best ? 12 : 0;
  const modelConfidence = weatherTransition ? Math.max(surface.rainCoverage, surface.wetCoverage) : 0;
  const confidence = Math.max(0.35, Math.min(0.96, 0.52 + margin * 0.018 + (weatherTransition ? 0.16 : 0) + modelConfidence * 0.08 - (doubleStackRisk ? 0.12 : 0)));
  const pitNow = shouldPit && Boolean(best) && (best?.compound !== car.tyreCompound || tyreCritical || urgentService);
  const reason = weatherTransition
    ? `${surface.state} surface calls for ${wetTarget ?? best?.compound ?? "weather tyre"}`
    : urgentService ? `Repair ${car.dynamics?.issue}`
    : cover && shouldPit ? "Cover the rival stop before the new tyres come up to speed"
    : extend && !shouldPit ? "Extend in clear air while the rival works through traffic"
    : bridgeToRain ? `Extend to the rain window in about ${lapsToRain} laps`
    : tyreCritical ? `Tyre life ${Math.round(car.tyreLife)}% is below the safe limit`
    : cheapStop && shouldPit ? `${context.raceControl.replace("_", " ")} reduces pit-loss exposure`
        : undercut && shouldPit ? `Undercut window at ${car.gapToCarAhead.toFixed(2)}s`
          : intent === "OVERCUT" ? `Tyre life supports an overcut extension`
            : intent === "EXTEND" ? `Tyre condition supports a longer stint`
              : `Hold track position and monitor tyre crossover`;
  const targetAge = Math.min(windowEnd, Math.max(earliest,
    Math.round((windowStart + windowEnd) / 2 - (threshold - 43) / 4)));
  const plannedLap = car.currentLap + (bridgeToRain ? lapsToRain : Math.max(1, Math.ceil(targetAge - stintAge)));
  return {
    pitNow,
    compound: pitNow ? best?.compound ?? null : null,
    intent,
    confidence,
    score: best?.score ?? 0,
    reason: `${reason} · ${doctrine.toLowerCase().replace("_", " ")} · ${personality.archetype.toLowerCase()} profile`,
    plannedPitLap: pitNow ? car.currentLap : plannedLap < circuit.totalLaps ? plannedLap : null,
  };
}
