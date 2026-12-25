import type { TyreCompound, WeatherState } from "@/domain/race";

export type WeatherSurfaceState = "DRY" | "DAMP" | "WET" | "HEAVY_WET";

export interface WeatherSurfaceSignal {
  strategicWetness: number;
  wetCoverage: number;
  heavyCoverage: number;
  rainCoverage: number;
  heavyRainCoverage: number;
  standingWater: number;
  dryingLine: number;
  sustainedForecastRain: boolean;
  state: WeatherSurfaceState;
  stableDrySurface: boolean;
  recommendedWetCompound: TyreCompound | null;
}

function surfaceStateFor(signal: Omit<WeatherSurfaceSignal, "state" | "stableDrySurface" | "recommendedWetCompound">): WeatherSurfaceState {
  if (signal.heavyCoverage >= 0.38 && (signal.strategicWetness >= 0.46 || signal.standingWater >= 0.16 || signal.heavyRainCoverage >= 0.38)) return "HEAVY_WET";
  if (signal.wetCoverage >= 0.4 && (signal.strategicWetness >= 0.12 || signal.rainCoverage >= 0.4 || signal.sustainedForecastRain)) return "WET";
  if (signal.strategicWetness >= 0.035 || signal.rainCoverage > 0) return "DAMP";
  return "DRY";
}

export function weatherSurfaceSignal(context: { weather?: WeatherState; trackWetness: number }): WeatherSurfaceSignal {
  const zones = context.weather?.surfaceZones ?? [];
  const forecastWindow = context.weather?.forecast?.filter((point) => point.minutesAhead <= 5) ?? [];
  const sustainedForecastRain = forecastWindow.length >= 2
    && forecastWindow.reduce((total, point) => total + point.rainIntensity * point.rainProbability, 0) / forecastWindow.length >= 0.2;
  const finishSignal = (signal: Omit<WeatherSurfaceSignal, "state" | "stableDrySurface" | "recommendedWetCompound">): WeatherSurfaceSignal => {
    const stableDrySurface = signal.strategicWetness <= 0.075
      && signal.wetCoverage < 0.16
      && signal.dryingLine >= 0.68
      && !signal.sustainedForecastRain
      && (context.weather?.rainIntensity ?? 0) < 0.035;
    const state = surfaceStateFor(signal);
    const recommendedWetCompound = state === "HEAVY_WET" ? "WET" : state === "WET" ? "INTERMEDIATE" : null;
    return {
      ...signal,
      state,
      stableDrySurface,
      recommendedWetCompound,
    };
  };
  if (zones.length === 0) {
    const currentRain = context.weather?.rainIntensity ?? 0;
    return finishSignal({
      strategicWetness: context.trackWetness,
      wetCoverage: context.trackWetness >= 0.12 ? 1 : 0,
      heavyCoverage: context.trackWetness >= 0.55 ? 1 : 0,
      rainCoverage: currentRain >= 0.18 ? 1 : 0,
      heavyRainCoverage: currentRain >= 0.48 ? 1 : 0,
      standingWater: 0,
      dryingLine: Math.max(0, 1 - context.trackWetness),
      sustainedForecastRain,
    });
  }

  const water = zones.map((zone) => Math.max(0, Math.min(1,
    zone.wetness * (1 - zone.dryingLine * 0.28) + zone.standingWater * 0.55 + zone.rainIntensity * 0.08,
  )));
  const average = water.reduce((total, value) => total + value, 0) / water.length;
  const averageRain = zones.reduce((total, zone) => total + zone.rainIntensity, 0) / zones.length;
  return finishSignal({
    strategicWetness: Math.max(context.trackWetness * 0.35 + average * 0.65, average, averageRain * 0.35),
    wetCoverage: Math.max(
      water.filter((value) => value >= 0.12).length / water.length,
      zones.filter((zone) => zone.rainIntensity >= 0.18).length / zones.length,
    ),
    heavyCoverage: Math.max(
      water.filter((value) => value >= 0.52).length / water.length,
      zones.filter((zone) => zone.rainIntensity >= 0.48).length / zones.length,
    ),
    rainCoverage: zones.filter((zone) => zone.rainIntensity >= 0.18).length / zones.length,
    heavyRainCoverage: zones.filter((zone) => zone.rainIntensity >= 0.48).length / zones.length,
    standingWater: zones.reduce((total, zone) => total + zone.standingWater, 0) / zones.length,
    dryingLine: zones.reduce((total, zone) => total + zone.dryingLine, 0) / zones.length,
    sustainedForecastRain,
  });
}

export function wetCompound(weather: WeatherState) {
  return weatherSurfaceSignal({ weather, trackWetness: weather.trackWetness }).recommendedWetCompound;
}
