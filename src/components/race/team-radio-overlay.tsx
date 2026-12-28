"use client";

import { Radio } from "lucide-react";
import { DEFAULT_PLAYER_TEAM_ID, DRIVER_BY_ID, playerCarIdsFor } from "@/fixtures/grid";
import { useRaceStore } from "@/store/race-store";
import styles from "./team-radio-overlay.module.css";

function messageClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, "0")}`;
}

export function TeamRadioOverlay() {
  const snapshot = useRaceStore((state) => state.snapshot);
  const ids = playerCarIdsFor(snapshot?.playerTeamId ?? DEFAULT_PLAYER_TEAM_ID);
  return <section className={`track-radio ${styles.panel}`} aria-label="Team driver radio">
    <header><span><Radio size={15} aria-hidden="true" /> TEAM RADIO</span></header>
    <div className={styles.channels} role="log" aria-live="polite">
      {ids.map((id) => {
        const driver = DRIVER_BY_ID.get(id);
        const message = snapshot?.radioMessages.find((entry) =>
          entry.source === "DRIVER" && entry.carId === id && !entry.id.endsWith("-reply")
          && snapshot.elapsedTime - entry.elapsedTime < 120);
        const car = snapshot?.cars.find((candidate) => candidate.carId === id);
        const standby = car?.finished ? "Channel closed" : "Listening";
        return <article key={id} data-priority={message?.priority}>
          <div><b>{driver?.shortName}</b><span title={driver?.name}>{car?.finished ? "OFF AIR" : car?.dynamics?.issue || car?.dynamics?.mood || driver?.name}</span>
            <time>{message ? messageClock(message.elapsedTime) : "—"}</time></div>
          <p data-quiet={!message}>{message?.message ?? standby}</p>
        </article>;
      })}
    </div>
  </section>;
}
