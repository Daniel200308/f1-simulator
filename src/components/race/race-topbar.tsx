"use client";

import { useEffect, useRef, useState } from "react";

import {
  Cloud,
  CloudRain,
  CloudSun,
  Droplets,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Thermometer,
  Clock3,
} from "lucide-react";

import type { RaceSnapshot, SimulationSpeed } from "@/domain/race";
import { latestRaceControlNotice } from "@/simulation/race-control-feed";

const SPEEDS: readonly SimulationSpeed[] = [1, 2, 4, 8, 16];

export type RaceStartPhase = "MENU" | "LIGHTS" | "GO" | "RACING";

interface RaceTopbarProps {
  snapshot: RaceSnapshot | null;
  speed: SimulationSpeed;
  paused: boolean;
  startPhase: RaceStartPhase;
  onPlay: () => void;
  onPause: () => void;
  onSetSpeed: (speed: SimulationSpeed) => void;
  onWeather?: () => void;
  onReset: () => void;
}

function getWeatherLabel(snapshot: RaceSnapshot | null): string {
  const conditions = new Set(snapshot?.weather.sectors?.map((sector) => sector.condition) ?? []);
  if (conditions.size > 1) return "MIXED";
  if (conditions.size === 1) return [...conditions][0].replace("_", " ");
  return (snapshot?.weather.condition ?? "DRY").replace("_", " ");
}

function WeatherGlyph({ label }: { label: string }) {
  if (label === "DRY") return <Sun aria-hidden="true" size={22} />;
  if (label === "CLOUDY") return <Cloud aria-hidden="true" size={22} />;
  if (label === "LIGHT RAIN" || label === "HEAVY RAIN") return <CloudRain aria-hidden="true" size={22} />;
  return <CloudSun aria-hidden="true" size={22} />;
}

interface TrackFlagDisplay {
  label: "GREEN" | "YELLOW" | "VIRTUAL SAFETY CAR" | "SAFETY CAR" | "SAFETY CAR ENDING" | "RED FLAG" | "CHEQUERED";
  tone: "green" | "yellow" | "red" | "chequered";
  key: string;
}

export function getTrackFlagDisplay(snapshot: RaceSnapshot | null, redFlag = false, chequered = false): TrackFlagDisplay {
  if (redFlag || snapshot?.raceControl === "RED_FLAG") return { label: "RED FLAG", tone: "red", key: `red-flag-${snapshot?.redFlagPhase ?? "active"}` };
  if (chequered || snapshot?.status === "FINISHED") return { label: "CHEQUERED", tone: "chequered", key: "chequered" };
  if (snapshot?.raceControl === "YELLOW") return { label: "YELLOW", tone: "yellow", key: "yellow" };
  if (snapshot?.raceControl === "VSC") return { label: "VIRTUAL SAFETY CAR", tone: "yellow", key: "vsc" };
  if (snapshot?.raceControl === "SAFETY_CAR" && snapshot.safetyCarPhase === "RESTART") {
    return { label: "SAFETY CAR ENDING", tone: "yellow", key: "sc-ending" };
  }
  if (snapshot?.raceControl === "SAFETY_CAR") return { label: "SAFETY CAR", tone: "yellow", key: "sc" };
  return { label: "GREEN", tone: "green", key: "green" };
}

