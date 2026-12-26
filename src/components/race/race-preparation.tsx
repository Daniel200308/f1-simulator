"use client";

import { CarNumber } from "./car-number";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Check, ChevronRight, Cloud, CloudRain, Flag, ListOrdered, Route, Sun, Umbrella } from "lucide-react";

import type { CircuitDefinition, TyreSetState, WeatherCondition } from "@/domain/race";
import { DRIVER_BY_ID, playerCarIdsFor, TEAM_BY_ID } from "@/fixtures/grid";
import { buildRaceStrategyPlans, type RaceStrategyPlan, type RaceStrategyPlanId } from "@/simulation/race-strategy-plans";
import { applyGridPenaltyToCars } from "@/simulation/reliability";
import { buildRaceStartingTyrePlan } from "@/simulation/starting-tyre-strategy";
import { circuitById } from "@/simulation/track";
import { chooseRaceStartTyreSet, raceStartTyreInventory, raceStartTyreSetsFor, TYRE_COMPOUND_ORDER, type RaceStartTyreSelection } from "@/simulation/tyre-allocation";
import { createSpatialWeather, raceForecast } from "@/simulation/weather";
import type { WeekendState } from "@/simulation/weekend";
import { toTrackWorld } from "./track-viewport";
import { TyreBadge } from "./tyre-badge";
import styles from "./race-preparation.module.css";

export type RaceBriefing = Record<string, { selection: RaceStartTyreSelection; plan: RaceStrategyPlan }>;
type Forecast = ReturnType<typeof raceForecast>;
type Props = {
  state: WeekendState;
  gridPenalty: number;
  onSelectSet: (carId: string, id: string) => void;
  onStart: (briefing: RaceBriefing) => void;
  utilities: ReactNode;
};

const pages = [
  { label: "Strategy", icon: Route },
  { label: "Weather", icon: CloudRain },
  { label: "Starting grid", icon: ListOrdered },
] as const;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const colour = (value: number) => `#${value.toString(16).padStart(6, "0")}`;
const isRain = (point: Forecast[number]) => point.condition === "LIGHT_RAIN" || point.condition === "HEAVY_RAIN";
const label = (condition: WeatherCondition) => condition.replaceAll("_", " ");

function WeatherIcon({ condition }: { condition: WeatherCondition }) {
  const Icon = condition === "DRY" ? Sun : condition === "CLOUDY" ? Cloud : CloudRain;
  return <Icon aria-hidden size={26} strokeWidth={1.7} />;
}

export function CircuitTrace({ circuit }: { circuit: CircuitDefinition }) {
  const points = circuit.points.map(toTrackWorld);
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return <svg aria-hidden viewBox={[x, y, Math.max(...xs) - x, Math.max(...ys) - y].join(" ")}>
    <polygon points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
  </svg>;
}

export function StintTrack({ plan }: { plan: RaceStrategyPlan }) {
  return <span className={styles.stints}>
    {plan.stints.map((stint) => (
      <span key={stint.startLap} data-compound={stint.compound} style={{ flexGrow: stint.endLap - stint.startLap + 1 }}
        title={`${stint.compound} · L${stint.startLap}–${stint.endLap} · ${stint.projectedLifeAtEnd}% projected life at end`}>
        <b>{stint.compound[0]}</b> L{stint.startLap}–{stint.endLap}
      </span>
    ))}
  </span>;
}

