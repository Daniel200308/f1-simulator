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
    // A residual damp sector can outlast the shower by many laps. Judge the
    // racing surface directly, even when the model's drying-line index lags.
    const stableDrySurface = signal.strategicWetness <= 0.115
      && signal.wetCoverage < 0.42
      && signal.heavyCoverage < 0.08
      && signal.standingWater < 0.045
      && signal.rainCoverage < 0.08
      && (context.weather?.rainIntensity ?? 0) < 0.05;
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
    strategicWetness: Math.max((context.weather?.trackWetness ?? context.trackWetness) * 0.35 + average * 0.65, average, averageRain * 0.35),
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

/** The fitted compound supplies hysteresis across the two wet-tyre windows. */
export function targetWetCompound(surface: WeatherSurfaceSignal, fitted: TyreCompound): TyreCompound | null {
  if (surface.stableDrySurface) return null;
  if (fitted === "WET") {
    // On the tail of a shower, avoid buying an intermediate set for a single
    // drying lap. The dry exit above stays open as soon as the surface allows.
    if (surface.rainCoverage === 0 && !surface.sustainedForecastRain && surface.strategicWetness < 0.22) return "WET";
    if (surface.heavyCoverage >= 0.25 || surface.standingWater >= 0.15 || surface.strategicWetness >= 0.45) return "WET";
    return "INTERMEDIATE";
  }
  if (fitted === "INTERMEDIATE") {
    const deepWater = surface.heavyCoverage >= 0.65 && (surface.strategicWetness >= 0.52 || surface.heavyRainCoverage >= 0.65);
    return deepWater ? "WET" : "INTERMEDIATE";
  }
  return surface.recommendedWetCompound;
}

export function wetCompound(weather: WeatherState, fitted?: TyreCompound) {
  const surface = weatherSurfaceSignal({ weather, trackWetness: weather.trackWetness });
  return fitted ? targetWetCompound(surface, fitted) : surface.recommendedWetCompound;
}