export function RaceTopbar({
  snapshot,
  speed,
  paused,
  startPhase,
  onPlay,
  onPause,
  onSetSpeed,
  onWeather,
  onReset,
}: RaceTopbarProps) {
  const weatherLabel = getWeatherLabel(snapshot);
  const playLabel = paused ? "Resume race" : "Pause race";
  const notice = snapshot ? latestRaceControlNotice(snapshot) : null;
  const liveRedFlag = snapshot?.raceControl === "RED_FLAG";
  const raceChequered = !liveRedFlag && Boolean(snapshot?.cars.some((car) => car.incidentStatus !== "RETIRED" && car.finishTime !== null));
  const controlHeadline = raceChequered ? "CHEQUERED FLAG" : notice?.headline ?? "TRACK CLEAR";
  const controlDetail = raceChequered
    ? snapshot?.status === "FINISHED"
      ? "RACE COMPLETE · FINAL CLASSIFICATION AVAILABLE"
      : "LEADER FINISHED · REMAINING RUNNERS COMPLETE THE LAP"
    : notice?.detail ?? "RACE CONTROL MONITORING · PIT LANE OPEN";
  const controlMessageTime = notice?.elapsedTime ?? snapshot?.elapsedTime ?? 0;
  const controlMessageClock = `${Math.floor(controlMessageTime / 60).toString().padStart(2, "0")}:${Math.floor(controlMessageTime % 60).toString().padStart(2, "0")}`;
  const elapsed = Math.floor(snapshot?.elapsedTime ?? 0);
  const flagDisplay = getTrackFlagDisplay(snapshot, liveRedFlag, raceChequered);
  const flashKey = `${flagDisplay.key}:${snapshot?.safetyCarLappedCarsMayOvertake ? "wave-by" : "standard"}`;
  const previousFlagState = useRef(flashKey);
  const [flagFlashing, setFlagFlashing] = useState(false);
  const trackTemperature = snapshot?.weather.trackTemperature ?? 31;
  const trackWetness = Math.round((snapshot?.weather.trackWetness ?? 0) * 100);
  const temperatureTrend = (snapshot?.weather.rainIntensity ?? 0) > 0.04
    ? "RAIN COOLING"
    : (snapshot?.weather.trackWetness ?? 0) > 0.05
      ? "SURFACE RECOVERY"
      : "SUN WARMING";

  useEffect(() => {
    if (previousFlagState.current === flashKey) return;
    previousFlagState.current = flashKey;
    setFlagFlashing(true);
    const timer = window.setTimeout(() => setFlagFlashing(false), 1_650);
    return () => window.clearTimeout(timer);
  }, [flashKey]);

  return (
    <header className="topbar topbar--telemetry" aria-label="Live race header">
      <div className="race-clock">
        <span><Clock3 size={13} aria-hidden />{raceChequered ? "FINISH" : paused ? "PAUSED" : "RACE TIME"}</span>
        <strong>{Math.floor(elapsed / 60).toString().padStart(2, "0")}:{(elapsed % 60).toString().padStart(2, "0")}</strong>
      </div>
      <div className="broadcast-strip broadcast-strip--iconic">
        <section
          className={`broadcast-status track-flag-panel condition--${flagDisplay.tone} status--${flagDisplay.key} ${raceChequered ? "is-chequered" : flagFlashing ? "is-flashing" : ""}`}
          aria-label={`Race control ${flagDisplay.label}, ${snapshot?.pitLaneOpen === false ? "pit lane closed" : "pit lane open"}`}
          aria-live="polite"
        >
          <div className="hud-stat-copy">
            <strong>{flagDisplay.label}</strong>
            <small className="pit-lane-state">{snapshot?.pitLaneOpen === false ? "PIT CLOSED" : "PIT OPEN"}</small>
          </div>
        </section>

        <section aria-live="polite" className={`broadcast-control-message flag--${flagDisplay.tone} priority--${(notice?.priority ?? "NORMAL").toLowerCase()}`}>
          <div className="control-message-meta">
            <span>FIA RACE CONTROL · {controlMessageClock}</span>
          </div>
          <strong className="control-message-title" title={controlHeadline}>{controlHeadline}</strong>
          <p className="control-message-detail" title={controlDetail}>{controlDetail}</p>
        </section>

        <section
          className="broadcast-conditions conditions-cluster"
          aria-label={`Track ${trackTemperature.toFixed(1)} degrees, ${temperatureTrend.toLowerCase()}, weather ${weatherLabel}`}
          data-temperature-trend={temperatureTrend.replaceAll(" ", "_")}
          data-track-temperature={trackTemperature.toFixed(1)}
        >
          <span className="condition-reading condition-reading--temperature">
            <i className="condition-glyph"><Thermometer size={22} aria-hidden="true" /><b style={{ height: `${Math.max(18, Math.min(88, (trackTemperature - 15) * 3))}%` }} /></i>
            <span title={`AI surface model · ${temperatureTrend.toLowerCase()}`}><small>TRACK TEMP</small><strong><b>{trackTemperature.toFixed(1)}</b><em>°C</em></strong></span>
          </span>
          <button type="button" disabled={!onWeather} onClick={onWeather} aria-label="Open race weather forecast"
            className="condition-reading condition-reading--weather" data-weather={weatherLabel.replaceAll(" ", "_")}>
            <i className="condition-glyph"><WeatherGlyph label={weatherLabel} /></i>
            <span><small>WEATHER ↗</small><strong>{weatherLabel}</strong><em><Droplets aria-hidden="true" size={10} /> {trackWetness}% WET</em></span>
          </button>
        </section>
      </div>

      <nav className="transport transport--iconic" aria-label="Race playback controls">
        <button
          aria-label={playLabel}
          className="pause-button transport-orb"
          disabled={startPhase !== "RACING"}
          onClick={paused ? onPlay : onPause}
          title={playLabel}
          type="button"
        >
          {paused ? <Play size={20} fill="currentColor" /> : <Pause size={20} fill="currentColor" />}
        </button>

        <div className="speed-selector" role="group" aria-label="Simulation speed">
          <div className="race-rates">
            {SPEEDS.map((value) => (
              <button
                aria-label={`Set simulation speed to ${value} times`}
                aria-pressed={speed === value}
                key={value}
                onClick={() => onSetSpeed(value)}
                title={`${value}× simulation speed`}
                type="button"
              >
                <span>{value}×</span>
              </button>
            ))}
          </div>
        </div>

        <button className="reset-button reset-button--icon" aria-label="Reset race and return to start menu" onClick={onReset} title="Reset race" type="button">
          <RotateCcw size={16} aria-hidden="true" />
        </button>
      </nav>
    </header>
  );
}
