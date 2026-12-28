"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { RaceIntel } from "./race-intelligence";
import { Radar, ArrowRight, CloudRain, Compass, Pause, Play, Route, X } from "lucide-react";

import type { RaceCarState, RaceSnapshot, TyreCompound } from "@/domain/race";
import { DRIVER_BY_ID, playerCarIdsFor, TEAM_BY_ID } from "@/fixtures/grid";
import { calculateStrategyIntelligence, type StrategyScenario } from "@/simulation/strategy-intelligence";
import { buildRaceStrategyPlans, type RacePitTarget, type RaceStrategyPlan } from "@/simulation/race-strategy-plans";
import { circuitById } from "@/simulation/track";
import { raceForecast, summarizeWeatherSectors } from "@/simulation/weather";
import { StintTrack } from "./race-preparation";
import { TyreBadge } from "./tyre-badge";
import styles from "./strategy-intelligence-panel.module.css";

export interface StrategyIntelligencePanelProps {
  initialPage: "Weather" | "Decision";
  snapshot: RaceSnapshot;
  car: RaceCarState;
  paused: boolean;
  pitTarget?: RacePitTarget;
  onPlayback: () => void;
  onSelectCar: (id: string) => void;
  onSetPlan: (plan: RaceStrategyPlan) => void;
  onBox: (compound: TyreCompound) => void;
  onStayOut: () => void;
  onClose: () => void;
}

const pages = [
  { label: "Decision", icon: Compass },
  { label: "Tyre plans", icon: Route },
  { label: "Weather", icon: CloudRain },
  { label: "Intel", icon: Radar },
] as const;

const percent = (value: number) => Math.round(value * 100) + "%";
const condition = (value: string) => value.replaceAll("_", " ").toLowerCase();

function useRaceForecast(snapshot: RaceSnapshot, car: RaceCarState) {
  const circuit = circuitById(snapshot.circuitId);
  const laps = Math.max(1, circuit.totalLaps - car.currentLap + 1);
  // Sample the radar at ten-second intervals, accounting for the part of this lap already driven.
  const now = Math.floor(snapshot.elapsedTime / 10) * 10;
  const progress = Math.floor(10 * car.lapDistance / circuit.lengthMeters) / 10;
  const forecast = useMemo(() => raceForecast(snapshot.seed, {
    totalLaps: laps, lengthMeters: circuit.lengthMeters, referenceLapSeconds: circuit.referenceLapSeconds,
  }, now, progress), [snapshot.seed, now, progress, laps, circuit]);
  const { weather } = snapshot;
  const current = {
    ...forecast[0],
    condition: weather.condition,
    rainIntensity: weather.rainIntensity,
    sectorRain: summarizeWeatherSectors(weather).map((sector) => sector.rainIntensity),
  };
  return [current, ...forecast.slice(1)];
}

