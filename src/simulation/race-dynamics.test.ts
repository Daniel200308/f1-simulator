import { describe, expect, it } from "vitest";
import { createInitialSnapshot, respondToDecision, setTeamOrder, stepSnapshot } from "./engine";
import { advanceDynamics, advanceFault, respondToStop } from "./race-dynamics";
import { character, driveModifier, seasonHistory } from "./driver-character";
import { buildAiStrategyDecision } from "./ai-strategy";
import { createChampionship } from "./championship";
import { calculateRacecraftDecision } from "./racecraft";
import { effectiveSpeed, pitOptions, updateDecision } from "./pitwall-decisions";
import { resolvePitStopExecution } from "./pit-operations";
import { rivalIntel } from "./rival-intelligence";
import { circuitById } from "./track";
import { buildRaceReport } from "./race-report";

function grid(seed = 4242) {
  const race = createInitialSnapshot(seed, "RUNNING", undefined, undefined, undefined, "mclaren");
  race.tick = 10;
  race.elapsedTime = 1;
  const team = race.cars.filter(car => car.teamId === race.playerTeamId);
  const ai = race.cars.filter(car => car.teamId !== race.playerTeamId);
  const car = team[0];
  car.lapDistance = 1200;
  return { race, car, team, ai };
}

describe("Race dynamics", () => {
  it("covers a stop on worn rubber but extends with a full set, subject to traffic", () => {
    const {race, car, ai} = grid();
    const rival = ai[0];
    rival.currentLap = 24;
    rival.tyreCompound = "MEDIUM";
    rival.tyreLife = 40;
    expect(respondToStop(rival, car, race)).toBe("Cover");
    const context = { ...race, trackWetness: 0, weather: undefined, cars: [rival] };
    rival.dynamics!.response = "Cover";
    expect(buildAiStrategyDecision(context, rival)).toMatchObject({ pitNow: true, intent: "UNDERCUT" });
    rival.dynamics!.response = "Overcut";
    expect(buildAiStrategyDecision(context, rival).pitNow).toBe(false);
    rival.tyreLife = 95;
    expect(respondToStop(rival, car, race)).toBe("Overcut");
    rival.tyreLife = 20;
    expect(buildAiStrategyDecision(context, rival).pitNow).toBe(true);
  });

  it("converts pressure and long trains into distinct moods without mutating input", () => {
    const { race, car } = grid();
    car.gapToCarBehind = 0.1;
    const state = () => advanceDynamics(race).cars.find(entry => entry.carId === car.carId)!.dynamics!;
    expect(state().mood).toBe("UNDER PRESSURE");
    expect(Object.keys(character(car))).toHaveLength(8);
    car.dynamics!.blocked = 400;
    expect(state().mood).toBe("FURIOUS");
    expect(car.dynamics!.mood).toBe("FOCUSED");
    expect(advanceDynamics(race)).toEqual(advanceDynamics(race));
  });

  it("opens a VSC call on the control tick, validates the reply, then restores speed", () => {
    const { race, car } = grid();
    car.tyreLife = 53;
    const prompt = updateDecision({ ...race, tick: 11, raceControl: "VSC" }, "GREEN");
    expect(prompt.decision).toMatchObject({ reason: "Neutralisation", opened: 11, expires: 131 });
    expect(effectiveSpeed(prompt, 8)).toBe(1);
    expect(respondToDecision(prompt, car.carId, 10, "Stay out")).toBe(prompt);
    expect(respondToDecision(prompt, car.carId, 11, "Retire")).toBe(prompt);
    const action = pitOptions(prompt, car)[0].compound;
    const reply = respondToDecision(prompt, car.carId, 11, action);
    expect(reply.cars.find(entry => entry.carId === car.carId)?.scheduledPitCompound).toBe(action);
    expect(effectiveSpeed(reply, 8)).toBe(8);
    const expired = updateDecision({ ...prompt, tick: 131 });
    expect(expired.decision).toBeNull();
    expect(expired.cars).toBe(prompt.cars);
    expect(effectiveSpeed(expired, 16)).toBe(16);
  });

  it("resolves a seeded duel into a move, or contact and a debris puncture", () => {
    const duel = (seed: number) => {
      const { race } = grid(seed);
      return advanceDynamics({ ...race, cars: race.cars.slice(0,3).map(car =>
        ({ ...car, currentSpeed: 200, currentLap: 2, gapToCarAhead: 0.08 })) });
    };
    const clean = duel(1).cars[1];
    expect(clean.dynamics?.move).toBeTruthy();
    expect(driveModifier(clean, 0, true)).toBeGreaterThan(1);
    const incident = duel(32202);
    expect(incident.cars.map(car => car.dynamics?.issue)).toEqual(["Floor damage", "Front wing", "Puncture"]);
    expect(incident.events.some(entry => entry.message.includes("debris"))).toBe(true);
    expect(incident.cars[0].dynamics?.rival).toBe(incident.cars[1].carId);
  });

  it("offers reversible mitigation and an explicit retirement, never an automatic DNF on expiry", () => {
    const {race, car} = grid();
    const state = car.dynamics!;
    state.issue = "Gear shift";
    state.severity = 0.35;
    const prompt = updateDecision(race);
    const answer = (action: "Cool" | "Retire") => respondToDecision(prompt, car.carId, race.tick, action)
      .cars.find(entry => entry.carId === car.carId)!;
    expect(answer("Retire").incidentStatus).toBe("RETIRED");
    const cooled = answer("Cool");
    for (let i = 0; i < 90; i++) advanceFault(cooled.dynamics!, cooled);
    expect(cooled.dynamics).toMatchObject({ management: "Race", issue: null, severity: 0 });
    advanceFault(state, car);
    expect(state.severity).toBeGreaterThan(0.35);
    const expired = updateDecision({ ...prompt, tick: 130 });
    const driver = expired.cars.find(c => c.carId === car.carId)!;
    expect(driver.finished).toBe(false);
    expect(updateDecision({ ...expired, tick: 1600 }).decision).toBeNull();
    driver.dynamics!.severity = 0.8;
    expect(updateDecision({ ...expired, tick: 1610 }).decision?.reason).toBe("Mechanical alert");
  });

  it("charges late calls and front-wing work separately, clearing the damage at service", () => {
    const {race, car} = grid();
    car.dynamics!.pitCallAt = 0;
    expect(resolvePitStopExecution(race, car.carId).issue).not.toBe("LATE_TYRES");
    car.dynamics!.pitCallAt = 0.1;
    const late = resolvePitStopExecution(race, car.carId);
    expect(late.issue).toBe("LATE_TYRES");
    car.dynamics!.issue = "Front wing";
    expect(resolvePitStopExecution(race, car.carId).stationarySeconds).toBeGreaterThan(late.stationarySeconds + 4.9);
    car.pitStops++;
    expect(advanceDynamics(race).cars.find(c => c.carId === car.carId)?.dynamics?.issue).toBeNull();
  });

  it("carries distrust and rivalry across rounds but clears transient problems", () => {
    const { race, car, team } = grid();
    Object.assign(car.dynamics!, { trust: 8, orders: 2, rival: team[1].carId, heat: 0.5, issue: "Brake fade" });
    const history = seasonHistory(race, createChampionship());
    const next = createInitialSnapshot(71, "RUNNING", undefined, undefined, undefined, race.playerTeamId,
      undefined, undefined, undefined, history);
    expect(next.cars.find(c => c.carId === car.carId)?.dynamics).toMatchObject({ trust: 13, heat: 0.4, issue: null });
    const refused = setTeamOrder(next, "SWAP_CARS");
    expect(refused.teamOrder.type).toBe("NONE");
    expect(refused.radioMessages[0]).toMatchObject({ source: "DRIVER", carId: car.carId });
  });

  it("keeps intel blind to private telemetry and reservations", () => {
    const {race, car, ai} = grid();
    const rows = rivalIntel(race, car);
    expect(rows).toHaveLength(20);
    for (const rival of ai) Object.assign(rival, { tyreLife: 3, batteryPercent: 1, scheduledPitCompound: "WET" });
    expect(rivalIntel(race, car)).toEqual(rows);
  });

  it("attacks on the final lap but respects neutralisation", () => {
    const { race, ai } = grid();
    const rival = ai[1];
    Object.assign(rival, { currentLap: circuitById(race.circuitId).totalLaps, gapToCarAhead: 1.6, batteryPercent: 65 });
    expect(calculateRacecraftDecision(race, rival.carId).intent).toBe("ATTACK");
    expect(calculateRacecraftDecision({ ...race, raceControl: "VSC" }, rival.carId).intent).toBe("HARVEST");
  });

  it("orders a sub-tick finish and records both drivers' flag calls", () => {
    const {race, team} = grid();
    const circuit = circuitById(race.circuitId);
    const distance = circuit.lengthMeters * circuit.totalLaps;
    const finish = stepSnapshot({ ...race, tick: 50001, elapsedTime: 5000.1, safetyCarDeployments: 1,
      cars: race.cars.map(car => car.teamId === race.playerTeamId
        ? { ...car, totalDistance: distance - (car === team[0] ? 2 : 1), currentSpeed: 220, reactionTime: 0 }
        : { ...car, finished: true, incidentStatus: "RETIRED" as const, currentSpeed: 0 }) });
    const report = buildRaceReport(finish);
    expect(report.completed).toBe(true);
    expect(report.winnerCarId).toBe(team[1].carId);
    expect(report.classification[1].gapToWinnerSeconds).toBeGreaterThan(0);
    expect(report.classification[1].gapToWinnerSeconds).toBeLessThan(0.1);
    expect(report.playerReports.find(c => c.carId === team[1].carId)?.flagRadio).toContain("first win");
    expect(report.playerReports.find(c => c.carId === team[0].carId)?.flagRadio).toContain("First podium");
  });
});
