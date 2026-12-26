"use client";

import { CarNumber } from "./car-number";
import type { CSSProperties, ReactNode } from "react";
import { Check, ChevronRight, Flag } from "lucide-react";

import { DRIVERS, TEAM_BY_ID, TEAMS } from "@/fixtures/grid";
import { ConstructorCar } from "./constructor-car";
import { season2026TeamCarRating, season2026DriverSpeed } from "@/fixtures/season-2026-performance";

import styles from "./team-selection.module.css";

interface TeamSelectionProps {
  selectedTeamId: string;
  utilities: ReactNode;
  circuitName?: string;
  onSelect: (teamId: string) => void;
  onConfirm: () => void;
}

function colorHex(value: number): string {
  return `#${value.toString(16).padStart(6, "0")}`;
}

export function TeamSelection({ utilities, selectedTeamId, circuitName = "SILVERSTONE", onSelect, onConfirm }: TeamSelectionProps) {
  const selectedTeam = TEAM_BY_ID.get(selectedTeamId) ?? TEAMS[0];
  const selectedDrivers = DRIVERS.filter((driver) => driver.teamId === selectedTeam.id);
  const carRating = season2026TeamCarRating(selectedTeam.id);

  const theme = { "--team": colorHex(selectedTeam.primaryColor), "--accent": colorHex(selectedTeam.accentColor) } as CSSProperties;
  return (
    <section className={styles.selector} style={theme}>
      <header><strong><i />Project Pitwall</strong><span>2026 Championship</span>{utilities}</header>
      <div className={styles.workspace}>
        <div className={styles.list}>
          <h1>Choose your team</h1>
          <div role="listbox" aria-label="Select Formula 1 team">
            {TEAMS.map((team, index) => {
              const selected = team.id === selectedTeam.id;
              const drivers = DRIVERS.filter((driver) => driver.teamId === team.id);
              return <button key={team.id} type="button" role="option" aria-selected={selected}
                style={{ "--stripe": colorHex(team.primaryColor) } as CSSProperties}
                onClick={() => onSelect(team.id)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  const next = (index + (event.key === "ArrowUp" ? -1 : 1) + TEAMS.length) % TEAMS.length;
                  onSelect(TEAMS[next].id);
                  event.currentTarget.parentElement?.querySelectorAll("button")[next].focus();
                }}>
                <i /><strong>{team.name}</strong>
                <small>{drivers.map((driver) => driver.shortName).join(" / ")}</small>
                {selected ? <Check size={18} /> : <ChevronRight size={15} />}
              </button>;
            })}
          </div>
        </div>
        <div className={styles.detail} aria-live="polite">
          <div className={styles.stage}>
            <div className={styles.name}><small>Constructor / {selectedTeam.shortName}</small><h2>{selectedTeam.name}</h2></div>
            <div className={styles.rating}><small>Car rating</small><strong>{carRating}</strong><span> / 100</span></div>
            <div className={styles.art} key={selectedTeam.id}>
              <ConstructorCar number={selectedDrivers[0].number} code={selectedTeam.shortName} />
            </div>
          </div>
          <div className={styles.seats}>
            {selectedDrivers.map((driver) => <article key={driver.id}>
              <CarNumber number={driver.number} />
              <h3>{driver.name}</h3>
              {([["Speed", season2026DriverSpeed(driver.shortName)], ["Risk", driver.risk]] as const).map(([label, value]) =>
                <div key={label}><small>{label}</small><i><b style={{width: value * 10 + "%"}} /></i><b>{value}</b></div>
              )}
            </article>)}
          </div>
          <footer>
            <span><Flag size={20} /><small>Next race</small><strong>{circuitName}</strong></span>
            <button onClick={onConfirm} type="button">ENTER WEEKEND <ChevronRight size={22} /></button>
          </footer>
        </div>
      </div>
    </section>
  );
}