function DriverPlan({ carId, position, state, selection, plan, options, onSelectSet, onPlan }: RaceBriefing[string] & {
  carId: string;
  position: number;
  state: WeekendState;
  options: readonly RaceStrategyPlan[];
  onSelectSet: Props["onSelectSet"];
  onPlan: (id: RaceStrategyPlanId) => void;
}) {
  const driver = DRIVER_BY_ID.get(carId)!;
  const sets = raceStartTyreSetsFor(carId, selection.compound, state.tyreInventory);
  return <section className={styles.driver} aria-label={`${driver.name} race strategy`}>
    <header>
      <strong>P{position}</strong>
      <h2>{driver.name}</h2>
      <CarNumber number={driver.number} />
    </header>
    <div className={styles.picker}>
      <div className={styles.caption}>Starting tyre <b>{selection.compound} · SET {selection.setNumber} · {selection.condition}%</b></div>
      <div role="group" aria-label={`${driver.shortName} compound`} className={styles.compounds}>
        {TYRE_COMPOUND_ORDER.map((compound) => {
          const available = raceStartTyreSetsFor(carId, compound, state.tyreInventory);
          return <button key={compound} aria-pressed={selection.compound === compound} disabled={!available.length}
            aria-label={`${driver.shortName} start on ${compound}, ${available.length} sets`}
            onClick={() => onSelectSet(carId, available[0].id)} type="button">
            <TyreBadge size="small" compound={compound} />{compound === "INTERMEDIATE" ? "INTER" : compound}
          </button>;
        })}
      </div>
      <div role="group" aria-label={`${driver.shortName} starting tyre set`} className={styles.sets}>
        {sets.map((set) => (
          <button key={set.id} aria-pressed={selection.id === set.id} data-start-set-choice="true" data-set-id={set.id}
            aria-label={`${driver.shortName} start on ${set.compound} set ${set.setNumber}, ${set.condition} percent life, ${set.lapsUsed} laps used`}
            onClick={() => onSelectSet(carId, set.id)} type="button">
            <span>#{set.setNumber} <b>{set.condition}%</b></span>
            <small>{set.lapsUsed ? `${set.lapsUsed}L USED` : "NEW"}</small>
          </button>
        ))}
      </div>
    </div>
    <div className={styles.caption}>Race plan <span>EST. DELTA VS A</span></div>
    <div className={styles.plans} role="group" aria-label={`${driver.shortName} race strategy plans`}>
      {options.map((option) => (
        <button key={option.id} aria-pressed={plan.id === option.id} type="button" onClick={() => onPlan(option.id)}>
          <span className={styles.planName}>
            <i>{plan.id === option.id && <Check aria-hidden size={13} strokeWidth={3} />}</i>
            Plan {option.id}
            <small>{option.stopCount} STOP{option.stopCount === 1 ? "" : "S"}</small>
          </span>
          <StintTrack plan={option} />
          <span className={styles.delta}>
            <b>{option.recommended ? "BEST EST." : `+${option.projectedDeltaSeconds.toFixed(1)}s`}</b>
            <small data-risk={option.risk}>{option.risk} RISK</small>
          </span>
        </button>
      ))}
    </div>
    <div className={styles.rationale} aria-live="polite">
      <strong>{plan.name}</strong>
      <b>{plan.stints.filter((s) => s.pitAtEnd).map((s) => `BOX L${s.endLap}`).join("  /  ")}</b>
      <p>{plan.rationale}</p>
    </div>
  </section>;
}

function Outlook({ forecast, briefing }: { forecast: Forecast; briefing: RaceBriefing }) {
  const [cursor, setCursor] = useState(() => forecast.find(isRain)?.completedLaps ?? 0);
  const finish = forecast.length - 1;
  const point = forecast[cursor];
  const reading = `${cursor === 0 ? "START" : `L${cursor}`} · +${Math.round(point.minutesAhead)} min · ${label(point.condition)} · ${percent(point.rainIntensity)}`;
  return <section className={styles.outlook} aria-label="Race weather forecast">
    <header>
      <div><h2>Rain intensity</h2>Estimated lap times · {Math.round(forecast[finish].minutesAhead)} min to finish</div>
      <strong><WeatherIcon condition={point.condition} />{reading}</strong>
    </header>
    <div className={styles.plot}>
      <div className={styles.axis}><span>100%</span><span>50%</span><span>0%</span></div>
      <div className={styles.chart}>
        {forecast.map((sample) => <i key={sample.completedLaps} style={{ height: percent(sample.rainIntensity) }} data-selected={sample === point} />)}
        <span style={{ left: `${(cursor + 0.5) / forecast.length * 100}%` }} />
        <input aria-label="Inspect forecast at end of lap" aria-valuetext={reading} type="range" min={0} max={finish} value={cursor} onChange={(e) => setCursor(Number(e.target.value))} />
      </div>
    </div>
    <div className={styles.ticks}>{[0, .25, .5, .75, 1].map((fraction) => {
      const sample = forecast[Math.round(fraction * finish)];
      return <button key={fraction} onClick={() => setCursor(sample.completedLaps)} type="button">
        {fraction === 0 ? "START" : `L${sample.completedLaps}`}<small>+{Math.round(sample.minutesAhead)} min</small>
      </button>;
    })}</div>
    {Object.entries(briefing).map(([id, { plan }]) => (
      <div className={styles.overlay} key={id}>
        <b>{DRIVER_BY_ID.get(id)?.shortName}</b><StintTrack plan={plan} />
      </div>
    ))}
    <p><Umbrella size={18} aria-hidden />{forecast.some(isRain)
      ? "Rain expected. Check sector wetness before switching to intermediates or wets."
      : "No significant rain forecast. Monitor the live radar for changes."} Pit laps are targets. You call each stop.</p>
  </section>;
}