function RaceOutlook({ snapshot, car, advice, forecast }: Pick<StrategyIntelligencePanelProps, "snapshot" | "car"> & {
  advice: string;
  forecast: ReturnType<typeof raceForecast>;
}) {
  const { weather } = snapshot;
  const laps = forecast.length - 1;
  const [offset, setOffset] = useState<number | null>(null);
  const firstRain = forecast.find((point) => point.condition.endsWith("RAIN"));
  const selected = forecast[Math.min(laps, offset ?? firstRain?.completedLaps ?? 0)];
  const lapLabel = (point: typeof selected) => point.completedLaps === 0 ? "Now" : "L" + (car.currentLap + point.completedLaps - 1);
  return <div className={styles.weather}>
    <div className={styles.stats}>
      <span>Now<b>{condition(weather.condition)}</b></span>
      <span>Track / Air<b>{weather.trackTemperature.toFixed(1)}° / {weather.airTemperature.toFixed(1)}°</b></span>
      <span>Surface water<b>{percent(weather.trackWetness)}</b></span>
      <span>Rain expected<b>{firstRain ? lapLabel(firstRain) : "None"}</b></span>
    </div>
    <section className={styles.forecast}>
      <header><h3>Rain intensity</h3>
        <strong>{lapLabel(selected)} · +{Math.round(selected.minutesAhead)} min · {condition(selected.condition)} · {percent(selected.rainIntensity)}</strong>
      </header>
      <div className={styles.plot}>
        <div><span>100%</span><span>50%</span><span>0%</span></div>
        <div className={styles.bars}>
          {forecast.map((point) => <i key={point.completedLaps} data-active={point === selected} style={{ height: percent(point.rainIntensity) }} />)}
          <input aria-label="Inspect remaining race forecast" type="range" min={0} max={laps} value={selected.completedLaps}
            aria-valuetext={lapLabel(selected) + ", " + percent(selected.rainIntensity) + " rain"}
            onChange={(event) => setOffset(Number(event.target.value))} />
        </div>
      </div>
      <div className={styles.ticks}>
        {forecast.filter((point) => point.completedLaps % Math.ceil(laps / 4) === 0 || point.completedLaps === laps).map((point) =>
          <button type="button" key={point.completedLaps} onClick={() => setOffset(point.completedLaps)}>{lapLabel(point)}</button>)}
      </div>
      <small>Estimated lap ends at reference pace · Updated every 10 race seconds</small>
    </section>
    <div className={styles.sectors}>{summarizeWeatherSectors(weather).map((sector) => {
      const rain = selected.sectorRain[sector.sector - 1];
      return <div key={sector.sector}>
        <b>S{sector.sector} · {lapLabel(selected)}</b> <strong>{percent(rain)} rain</strong>
        <i><b style={{ width: percent(rain) }} /></i>
        <small>Now · {selected.completedLaps > 0 && `${percent(sector.rainIntensity)} rain · `}{percent(sector.wetness)} wet</small>
      </div>;
    })}</div>
    <p className={styles.hint}><CloudRain size={18} />{advice}</p>
  </div>;
}

