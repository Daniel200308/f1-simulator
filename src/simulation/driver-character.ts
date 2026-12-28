import type { RaceCarState, RaceSnapshot } from "@/domain/race";
import type { DriverDynamics, DriverHistory, SeasonHistory } from "@/domain/race-dynamics";
import { DRIVERS } from "@/fixtures/grid";
import { hashNoise } from "./random";
import { driverStandings, type ChampionshipState } from "./championship";

const profiles = new Map(DRIVERS.map(driver => {
  const trait = (stream: number) => 0.2 + hashNoise(driver.number, 82400 + stream, 0) * 0.7;
  return [driver.id, {
    aggression: driver.risk / 20 + trait(1) / 2,
    judgement: trait(2), patience: trait(3), preservation: trait(4),
    rain: trait(5), defence: trait(6), composure: trait(7), loyalty: trait(8),
  }];
}));

export function character(car: RaceCarState) {
  return profiles.get(car.driverId) ?? profiles.get(DRIVERS[0].id)!;
}

export function initialDynamics(history?: DriverHistory): DriverDynamics {
  return {
    trust: 75, orders: 0, rival: null, heat: 0, wins: 0, podiums: 0, points: 0, ...history,
    mood: "FOCUSED", blocked: 0, momentum: 0, response: "None", responseUntil: 0,
    opponent: null, move: null, moveUntil: 0, nextAttempt: 0, lastCall: -120,
    issue: null, management: "Race", severity: 0, lastService: 0, pitCallAt: null,
    lapSample: 1, previousLap: null, previousTime: null,
  };
}

export function seasonHistory(snapshot: RaceSnapshot, season: ChampionshipState): SeasonHistory {
  const standings = driverStandings(season);
  return Object.fromEntries(snapshot.cars.map(car => {
    const { trust, orders, rival, heat } = car.dynamics ?? initialDynamics();
    const standing = standings.find(entry => entry.driverId === car.driverId);
    const finishes = season.roundResults.flatMap(round => round.classification.filter(entry =>
      entry.driverId === car.driverId && entry.status.type === "FINISHED"));
    return [car.carId, {
      trust: Math.min(90, trust + 5), orders, rival, heat: heat * 0.8, points: standing?.points ?? 0,
      wins: finishes.filter(entry => entry.position === 1).length,
      podiums: finishes.filter(entry => entry.position <= 3).length,
    }];
  }));
}

export function orderRefused(car: RaceCarState): boolean {
  const state = car.dynamics;
  return !!state && state.orders > 0 && state.trust + 30 * character(car).loyalty < 55;
}

export function driveModifier(car: RaceCarState, water: number, straight: boolean): number {
  const state = car.dynamics;
  if (!state) return 1;
  const traits = character(car);
  const form = state.mood === "IN THE ZONE" ? 0.004 : state.mood === "CONFIDENT" ? 0.002
    : state.mood === "UNDER PRESSURE" ? -0.003 * (1 - traits.composure) : 0;
  const attack = state.move === null ? 0 : state.move === "Divebomb" ? 0.021
    : state.move === "Switchback" ? 0.016 : state.move === "Outside" ? 0.011 : 0.013;
  const saving = state.management === "Cool" ? 0.013 : state.management === "Limit power" ? 0.005 : 0;
  const faultCost = state.issue === "Puncture" ? 0.38 : state.issue === "Front wing" || state.issue === "Floor damage"
    ? (straight ? 0.004 : 0.052) : state.issue === "Gear shift" || state.issue === "Power loss"
      ? (straight ? 0.047 : 0.008) : 0.023;
  return 1 + form + attack + (traits.rain - 0.55) * water * 0.016 - saving - state.severity * faultCost;
}