export function RacePreparation({ state, gridPenalty, onSelectSet, onStart, utilities }: Props) {
  const [page, setPage] = useState<(typeof pages)[number]["label"]>("Strategy");
  const [chosen, setChosen] = useState<Record<string, RaceStrategyPlanId>>({});
  const cars = playerCarIdsFor(state.playerTeamId);
  const team = TEAM_BY_ID.get(state.playerTeamId)!;
  const circuit = circuitById(state.circuitId);
  const weather = useMemo(() => createSpatialWeather(state.seed, 0, { trackLengthMeters: circuit.lengthMeters }), [state.seed, circuit]);
  const forecast = useMemo(() => raceForecast(state.seed, circuit), [state.seed, circuit]);
  const rain = forecast.find(isRain);
  const gridOrder = applyGridPenaltyToCars(state.gridOrder, cars, gridPenalty);
  const grid = buildRaceStartingTyrePlan({ seed: state.seed, gridOrder, tyreUsage: state.tyreUsage, weather });
  const drivers = cars.map((carId) => {
    const sets = raceStartTyreInventory(carId, state.tyreInventory);
    const selection = sets.find((set) => set.status === "RESERVED")
      ?? chooseRaceStartTyreSet(carId, grid[carId].compound, state.tyreInventory);
    const tyreSets: TyreSetState[] = sets.filter((set) => set.status !== "UNAVAILABLE").map((set) => ({
      ...set, status: set.id === selection.id ? "FITTED" : set.freshness === "USED" ? "USED" : "AVAILABLE",
    }));
    const options = buildRaceStrategyPlans({
      currentLap: 1, totalLaps: circuit.totalLaps, tyreCompound: selection.compound,
      tyreLife: selection.condition, tyreAgeLaps: selection.lapsUsed, tyreSets, weather, raceControl: "GREEN",
    });
    return { carId, selection, options, plan: options.find((plan) => plan.id === chosen[carId]) ?? options[0] };
  });
  const briefing: RaceBriefing = Object.fromEntries(drivers.map(({ carId, selection, plan }) => [carId, { selection, plan }]));
  const compoundFor = (id: string) => briefing[id]?.selection.compound ?? grid[id].compound;
  return <div data-weekend-session="RACE" className={styles.screen} style={{ "--team": colour(team.primaryColor) } as CSSProperties}>
    <header className={styles.masthead}>
      <CircuitTrace circuit={circuit} />
      <div><small>{team.name} / {circuit.shortName} · {circuit.totalLaps} LAPS</small><h1>Race preparation</h1></div>
      <nav aria-label="Race preparation">{pages.map(({ label, icon: Icon }) => (
        <button key={label} type="button" aria-pressed={page === label} onClick={() => setPage(label)}>
          <Icon size={17} aria-hidden />{label}
        </button>
      ))}</nav>
    </header>
    <div className={styles.body} key={page}>
      <button className={styles.weather} disabled={page === "Weather"} aria-label={page === "Weather" ? undefined : "View full race forecast"} onClick={() => setPage("Weather")} type="button">
        <WeatherIcon condition={forecast[0].condition} />
        <span>At start<b>{label(forecast[0].condition)}</b></span>
        <span>Track<b>{weather.trackTemperature.toFixed(1)}°C</b></span>
        <span>Air<b>{weather.airTemperature.toFixed(1)}°C</b></span>
        <span>Wetness<b>{percent(weather.trackWetness)}</b></span>
        <span className={styles.trend}>Race forecast<b>{rain ? rain.completedLaps === 0 ? "Rain at start" : `Rain near L${rain.completedLaps}` : "No rain expected"}</b></span>
        <span className={styles.spark} aria-hidden>{forecast.map((p) => <i key={p.completedLaps} style={{ height: percent(p.rainIntensity) }} />)}</span>
        <span>Peak rain<b>{percent(Math.max(...forecast.map((p) => p.rainIntensity)))}</b></span>
        {page !== "Weather" && <ChevronRight aria-hidden size={18} />}
      </button>
      {page === "Strategy" && <div className={styles.pair}>{drivers.map((driver) => (
        <DriverPlan key={driver.carId} {...driver} state={state} position={gridOrder.indexOf(driver.carId) + 1}
          onPlan={(id) => setChosen({ ...chosen, [driver.carId]: id })}
          onSelectSet={(carId, id) => {
            if (driver.selection.id === id) return;
            setChosen({ ...chosen, [carId]: "A" });
            onSelectSet(carId, id);
          }} />
      ))}</div>}
      {page === "Weather" && <Outlook forecast={forecast} briefing={briefing} />}
      {page === "Starting grid" && <section className={styles.grid}>
        <header><h2>Starting grid</h2>{gridPenalty > 0 && <b>{gridPenalty}-place penalty applied</b>}
          {TYRE_COMPOUND_ORDER.map((compound) => <span key={compound}><TyreBadge size="small" compound={compound} />{gridOrder.filter((id) => compoundFor(id) === compound).length}</span>)}
        </header>
        <ol>{gridOrder.map((id, index) => {
          const driver = DRIVER_BY_ID.get(id)!;
          const entrant = TEAM_BY_ID.get(driver.teamId)!;
          return <li key={id} data-player={cars.includes(id)}>
            <b>P{index + 1}</b><i style={{ backgroundColor: colour(entrant.primaryColor) }} />
            <strong>{driver.name}</strong><span>{entrant.name}</span><TyreBadge compound={compoundFor(id)} size="small" />
          </li>;
        })}</ol>
      </section>}
    </div>
    <footer className={styles.footer}>
      {utilities}
      <div>{drivers.map(({ carId, selection, plan }) => <span key={carId}>
        <TyreBadge size="small" compound={selection.compound} />{DRIVER_BY_ID.get(carId)?.shortName} · Plan {plan.id}
      </span>)}</div>
      <button type="button" onClick={() => onStart(briefing)}><Flag size={18} aria-hidden />Start race <ArrowRight size={20} aria-hidden /></button>
    </footer>
  </div>;
}
