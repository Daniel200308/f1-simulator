import { describe, expect, it } from "vitest";

import type { RaceCarState } from "@/domain/race";
import { buildAiStrategyDecision, strategyPersonality } from "@/simulation/ai-strategy";
import { createInitialSnapshot } from "@/simulation/engine";

function aiCars(): RaceCarState[] {
  const snapshot = createInitialSnapshot(4_242);
  return snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
}

describe("AI strategy model", () => {
  it("exposes a stable driver strategy personality in every decision trace", () => {
    const cars = aiCars();
    const car = cars[0];
    const first = strategyPersonality(car);
    const second = strategyPersonality(car);
    const decision = buildAiStrategyDecision({ trackWetness: 0, raceControl: "GREEN", pitLaneOpen: true, cars }, car);

    expect(second).toEqual(first);
    expect(["AGGRESSIVE", "BALANCED", "EXTENDER", "OPPORTUNIST"]).toContain(first.archetype);
    expect(decision.reason.toLowerCase()).toContain(first.archetype.toLowerCase());
  });

  it("reacts immediately to a wet-weather crossover using an available wet set", () => {
    const cars = aiCars();
    const car = cars[0];
    const decision = buildAiStrategyDecision({ trackWetness: 0.7, raceControl: "GREEN", pitLaneOpen: true, cars }, car);
    expect(decision.pitNow).toBe(true);
    expect(decision.compound).toBe("WET");
    expect(decision.intent).toBe("WEATHER");
    expect(decision.confidence).toBeGreaterThan(0.6);
  });

  it("never selects a compound with no available tyre set", () => {
    const cars = aiCars();
    const original = cars[0];
    const car: RaceCarState = { ...original, tyreSets: original.tyreSets.map((set) => set.compound === "WET" ? { ...set, status: "USED" as const, condition: 0 } : set) };
    const contextCars = cars.map((candidate) => candidate.carId === car.carId ? car : candidate);
    const decision = buildAiStrategyDecision({ trackWetness: 0.72, raceControl: "GREEN", pitLaneOpen: true, cars: contextCars }, car);
    expect(decision.pitNow).toBe(true);
    expect(decision.compound).toBe("INTERMEDIATE");
  });

  it("uses a VSC to stop earlier than it would under green", () => {
    const cars = aiCars();
    const car: RaceCarState = { ...cars[0], tyreLife: 58, currentLap: 12, gapToCarAhead: 4 };
    const contextCars = cars.map((candidate) => candidate.carId === car.carId ? car : candidate);
    const green = buildAiStrategyDecision({ trackWetness: 0, raceControl: "GREEN", pitLaneOpen: true, cars: contextCars }, car);
    const vsc = buildAiStrategyDecision({ trackWetness: 0, raceControl: "VSC", pitLaneOpen: true, cars: contextCars }, car);
    expect(green.pitNow).toBe(false);
    expect(vsc.pitNow).toBe(true);
    expect(vsc.intent).toBe("CHEAP_STOP");
  });

  it("keeps a fresh strategically selected dry tyre on track during the opening laps", () => {
    const snapshot = createInitialSnapshot(4_242);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const dryTyreCar = cars.find((car) => car.tyreCompound === "SOFT" || car.tyreCompound === "MEDIUM" || car.tyreCompound === "HARD");
    expect(dryTyreCar).toBeDefined();
    const decision = buildAiStrategyDecision({
      trackWetness: 0,
      weather: snapshot.weather,
      raceControl: "GREEN",
      pitLaneOpen: true,
      cars,
    }, dryTyreCar!);

    expect(decision.pitNow).toBe(false);
    expect(decision.compound).toBeNull();
  });

  it("keeps the field out on lap five with healthy slicks, including under neutralisation", () => {
    const cars = aiCars().map((car) => ({ ...car, currentLap: 5, tyreAgeLaps: 4.5, tyreLife: 78 }));
    for (const raceControl of ["GREEN", "SAFETY_CAR", "VSC"] as const) {
      const decisions = cars.map((car) =>
        buildAiStrategyDecision({ seed: 4242, trackWetness: 0, raceControl, pitLaneOpen: true, cars }, car));
      expect(decisions.every((decision) => !decision.pitNow)).toBe(true);
      expect(new Set(decisions.map((decision) => decision.plannedPitLap)).size).toBeGreaterThan(2);
    }
  });

  it("avoids a routine double stack while allowing a critical set to stop", () => {
    const cars = aiCars();
    const driver = { ...cars[0], currentLap: 31, tyreLife: 45 };
    const field = cars.map((car) => car.teamId === driver.teamId && car.carId !== driver.carId
      ? { ...car, scheduledPitCompound: "HARD" as const } : car);
    const input = { trackWetness: 0, raceControl: "VSC" as const, pitLaneOpen: true, cars: field };
    expect(buildAiStrategyDecision(input, driver).pitNow).toBe(false);
    expect(buildAiStrategyDecision(input, { ...driver, tyreLife: 19 }).pitNow).toBe(true);
  });

  it("does not fit an intermediate just because rain is forecast several minutes away", () => {
    const snapshot = createInitialSnapshot(6);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const car = cars[0];
    const weather = {
      ...snapshot.weather,
      condition: "DRY" as const,
      rainIntensity: 0,
      trackWetness: 0,
      forecastRainInMinutes: 6,
      forecast: [
        { minutesAhead: 0, condition: "DRY" as const, rainProbability: 0.01, rainIntensity: 0 },
        { minutesAhead: 2, condition: "DRY" as const, rainProbability: 0.04, rainIntensity: 0 },
        { minutesAhead: 5, condition: "DRY" as const, rainProbability: 0.11, rainIntensity: 0.018 },
        { minutesAhead: 10, condition: "LIGHT_RAIN" as const, rainProbability: 0.33, rainIntensity: 0.12 },
      ],
      surfaceZones: snapshot.weather.surfaceZones?.map((zone) => ({
        ...zone,
        rainIntensity: 0,
        wetness: 0,
        standingWater: 0,
        dryingLine: 1,
      })),
    };
    const decision = buildAiStrategyDecision({ trackWetness: 0, weather, raceControl: "GREEN", pitLaneOpen: true, cars }, car);

    expect(decision.pitNow).toBe(false);
    expect(decision.compound).not.toBe("INTERMEDIATE");
    expect(decision.compound).not.toBe("WET");
  });

  it("produces different rational tyre choices from team strategy profiles", () => {
    const cars = aiCars().map((car) => ({ ...car, currentLap: 40, tyreLife: 34 }));
    const choices = cars.map((car) => buildAiStrategyDecision({ trackWetness: 0, raceControl: "GREEN", pitLaneOpen: true, cars }, car).compound);
    expect(new Set(choices).size).toBeGreaterThan(1);
    expect(choices.every((compound) => compound === "SOFT" || compound === "MEDIUM" || compound === "HARD")).toBe(true);
  });

  it("does not change a decision when hidden rival resource values change", () => {
    const cars = aiCars();
    const car: RaceCarState = { ...cars[0], tyreLife: 42, currentLap: 24, gapToCarAhead: 1.2 };
    const baselineCars = cars.map((candidate) => candidate.carId === car.carId ? car : candidate);
    const hiddenRivalChanges = baselineCars.map((candidate) => candidate.teamId === car.teamId ? candidate : { ...candidate, tyreLife: 1, batteryPercent: 0, fuelRemainingKg: 1, damageLevel: 0.9 });
    const baseline = buildAiStrategyDecision({ trackWetness: 0, raceControl: "GREEN", pitLaneOpen: true, cars: baselineCars }, car);
    const changed = buildAiStrategyDecision({ trackWetness: 0, raceControl: "GREEN", pitLaneOpen: true, cars: hiddenRivalChanges }, car);
    expect(changed).toEqual(baseline);
  });

  it("uses track-wide wet coverage when the car is still on a dry local patch", () => {
    const snapshot = createInitialSnapshot(4_243);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const car = cars[0];
    const weather = {
      ...snapshot.weather,
      condition: "LIGHT_RAIN" as const,
      rainIntensity: 0.34,
      trackWetness: 0.27,
      forecast: [0, 2, 5, 10].map((minutesAhead) => ({
        minutesAhead,
        condition: "LIGHT_RAIN" as const,
        rainProbability: 0.92,
        rainIntensity: 0.34,
      })),
      surfaceZones: snapshot.weather.surfaceZones!.map((zone, index) => index < 32
        ? { ...zone, rainIntensity: 0.38, wetness: 0.36, standingWater: 0.05, dryingLine: 0.08 }
        : { ...zone, rainIntensity: 0, wetness: 0.01, standingWater: 0, dryingLine: 0.95 }),
    };
    const decision = buildAiStrategyDecision({ trackWetness: 0.02, weather, raceControl: "GREEN", pitLaneOpen: true, cars }, car);

    expect(decision.pitNow).toBe(true);
    expect(decision.compound).toBe("INTERMEDIATE");
    expect(decision.intent).toBe("WEATHER");
  });

  it("holds either wet compound in the overlap even after the pit cooldown", () => {
    const cars = aiCars();
    for (const tyreCompound of ["INTERMEDIATE", "WET"] as const) {
      const car = { ...cars[0], tyreCompound, currentLap: 24, pitStops: 2, tyreAgeLaps: 6, tyreLife: 82 };
      for (const trackWetness of [0.49, 0.54, 0.51, 0.50]) {
        expect(buildAiStrategyDecision({ cars, trackWetness, raceControl: "GREEN", pitLaneOpen: true }, car).pitNow).toBe(false);
      }
    }
  });

  it("calls slicks directly on the drying circuit, including after a recent wet stop", () => {
    const grid = createInitialSnapshot(4242);
    const weather = {
      ...grid.weather, trackWetness: 0.09, rainIntensity: 0,
      surfaceZones: grid.weather.surfaceZones!.map((zone, i) => ({
        ...zone, wetness: [0.15, 0.10, 0.01][i % 3], standingWater: 0, rainIntensity: 0, dryingLine: 0.2,
      })),
    };
    for (const tyreCompound of ["WET", "INTERMEDIATE"] as const) {
      const car = { ...grid.cars[0], currentLap: 35, pitStops: 2, tyreAgeLaps: 0.5, tyreLife: 93, tyreCompound };
      const decision = buildAiStrategyDecision({ cars: grid.cars, weather, trackWetness: 0.15, raceControl: "GREEN", pitLaneOpen: true }, car);
      expect(decision.pitNow).toBe(true);
      expect(["SOFT", "MEDIUM", "HARD"]).toContain(decision.compound);
    }
  });

  it("moves to intermediates from sustained rain before the surface is fully saturated", () => {
    const snapshot = createInitialSnapshot(4_245);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const car = cars[0];
    const weather = {
      ...snapshot.weather,
      condition: "LIGHT_RAIN" as const,
      rainIntensity: 0.4,
      trackWetness: 0.03,
      surfaceZones: snapshot.weather.surfaceZones!.map((zone) => ({
        ...zone,
        rainIntensity: 0.4,
        wetness: 0.02,
        standingWater: 0,
        dryingLine: 0.5,
      })),
    };
    const decision = buildAiStrategyDecision({ trackWetness: 0.03, weather, raceControl: "GREEN", pitLaneOpen: true, cars }, car);

    expect(decision.pitNow).toBe(true);
    expect(decision.compound).toBe("INTERMEDIATE");
    expect(decision.intent).toBe("WEATHER");
  });

  it("moves to wets when heavy rain covers the circuit", () => {
    const snapshot = createInitialSnapshot(4_246);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const car = cars[0];
    const weather = {
      ...snapshot.weather,
      condition: "HEAVY_RAIN" as const,
      rainIntensity: 0.6,
      trackWetness: 0.08,
      surfaceZones: snapshot.weather.surfaceZones!.map((zone) => ({
        ...zone,
        rainIntensity: 0.6,
        wetness: 0.08,
        standingWater: 0.02,
        dryingLine: 0.2,
      })),
    };
    const decision = buildAiStrategyDecision({ trackWetness: 0.08, weather, raceControl: "GREEN", pitLaneOpen: true, cars }, car);

    expect(decision.pitNow).toBe(true);
    expect(decision.compound).toBe("WET");
    expect(decision.intent).toBe("WEATHER");
  });

  it("does not delay a wet crossover after an earlier stop when heavy rain is widespread", () => {
    const snapshot = createInitialSnapshot(4_247);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const car = { ...cars[0], pitStops: 1, tyreAgeLaps: 0 };
    const contextCars = cars.map((candidate) => candidate.carId === car.carId ? car : candidate);
    const weather = {
      ...snapshot.weather,
      condition: "HEAVY_RAIN" as const,
      rainIntensity: 0.5,
      trackWetness: 0.05,
      surfaceZones: snapshot.weather.surfaceZones!.map((zone) => ({
        ...zone,
        rainIntensity: 0.55,
        wetness: 0.08,
        standingWater: 0,
        dryingLine: 0.25,
      })),
    };
    const decision = buildAiStrategyDecision({ trackWetness: 0.05, weather, raceControl: "GREEN", pitLaneOpen: true, cars: contextCars }, car);

    expect(decision.pitNow).toBe(true);
    expect(decision.compound).toBe("WET");
  });

  it("stays on slicks for a short isolated shower covering only one sector fragment", () => {
    const snapshot = createInitialSnapshot(4_244);
    const cars = snapshot.cars.filter((car) => car.teamId !== snapshot.playerTeamId);
    const car = cars[0];
    const weather = {
      ...snapshot.weather,
      condition: "LIGHT_RAIN" as const,
      rainIntensity: 0.08,
      trackWetness: 0.03,
      forecast: [
        { minutesAhead: 0, condition: "LIGHT_RAIN" as const, rainProbability: 0.5, rainIntensity: 0.12 },
        { minutesAhead: 2, condition: "DRY" as const, rainProbability: 0.1, rainIntensity: 0 },
        { minutesAhead: 5, condition: "DRY" as const, rainProbability: 0, rainIntensity: 0 },
      ],
      surfaceZones: snapshot.weather.surfaceZones!.map((zone, index) => index < 5
        ? { ...zone, rainIntensity: 0.2, wetness: 0.28, standingWater: 0.02, dryingLine: 0.22 }
        : zone),
    };
    const decision = buildAiStrategyDecision({ trackWetness: 0.02, weather, raceControl: "GREEN", pitLaneOpen: true, cars }, car);

    expect(decision.pitNow).toBe(false);
    expect(decision.compound).toBeNull();
  });
});
