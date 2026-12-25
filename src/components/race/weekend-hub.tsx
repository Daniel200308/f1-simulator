"use client";

import { useEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { CircuitTrace } from "./race-preparation";
import { TyreBadge } from "./tyre-badge";
import { Activity, Check, ChevronRight, Fan, Gauge, Headphones, Settings2, Timer, Waves, X } from "lucide-react";

import { formatLapTime } from "@/components/race/format";

import { DRIVER_BY_ID, playerCarIdsFor, TEAM_BY_ID } from "@/fixtures/grid";
import {
  CAR_SETUP_MAXIMUM,
  CAR_SETUP_MINIMUM,
  currentWeekendRule,
  latestWeekendResult,
  setupRecommendationFor,
  STANDARD_WEEKEND_RULES,
  type CarSetup,
  type WeekendSessionResult,
  type WeekendSessionReport,
  type WeekendState,
} from "@/simulation/weekend";
import { circuitById } from "@/simulation/track";
import styles from "./weekend-hub.module.css";

interface WeekendHubProps {
  utilities: ReactNode;
  state: WeekendState;
  onRunSession: () => void;
  onSetupChange: (carId: string, setup: CarSetup) => void;
  activeReport: WeekendSessionReport | null;
  onCloseReport: () => void;
}

function SessionRail({ state }: { state: WeekendState }) {
  return (
    <ol className={styles.sessionRail} aria-label="Race weekend progress">
      {STANDARD_WEEKEND_RULES.map((rule, index) => {
        const complete = state.completedSessions.includes(rule.id as never);
        const active = rule.id === state.currentSession;
        const status = complete ? "completed" : active ? "current" : "upcoming";
        return (
          <li
            aria-current={active ? "step" : undefined}
            aria-label={`${rule.id} ${rule.group.toLowerCase()}, ${status}`}
            aria-posinset={index + 1}
            aria-setsize={STANDARD_WEEKEND_RULES.length}
            className={`${complete ? styles.complete : ""} ${active ? styles.active : ""}`}
            data-state={status}
            key={rule.id}
          >
            <div className={styles.sessionContent}>
              <span aria-hidden="true" className={styles.sessionNode}>{complete ? <Check size={15} strokeWidth={3} /> : <i />}</span>
              <span className={styles.sessionCopy}><b>{rule.id}</b></span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function SetupControl({ carId, setup, state, onChange, slot }: { carId: string; setup: CarSetup; state: WeekendState; onChange: (setup: CarSetup) => void; slot: number }) {
  const driver = DRIVER_BY_ID.get(carId);
  if (!driver) return null;
  const team = TEAM_BY_ID.get(driver.teamId);
  const tone = team ? `#${(slot === 0 ? team.primaryColor : team.accentColor).toString(16).padStart(6, "0")}` : "#7b858f";
  const controls: readonly { key: keyof CarSetup; label: string; minimum: number; maximum: number; low: string; high: string; icon: typeof Gauge }[] = [
    { key: "frontWing", label: "FRONT WING", minimum: CAR_SETUP_MINIMUM, maximum: CAR_SETUP_MAXIMUM, low: "SPEED", high: "GRIP", icon: Gauge },
    { key: "rearWing", label: "REAR WING", minimum: CAR_SETUP_MINIMUM, maximum: CAR_SETUP_MAXIMUM, low: "LOW DRAG", high: "STABILITY", icon: Gauge },
    { key: "suspension", label: "SUSPENSION", minimum: CAR_SETUP_MINIMUM, maximum: CAR_SETUP_MAXIMUM, low: "SOFT", high: "FIRM", icon: Waves },
    { key: "rideHeight", label: "RIDE HEIGHT", minimum: CAR_SETUP_MINIMUM, maximum: CAR_SETUP_MAXIMUM, low: "LOW", high: "SAFE", icon: Activity },
    { key: "differential", label: "DIFFERENTIAL", minimum: CAR_SETUP_MINIMUM, maximum: CAR_SETUP_MAXIMUM, low: "OPEN", high: "LOCKED", icon: Settings2 },
    { key: "cooling", label: "COOLING", minimum: CAR_SETUP_MINIMUM, maximum: CAR_SETUP_MAXIMUM, low: "TIGHT", high: "OPEN", icon: Fan },
  ];
  const report = state.sessionReports.at(-1)?.cars.find((item) => item.carId === carId);
  const ranges = controls.map((control) => ({ ...control, range: setupRecommendationFor(state, carId, control.key) }));
  const suggested = { ...setup };
  for (const { key, range } of ranges) {
    if (range) suggested[key] = Math.round((range.minimum + range.maximum) / 2);
  }
  return (
    <section className={styles.setupCar} style={{ "--driver-tone": tone } as CSSProperties}>
      <header>
        <span>#{driver.number}</span><strong>{driver.name}</strong>
        {report && <b>P{report.position}</b>}
      </header>
      <div className={styles.controlStack}>
        {ranges.map(({ key, label, icon: Icon, low, high, minimum, maximum, range }) => {
          const value = setup[key];
          const matched = range && value >= range.minimum && value <= range.maximum;
          return <label key={key}>
            <span><Icon size={15} />{label}
              {range && <small data-matched={matched}>{matched ? "In range" : "Target"} {range.minimum} to {range.maximum}</small>}
              <strong>{value > 0 ? "+" : ""}{value}</strong>
            </span>
            <div className={styles.track}>
              <span>{low}</span>
              <div>
                {range && <i style={{ left: (range.minimum - minimum) + "%", width: (range.maximum - range.minimum) + "%" }} />}
                <input aria-label={driver.shortName + " " + label} min={minimum} max={maximum} value={value} type="range"
                  onChange={(event) => onChange({ ...setup, [key]: Number(event.target.value) })} />
              </div>
              <span>{high}</span>
            </div>
          </label>;
        })}
      </div>
      {report && <div className={styles.feedback}>
        <div><Headphones size={15} />{driver.shortName} · DEBRIEF
          <button type="button" onClick={() => onChange(suggested)} title="Set each slider to the midpoint of its measured range">Apply targets</button>
        </div>
        <p>{report.driverMessage}</p>
      </div>}
    </section>
  );
}

function concise(message: string, maximumCharacters = 180): string {
  const sentences = message.split(/(?<=[.!?])\s+(?=[A-Z“])/u);
  const first = sentences[0]?.trim() ?? message.trim();
  const second = sentences[1]?.trim();
  const combined = second ? `${first} ${second}` : first;
  if (combined.length <= maximumCharacters) return combined;
  if (first.length <= maximumCharacters) return first;
  const clipped = first.slice(0, maximumCharacters - 1);
  const boundary = clipped.lastIndexOf(" ");
  return `${clipped.slice(0, Math.max(48, boundary)).replace(/[,:;\s]+$/u, "")}.`;
}

function Classification({ state }: { state: WeekendState }) {
  const latest = latestWeekendResult(state);
  if (!latest) {
    const circuit = circuitById(state.circuitId);
    return <div className={styles.brief}>
      <CircuitTrace circuit={circuit} />
      <h2>{circuit.shortName}</h2>
      <span>{(circuit.lengthMeters / 1000).toFixed(3)} KM · {circuit.turns} TURNS</span>
      <ol>
        <li><b>FP1 · Establish a baseline</b>Run both cars to collect setup data.</li>
        <li><b>FP2 · Tune the balance</b>Use the measured ranges and driver feedback to refine each car.</li>
        <li><b>FP3 · Final check</b>Confirm your setup before qualifying locks it in.</li>
      </ol>
    </div>;
  }
  return (
    <div className={styles.classification}>
      <header><span>POS</span><span>DRIVER</span><span>TYRE</span><span>BEST</span><span>GAP</span></header>
      <div>
        {latest.entries.map((entry) => {
          const driver = DRIVER_BY_ID.get(entry.carId);
          const team = driver ? TEAM_BY_ID.get(driver.teamId) : undefined;
          if (!driver || !team) return null;
          return (
            <div data-player={team.id === state.playerTeamId} key={entry.carId}>
              <b>{entry.position.toString().padStart(2, "0")}</b>
              <span style={{ "--team": `#${team.primaryColor.toString(16).padStart(6, "0")}` } as CSSProperties}><i /><strong>{driver.shortName}</strong><small>{team.shortName}</small></span>
              <TyreBadge size="small" compound={entry.compound} />
              <time>{formatLapTime(entry.bestLapSeconds)}</time>
              <small>{entry.position === 1 ? "LEADER" : `+${entry.gapSeconds.toFixed(3)}`}</small>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QualifyingReportClassification({ result }: { result: WeekendSessionResult }) {
  const cutPosition = result.entries.filter((entry) => !entry.eliminated).length;
  const midpoint = Math.ceil(result.entries.length / 2);
  const columns = [result.entries.slice(0, midpoint), result.entries.slice(midpoint)];
  const eliminated = result.entries.filter((entry) => entry.eliminated);
  return (
    <section className={styles.reportClassification} aria-label={`${result.session} final classification`}>
      <header><div><span>{result.session} CLASSIFICATION</span><strong>THE CUT</strong></div><p><b>P{cutPosition}</b><small>ADVANCE</small></p><p data-eliminated="true"><b>{eliminated.length}</b><small>ELIMINATED</small></p></header>
      <div className={styles.reportClassificationColumns}>{columns.map((column, columnIndex) => <div key={columnIndex}>{column.map((entry) => {
        const driver = DRIVER_BY_ID.get(entry.carId)!;
        const team = TEAM_BY_ID.get(driver.teamId)!;
        const resultStatus = result.session === "Q3" ? "GRID" : entry.eliminated ? "OUT" : "ADV";
        const rowClassName = [entry.eliminated ? styles.reportClassificationOut : "", entry.position === cutPosition + 1 ? styles.reportClassificationCut : ""].filter(Boolean).join(" ");
        return <div aria-label={`${driver.shortName}, position ${entry.position}, ${entry.timedLap === false ? "no valid time" : formatLapTime(entry.bestLapSeconds)}, ${resultStatus === "ADV" ? "advanced" : resultStatus === "OUT" ? "eliminated" : "classified for the grid"}`} className={rowClassName} data-cut-boundary={entry.position === cutPosition + 1} data-result-status={resultStatus} data-timed-lap={entry.timedLap !== false} key={entry.carId} style={{ "--team": `#${team.primaryColor.toString(16).padStart(6, "0")}` } as CSSProperties}>
          <b>{entry.position.toString().padStart(2, "0")}</b><span><i /><strong>{driver.shortName}</strong><small>{team.shortName}</small></span><TyreBadge size="small" compound={entry.compound} title={`${entry.compound} · ${entry.laps} recorded laps`} /><time>{entry.timedLap === false ? "NO TIME" : formatLapTime(entry.bestLapSeconds)}</time><small>{entry.position === 1 ? "POLE" : entry.timedLap === false ? "—" : `+${entry.gapSeconds.toFixed(3)}`}</small><mark>{resultStatus}</mark>
        </div>;
      })}</div>)}</div>
      {eliminated.length > 0 && <footer><span>ELIMINATED</span>{eliminated.map((entry) => <b key={entry.carId}>{DRIVER_BY_ID.get(entry.carId)?.shortName}</b>)}</footer>}
    </section>
  );
}

export function SessionReport({ report, onClose, classification = null, actionLabel = "ACKNOWLEDGE REPORT", onAction }: { report: WeekendSessionReport; onClose: () => void; classification?: WeekendSessionResult | null; actionLabel?: string; onAction?: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), [href], [tabindex]:not([tabindex='-1'])")];
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = focusable();
      const first = controls[0];
      const last = controls.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", onKeyDown);
    return () => {
      dialog.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [onClose, report]);

  return (
    <div className={styles.reportBackdrop} role="presentation">
      <section aria-labelledby="session-report-title" aria-modal="true" className={styles.sessionReport} ref={dialogRef} role="dialog">
        <header>
          <div className={styles.sessionReportHeading}>
            <span><i><Check aria-hidden="true" size={13} /></i>SESSION COMPLETE<em>TEAM DEBRIEF</em></span>
            <h2 className="formula-title" id="session-report-title">{report.title}</h2>
            <p>{report.summary}</p>
          </div>
          <button className={styles.sessionReportClose} aria-label="Close session report" onClick={onClose} type="button"><X aria-hidden="true" size={21} /></button>
        </header>
        <div className={`${styles.reportBody} ${classification ? styles.reportBodyQualifying : ""}`}>
          {classification && <QualifyingReportClassification result={classification} />}
          <div className={styles.reportCars}>
          {report.cars.map((carReport) => {
            const driver = DRIVER_BY_ID.get(carReport.carId)!;
            const team = TEAM_BY_ID.get(driver.teamId)!;
            const metrics = [
              ["AERO BALANCE", carReport.aeroBalancePercent],
              ["MECHANICAL", carReport.mechanicalBalancePercent],
              ["THERMAL MARGIN", carReport.thermalMarginPercent],
              ["TYRE CONDITION", carReport.tyreConditionPercent],
              ["ENERGY RECOVERY", carReport.energyRecoveryPercent],
              ["DEPLOY CORRELATION", carReport.energyDeploymentPercent],
            ] as const;
            return (
              <article className={styles.reportCar} key={carReport.carId} style={{ "--team": `#${team.primaryColor.toString(16).padStart(6, "0")}` } as CSSProperties}>
                <header><span>#{driver.number}</span><div><h3>{driver.name}</h3><p>{driver.shortName} · {team.shortName}</p></div><b data-outcome={carReport.outcome}>{carReport.position ? `P${carReport.position}` : carReport.outcome}</b></header>
                {!classification && <div className={styles.conditionGrid}>{metrics.map(([label, value]) => <span key={label}><small>{label}</small><strong>{value}%</strong><i><b style={{ width: `${value}%` }} /></i></span>)}</div>}
                <div className={styles.reportMessages}>
                  {/* Practice and qualifying both report the driver's own words only. */}
                  <article><Headphones aria-hidden="true" size={18} /><div><strong>DRIVER REPORT</strong><p>“{classification ? carReport.driverMessage : concise(carReport.driverMessage, 260)}”</p></div></article>
                </div>
              </article>
            );
          })}
          </div>
        </div>
        <footer><button onClick={onAction ?? onClose} type="button">{actionLabel} <ChevronRight aria-hidden="true" size={18} /></button></footer>
      </section>
    </div>
  );
}

export function WeekendHub({ utilities, state, onRunSession, onSetupChange, activeReport, onCloseReport }: WeekendHubProps) {
  const circuit = circuitById(state.circuitId);
  const rule = currentWeekendRule(state);
  const playerCarIds = playerCarIdsFor(state.playerTeamId);
  const playerTeam = TEAM_BY_ID.get(state.playerTeamId);
  const sessionResult = latestWeekendResult(state);
  return (
    <div className={styles.backdrop} data-weekend-session={state.currentSession}>
      <main className={styles.hub}>
        <header className={styles.header}>
          <div><small>{playerTeam?.name} / {circuit.shortName} · {rule.durationMinutes} MIN</small><h1>Free practice</h1></div>
          <SessionRail state={state} />
        </header>
        <div className={styles.workspace}>
          {playerCarIds.map((carId, index) => <SetupControl carId={carId} key={carId} onChange={(setup) => onSetupChange(carId, setup)} setup={state.setups[carId]} slot={index} state={state} />)}
          <section className={styles.timingPanel}>
            <header><Timer size={18} />{sessionResult ? sessionResult.session + " CLASSIFICATION" : "Practice programme"}</header>
            <Classification state={state} />
          </section>
        </div>
        <footer className={styles.footer}>
          {utilities}
          <span>Setup data <b>{state.setupKnowledge}%</b></span>
          <button type="button" onClick={onRunSession}>RUN {state.currentSession} <ChevronRight size={20} /></button>
        </footer>
      </main>
      {activeReport && <SessionReport onClose={onCloseReport} report={activeReport} />}
    </div>
  );
}
