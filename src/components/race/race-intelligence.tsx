"use client";

import { useState } from "react";
import { Flag, Timer, Wrench } from "lucide-react";
import type { RaceCarState, RaceSnapshot } from "@/domain/race";
import { DRIVER_BY_ID } from "@/fixtures/grid";
import { character } from "@/simulation/driver-character";
import { canManage, estimatedRejoin, pitOptions, type ResponseAction } from "@/simulation/pitwall-decisions";
import { rivalIntel } from "@/simulation/rival-intelligence";
import { circuitById } from "@/simulation/track";
import { TyreBadge } from "./tyre-badge";
import styles from "./race-intelligence.module.css";

const code = (id: string) => DRIVER_BY_ID.get(id)?.shortName ?? id;
const signed = (seconds: number) => (seconds > 0 ? "+" : "") + seconds.toFixed(2) + "s";

export function RaceIntel({ snapshot, car }: {snapshot: RaceSnapshot; car: RaceCarState}) {
  const mind = car.dynamics;
  const rivals = rivalIntel(snapshot, car);
  return <>
    <section aria-label="Driver form" className={styles.form}>
      <div><small>{code(car.driverId)} / Mindset</small><strong>{mind?.mood ?? "FOCUSED"}</strong></div>
      <div><small>Team trust</small><strong>{Math.round(mind?.trust ?? 75)}%</strong></div>
      <div><small>Rivalry</small><strong>{mind?.rival ? code(mind.rival) + " · " + Math.round(mind.heat * 100) + "%" : "—"}</strong></div>
      <div><small>Car / {mind?.management ?? "Race"}</small><strong>{mind?.issue ? mind.issue + " · " + Math.round(mind.severity * 100) + "%" : "No faults"}</strong></div>
    </section>
    <details className={styles.traits}>
      <summary>Driver traits</summary>
      <div>{Object.entries(character(car)).map(([key,value]) => <label key={key}>{key}<meter max={1} value={value}/></label>)}</div>
    </details>
    <div><h3>Rival watch</h3><p>Nearest first. Negative gaps are ahead. Pit windows and next tyres are estimates from public timing and track conditions.</p></div>
    <div className={styles.scroller}>
      <table className={styles.rivals}>
        <thead><tr>{["Driver","Gap","Tyre","Lap trend","Pit window","Next","Confidence","Watch"].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rivals.map(rival => <tr key={rival.id} data-threat={rival.threat}>
          <td><small>P{rival.position}</small> {code(rival.id)}</td>
          <td>{signed(rival.gap)}</td>
          <td><TyreBadge compound={rival.compound} size="small"/> {rival.age}L</td>
          <td>{rival.change === null ? "—" : signed(rival.change)}</td>
          <td>{rival.window}</td>
          <td>{rival.next ? <TyreBadge compound={rival.next} size="small"/> : "—"}</td>
          <td>{rival.confidence}</td><td>{rival.cue}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}

export function PitwallChoice({snapshot, respond, paused}: {
  snapshot: RaceSnapshot; paused: boolean;
  respond: (id: string, tick: number, action: ResponseAction) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const decision = snapshot.decision;
  const car = snapshot.cars.find(entry => entry.carId === decision?.carId);
  if (!decision || !car) return null;
  const choose = (action: ResponseAction) => respond(car.carId, decision.opened, action);
  const ticks = decision.expires - snapshot.tick;
  const fault = decision.reason === "Mechanical alert" ? car.dynamics?.issue : null;
  const repair = fault && ["Puncture","Flat spot","Front wing"].includes(fault);
  const manage = fault && canManage(fault);
  const options = snapshot.pitLaneOpen && (!fault || repair) ? pitOptions(snapshot, car) : [];
  const rival = decision.reason === "Rival boxed" && car.dynamics?.opponent;
  return <section className={styles.choice} aria-label="Live strategy call">
    <header>{fault ? <Wrench size={17}/> : <Timer size={17}/>}
      <b>{code(car.driverId)} · P{car.racePosition}</b>
      <strong>{fault || (rival ? code(rival) + " boxed" : decision.reason)}</strong>
      <span>{paused ? "Paused" : "1×"} · {Math.ceil(ticks / 10)}s</span>
    </header>
    <p>{fault ? "Severity " + Math.round((car.dynamics?.severity ?? 0) * 100) + "% · " : ""}
      {manage ? "Cooling recovers faster at a bigger pace cost" : options.length
        ? (repair ? "Repair at stop" : "Tyre " + Math.round(car.tyreLife) + "%") + " · Estimated rejoin P" + estimatedRejoin(snapshot, car)
        : repair ? "No service available" : "Damage persists to the flag"} · No reply keeps your current plan.</p>
    <div>
      <button type="button" onClick={() => choose("Stay out")}>{fault ? "Continue" : "Stay out"}</button>
      {options.map(option => <button type="button" key={option.compound} onClick={() => choose(option.compound)}>
        <TyreBadge size="small" compound={option.compound}/> Box · {option.covers ? "to flag" : "~" + option.reach + "L"}
      </button>)}
      {manage && <><button type="button" onClick={() => choose("Limit power")}>Limit power</button>
        <button type="button" onClick={() => choose("Cool")}>Cool</button></>}
      {fault && <button type="button" className={styles.retire} onClick={() => confirm ? choose("Retire") : setConfirm(true)}>{confirm ? "Confirm DNF" : "Retire"}</button>}
    </div>
    <i style={{width: ticks / 1.2 + "%"}}/>
  </section>;
}

export function ClosingBattle({snapshot}: {snapshot: RaceSnapshot}) {
  const [leader, chaser] = snapshot.cars.filter(car => car.incidentStatus !== "RETIRED").sort((a,b) => a.racePosition - b.racePosition);
  if (!leader || !chaser) return null;
  const circuit = circuitById(snapshot.circuitId);
  const remaining = circuit.totalLaps - leader.currentLap;
  if (remaining >= 5) {
    const story = snapshot.events.find(entry => snapshot.elapsedTime - entry.elapsedTime <= 7 &&
      (entry.type === "BATTLE" || entry.type === "INCIDENT" || entry.message.includes("crew ")));
    return story ? <span className={styles.story}>{story.message}</span> : null;
  }
  const gap = leader.finishTime !== null && chaser.finishTime !== null ? chaser.finishTime - leader.finishTime : null;
  const trend = leader.lastLapTime && chaser.lastLapTime && snapshot.raceControl === "GREEN"
    ? chaser.lastLapTime - leader.lastLapTime : null;
  const projection = trend !== null && Math.abs(trend) < 3 && !leader.finished
    ? chaser.gapToLeader + trend * (remaining + 1 - leader.lapDistance / circuit.lengthMeters) : null;
  return <span className={styles.story}>
    <Flag size={13}/> {leader.finished ? gap !== null && gap < 0.2 ? "Photo finish" : "Flag" : remaining ? (remaining + 1) + " laps left" : "Final lap"}
    {" · "}{code(leader.driverId)} / {code(chaser.driverId)} {gap !== null ? gap.toFixed(3) + "s" : leader.finished ? "at the line" : chaser.gapToLeader.toFixed(2) + "s"}
    {projection !== null && " · Est. " + (projection < 0 ? code(chaser.driverId) : code(leader.driverId)) + " by " + Math.abs(projection).toFixed(2) + "s"}
  </span>;
}