export function StrategyIntelligencePanel({
  initialPage, snapshot, car, paused, pitTarget, onPlayback, onSelectCar, onSetPlan, onBox, onStayOut, onClose,
}: StrategyIntelligencePanelProps) {
  const [page, setPage] = useState<(typeof pages)[number]["label"]>(initialPage);
  const [selectedCall, setSelectedCall] = useState<StrategyScenario["id"] | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const driver = DRIVER_BY_ID.get(car.driverId);
  const team = TEAM_BY_ID.get(car.teamId);
  const circuit = circuitById(snapshot.circuitId);
  const forecast = useRaceForecast(snapshot, car);
  const rain = forecast.find((point) => point.condition.endsWith("RAIN"));
  const assessment = useMemo(() => calculateStrategyIntelligence({
    raceControl: snapshot.raceControl,
    pitLaneOpen: snapshot.pitLaneOpen,
    weather: snapshot.weather,
    cars: snapshot.cars,
    elapsedTime: snapshot.elapsedTime,
    circuitId: circuit.id,
    totalLaps: circuit.totalLaps,
  }, car.carId), [car.carId, circuit.id, circuit.totalLaps, snapshot.cars, snapshot.elapsedTime, snapshot.pitLaneOpen, snapshot.raceControl, snapshot.weather]);
  const recommended = assessment.scenarios.find((scenario) => scenario.recommended)!;
  const { pitLoss, rejoin, doubleStack, crossover } = assessment.liveStrategy;
  const possible = assessment.scenarios.filter((scenario) => scenario.feasible);
  const call = possible.find((scenario) => scenario.id === selectedCall) ?? recommended;
  const stop = call.id === "BOX_NOW" || call.id === "UNDERCUT";
  const earlyStop = assessment.scenarios.find((scenario) => scenario.prematureDryStop && scenario.id === "BOX_NOW")?.reasons[0];
  const pitOpen = snapshot.pitLaneOpen && car.pitStatus === "TRACK";
  const target = assessment.liveStrategy.battle.targetCarId;
  const explain = (message: string) => target ? message.replace(target, DRIVER_BY_ID.get(target)?.shortName ?? target) : message;
  const pending = car.scheduledPitCompound;
  const remaining = Math.max(1, circuit.totalLaps - car.currentLap + 1);
  const racePlans = useMemo(() => buildRaceStrategyPlans({
    currentLap: car.currentLap,
    totalLaps: circuit.totalLaps,
    tyreCompound: car.tyreCompound,
    tyreLife: car.tyreLife,
    tyreAgeLaps: car.tyreAgeLaps,
    tyreSets: car.tyreSets,
    weather: snapshot.weather,
    raceControl: snapshot.raceControl,
  }), [car.currentLap, car.tyreAgeLaps, car.tyreCompound, car.tyreLife, car.tyreSets, circuit.totalLaps, snapshot.raceControl, snapshot.weather]);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => previousFocus?.focus();
  }, []);

  const executeScenario = (scenario: StrategyScenario) => {
    if (!scenario.feasible || car.pitStatus !== "TRACK") return;
    if (scenario.id === "BOX_NOW" || scenario.id === "UNDERCUT") onBox(scenario.compound);
    else onStayOut();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), summary, [href], [tabindex]:not([tabindex='-1'])") ?? [])];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className={styles.panel} role="dialog" aria-modal="true" aria-labelledby="strategy-title" onKeyDown={handleKeyDown}>
        <header className={styles.heading}>
          <div><small>{team?.name} / {circuit.shortName} · LAP {car.currentLap}/{circuit.totalLaps}</small>
            <h2 id="strategy-title">Race strategy</h2></div>
          <div className={styles.switcher}>
            {playerCarIdsFor(snapshot.playerTeamId).map((id) => {
              const entry = snapshot.cars.find((candidate) => candidate.carId === id);
              return <button key={id} aria-pressed={id === car.carId} disabled={!entry || entry.finished || entry.incidentStatus === "RETIRED"}
                onClick={() => { setSelectedCall(null); onSelectCar(id); }} type="button">
                {DRIVER_BY_ID.get(id)?.shortName} · P{entry?.racePosition}
              </button>;
            })}
          </div>
          <button onClick={onPlayback} aria-label={paused ? "Resume race" : "Pause race"} type="button">
            {paused ? <Play size={16} /> : <Pause size={16} />}{paused ? "Resume" : "Pause"}
          </button>
          <button ref={closeRef} onClick={onClose} aria-label="Close strategy intelligence" type="button"><X size={19} /></button>
        </header>
        <nav aria-label="Strategy views">
          {pages.map(({label, icon: Icon}) => <button key={label} aria-pressed={page === label} onClick={() => setPage(label)} type="button"><Icon size={16} />{label}</button>)}
          <span>{snapshot.raceControl.replaceAll("_", " ")} · {snapshot.pitLaneOpen ? "PIT OPEN" : "PIT CLOSED"}</span>
        </nav>
        <div className={styles.body} key={page}>
          {page === "Decision" && <>
            <section className={styles.call}>
              <div>
                <small>{call.recommended ? "Pit wall recommendation" : "Selected alternative"} · {percent(call.confidence)} confidence</small>
                <h3>{call.label}{stop && " · " + call.compound}</h3>
                <p>{earlyStop ?? explain(call.reasons[0])}</p>
              </div>
              <button className={styles.primary} disabled={car.pitStatus !== "TRACK" || (stop && !pitOpen)} onClick={() => executeScenario(call)} type="button">
                {car.pitStatus !== "TRACK" ? "In pits" : stop ? "Box for " + call.compound : pending ? "Cancel pit stop" : "Stay out"} <ArrowRight size={16} />
              </button>
            </section>
            <div className={styles.stats}>
              <span>Current tyre<b><TyreBadge size="small" compound={car.tyreCompound} /> {Math.round(car.tyreLife)}% · {Math.floor(car.tyreAgeLaps)}L</b></span>
              <span>Pit loss now<b>{pitLoss.available ? pitLoss.expectedSeconds.toFixed(1) + "s" : "Closed"}</b></span>
              <span>Rejoin if pitting<b>{pitLoss.available ? "P" + rejoin.position + " · " + rejoin.trafficLevel.toLowerCase() + " traffic" : "Unavailable"}</b></span>
              <span>Next stop<b>{pending ? "Box · " + pending : pitTarget ? "L" + pitTarget.lap + " → " + pitTarget.compound : "No target"}</b></span>
            </div>
            {doubleStack.risk !== "NONE" && <p className={styles.warning}>Teammate in the pit window · potential queue +{doubleStack.queueDelaySeconds.toFixed(1)}s</p>}
            {possible.length > 1 ? <>
              <header className={styles.subhead}><h3>Compare calls</h3><small>Projected finish · gap to fastest</small></header>
              <div className={styles.choices}>
                {possible.map((option) => <button key={option.id} type="button" aria-pressed={option.id === call.id} onClick={() => setSelectedCall(option.id)}>
                  <TyreBadge compound={option.compound} size="small" />
                  <strong>{option.label}</strong>
                  <span>{option.recommended ? "Best estimate" : "+" + option.projectedFinishTimeDeltaSeconds.toFixed(1) + "s"}</span>
                  <span>P{option.predictedFinishPosition}</span>
                  <small>Tyre risk · {option.tyreRisk.level}</small>
                </button>)}
              </div>
            </> : <div className={styles.next}>
              <button type="button" onClick={() => setPage("Tyre plans")}>
                <Route size={18} />
                <span><small>Tyre plans</small>
                  {pitTarget ? `Plan ${pitTarget.planId} · ${pitTarget.lap > car.currentLap ? (pitTarget.lap - car.currentLap) + (pitTarget.lap === car.currentLap + 1 ? " lap to stop" : " laps to stop") : "Pit window due"}` : "Review remaining stints"}
                </span><ArrowRight size={16} />
              </button>
              <button type="button" onClick={() => setPage("Weather")}>
                <CloudRain size={18} />
                <span><small>Forecast</small>
                  {rain ? rain.completedLaps === 0 ? "Rain on track" : `Rain around L${car.currentLap + rain.completedLaps - 1} · +${Math.round(rain.minutesAhead)} min` : "No rain expected"}
                </span><ArrowRight size={16} />
              </button>
            </div>}
            <details className={styles.details}>
              <summary>Risk and timing · {call.label}</summary>
              <p>Tyres · {call.tyreRisk.reason}</p><p>Temperature · {call.thermalRisk.reason}</p>
              {call.reasons.slice(earlyStop ? 0 : 1).map((message) => <p key={message}>{explain(message)}</p>)}
              <p>Projected finish · P{call.predictedFinishPosition}</p>
              <p>Projected time remaining · {Math.floor(call.projectedRemainingTimeSeconds / 60)} min {Math.floor(call.projectedRemainingTimeSeconds % 60)} sec</p>
            </details>
          </>}
          {page === "Tyre plans" && <>
            <header className={styles.subhead}><h3>{driver?.shortName} · {remaining} laps including this lap</h3>
              <small>{pitTarget ? `Current target · Plan ${pitTarget.planId} · L${pitTarget.lap} → ${pitTarget.compound}` : "No scheduled target"}</small></header>
            {racePlans.map((plan) => <article key={plan.id} className={styles.plan}>
              <header><strong>Plan {plan.id}</strong><small>{plan.stopCount} {plan.stopCount === 1 ? "stop" : "stops"} · {plan.risk} risk</small>
                <b>{plan.recommended ? "Best estimate" : "+" + plan.projectedDeltaSeconds.toFixed(1) + "s"}</b></header>
              <StintTrack plan={plan} />
              <p>{plan.rationale}</p>
              <button type="button" disabled={!pitOpen || !!pending} onClick={() => onSetPlan(plan)}>Use plan {plan.id} <ArrowRight size={16} /></button>
            </article>)}
            <p className={styles.hint}>{pending ? "A pit call is pending. Cancel it before changing targets." : "Plans update with tyre wear. Applying a plan pins its pit targets to your controls. Call each stop manually."}</p>
          </>}
          {page === "Intel" && <RaceIntel snapshot={snapshot} car={car} />}
          {page === "Weather" && <RaceOutlook forecast={forecast} snapshot={snapshot} car={car} advice={crossover.reason} />}
        </div>
        <footer><span>{driver?.name} · {paused ? "Paused" : "Live"} · {condition(snapshot.weather.condition)}</span>
          <button type="button" onClick={onClose}>Return to pit wall</button></footer>
      </section>
    </div>
  );
}
