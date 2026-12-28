export const MOODS = ["FOCUSED", "CONFIDENT", "FRUSTRATED", "UNDER PRESSURE", "FURIOUS", "IN THE ZONE"] as const;
export const FAULTS = ["Power loss", "Gear shift", "Brake fade", "ERS recovery", "Cooling leak", "Floor damage", "Steering pull", "Flat spot", "Puncture", "Front wing"] as const;
export const MOVES = ["Outside", "Divebomb", "Switchback", "Slipstream", "Three wide", "Counterattack", "Late braking", "Battery pass"] as const;
export const RESPONSES = ["Cover", "Overcut", "Shield", "Feint", "None"] as const;
export const DECISIONS = ["Neutralisation", "Rival boxed", "Weather crossover", "Mechanical alert", "Tyre limit"] as const;
export const MANAGEMENT = ["Race", "Limit power", "Cool"] as const;
export type Management = typeof MANAGEMENT[number];
export type Fault = typeof FAULTS[number];
export interface DriverHistory {
  trust: number;
  orders: number;
  rival: string | null;
  heat: number;
  points: number;
  wins: number;
  podiums: number;
}
export type SeasonHistory = Readonly<Record<string, DriverHistory>>;
export interface DriverDynamics extends DriverHistory {
  mood: typeof MOODS[number];
  blocked: number;
  momentum: number;
  response: typeof RESPONSES[number];
  responseUntil: number;
  opponent: string | null;
  move: typeof MOVES[number] | null;
  moveUntil: number;
  nextAttempt: number;
  lastCall: number;
  issue: Fault | null;
  severity: number;
  alertedSeverity?: number;
  management: Management;
  lastService: number;
  lapSample: number;
  previousLap: number | null;
  previousTime: number | null;
  pitCallAt: number | null;
}
export interface RaceDecision {
  carId: string;
  reason: typeof DECISIONS[number];
  opened: number;
  expires: number;
}
