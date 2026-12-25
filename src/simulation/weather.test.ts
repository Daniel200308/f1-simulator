import { describe, expect, it } from "vitest";

import { CIRCUITS, sectorAtDistance } from "@/simulation/track";
import type { TrackSurfaceZone, WeatherState } from "@/domain/race";
import {
  createSpatialWeather,
  createWeatherScenario,
  effectiveWaterAtDistance,
  forecastAtMinutes,
  raceForecast,
  sectorRainfallAt,
  summarizeWeatherSectors,
  updateSpatialWeather,
  WEATHER_RADAR_CELL_COUNT,
  WEATHER_SECTOR_COUNT,
  WEATHER_SURFACE_ZONE_COUNT,
} from "@/simulation/weather";

function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function expectUnitInterval(value: number): void {
  expect(value).toBeGreaterThanOrEqual(0);
  expect(value).toBeLessThanOrEqual(1);
}

describe("spatial weather", () => {
  it("extends the same radar through the estimated finish without changing the live forecast", () => {
    const circuit = { totalLaps: 52, referenceLapSeconds: 90 };
    const seed = 20_260_712;
    const samples = raceForecast(seed, circuit);
    expect(samples).toHaveLength(53);
    expect(samples[0]).toMatchObject(createSpatialWeather(seed).forecast![0]);
    expect(samples[10]).toMatchObject(createSpatialWeather(seed).forecast![4]);
    expect(samples.at(-1)).toMatchObject({ completedLaps: 52, minutesAhead: 78 });
    expect(samples).toEqual(raceForecast(seed, circuit));
    samples.forEach((point) => expectUnitInterval(point.rainProbability));
  });

  it("moves the race forecast with the simulation clock and remaining distance", () => {
    const seed = 20_260_804;
    const all = raceForecast(seed, { totalLaps: 52, referenceLapSeconds: 90 });
    const live = raceForecast(seed, { totalLaps: 32, referenceLapSeconds: 90 }, 1800);
    const midLap = raceForecast(seed, { totalLaps: 32, referenceLapSeconds: 90 }, 1845, 0.5);
    expect(midLap[0].minutesAhead).toBe(0);
    expect(midLap[1].minutesAhead).toBe(0.75);
    expect(midLap[1].rainProbability).toBe(live[1].rainProbability);
    expect(live).toHaveLength(33);
    for (const point of live) {
      const expected = all[20 + point.completedLaps];
      expect(point.rainProbability).toBe(expected.rainProbability);
      expect(point.rainIntensity).toBe(expected.rainIntensity);
      expect(point.minutesAhead).toBe(point.completedLaps * 1.5);
    }
  });

  it.each(CIRCUITS)("matches the forecast with measured rain at the timing sectors on $name", (circuit) => {
    const seed = 20_260_804;
    const cell = createWeatherScenario(seed).cells[0];
    const time = cell.startSeconds + cell.durationSeconds * cell.buildFraction;
    const options = { trackLengthMeters: circuit.lengthMeters };
    const initial = createSpatialWeather(seed, 0, options);
    const live = updateSpatialWeather(initial, time, seed, options);
    const before = updateSpatialWeather(initial, time - 120, seed, options);
    const point = raceForecast(seed, circuit, time - circuit.referenceLapSeconds)[1];
    expect(live.rainIntensity).toBeGreaterThan(0);
    expect(point.rainIntensity).toBeCloseTo(live.rainIntensity, 10);
    expect(before.forecast![1].rainIntensity).toBeCloseTo(live.rainIntensity, 10);
    const expected = live.sectors!.map((sector) => sector.rainIntensity);
    expect(point.sectorRain).toEqual(expected);
    expect(sectorRainfallAt(seed, time, circuit.lengthMeters)).toEqual(expected);
    for (const zone of live.surfaceZones!) {
      expect(zone.sector).toBe(sectorAtDistance((zone.startDistance + zone.endDistance) / 2, circuit));
    }
  });

  it("creates bounded radar, surface, sector, and forecast data", () => {
    const weather = createSpatialWeather(20_260_712);

    expect(weather.radarCells).toHaveLength(WEATHER_RADAR_CELL_COUNT);
    expect(weather.surfaceZones).toHaveLength(WEATHER_SURFACE_ZONE_COUNT);
    expect(weather.sectors).toHaveLength(WEATHER_SECTOR_COUNT);
    expect(weather.forecast).toHaveLength(5);
    expect(weather.condition).toBe("DRY");
    expect(weather.forecastRainInMinutes === null || weather.forecastRainInMinutes >= 0).toBe(true);

    weather.radarCells?.forEach((cell) => {
      expectUnitInterval(cell.x);
      expectUnitInterval(cell.y);
      expectUnitInterval(cell.rainIntensity);
      expectUnitInterval(cell.rainProbability);
      expect(cell.etaSeconds === null || cell.etaSeconds >= 0).toBe(true);
    });
    weather.surfaceZones?.forEach((zone) => {
      expectUnitInterval(zone.rainIntensity);
      expectUnitInterval(zone.wetness);
      expectUnitInterval(zone.standingWater);
      expectUnitInterval(zone.dryingLine);
      expectUnitInterval(zone.drainage);
      expectUnitInterval(zone.traffic);
    });
    weather.sectors?.forEach((sector) => {
      expectUnitInterval(sector.rainIntensity);
      expectUnitInterval(sector.wetness);
      expectUnitInterval(sector.standingWater);
      expectUnitInterval(sector.dryingLine);
    });
  });

  it("is deterministic for the same seed, time, and inputs", () => {
    const first = createSpatialWeather(7_777, 438, { trafficIntensity: 0.62 });
    const second = createSpatialWeather(7_777, 438, { trafficIntensity: 0.62 });
    expect(first).toEqual(second);

    const firstUpdate = updateSpatialWeather(first, 439, 7_777, { deltaSeconds: 1, trafficIntensity: 0.62 });
    const secondUpdate = updateSpatialWeather(second, 439, 7_777, { deltaSeconds: 1, trafficIntensity: 0.62 });
    expect(firstUpdate).toEqual(secondUpdate);
  });

  it("moves a rain band across the circuit instead of wetting every zone equally", () => {
    const seed = Array.from({ length: 80 }, (_, index) => 20_260_700 + index).find((candidate) => (
      createWeatherScenario(candidate).cells.some((cell) => cell.peakIntensity > 0.55)
    ))!;
    const cell = createWeatherScenario(seed).cells.reduce((strongest, candidate) => candidate.peakIntensity > strongest.peakIntensity ? candidate : strongest);
    const weather = createSpatialWeather(seed, cell.startSeconds + cell.durationSeconds * cell.buildFraction);
    const localRain = weather.surfaceZones?.map((zone) => zone.rainIntensity) ?? [];
    const localWater = weather.surfaceZones?.map((zone) => zone.wetness) ?? [];

    expect(Math.max(...localRain) - Math.min(...localRain)).toBeGreaterThan(0.12);
    expect(Math.max(...localWater) - Math.min(...localWater)).toBeGreaterThan(0.08);
    expect(effectiveWaterAtDistance(weather, 250)).not.toBe(effectiveWaterAtDistance(weather, 3_200));
  });

  it("spreads weather timing, intensity, direction, and archetype across many race seeds", () => {
    const scenarios = Array.from({ length: 256 }, (_, index) => createWeatherScenario(80_000 + index));
    const rainyScenarios = scenarios.filter((scenario) => scenario.kind !== "CLEAR");
    const starts = rainyScenarios.flatMap((scenario) => scenario.cells.map((cell) => cell.startSeconds));
    const peaks = rainyScenarios.flatMap((scenario) => scenario.cells.map((cell) => cell.peakIntensity));
    const directions = rainyScenarios.flatMap((scenario) => scenario.cells.map((cell) => cell.directionRadians));
    const startBuckets = new Set(starts.map((start) => Math.floor(start / 300)));
    const directionQuadrants = new Set(directions.map((direction) => Math.floor(direction / (Math.PI / 2)) % 4));
    const kinds = new Set(scenarios.map((scenario) => scenario.kind));

    expect(startBuckets.size).toBeGreaterThanOrEqual(8);
    expect(Math.min(...peaks)).toBeGreaterThanOrEqual(0.42);
    expect(Math.max(...peaks)).toBeGreaterThan(0.9);
    expect(directionQuadrants).toEqual(new Set([0, 1, 2, 3]));
    expect(kinds.size).toBe(14);
    expect(scenarios.some((scenario) => scenario.kind === "CLEAR")).toBe(true);
    expect(scenarios.some((scenario) => scenario.kind === "SUDDEN_DOWNPOUR" && scenario.cells.some((cell) => cell.buildFraction < 0.16))).toBe(true);
  });

  it("creates short showers, long rain, heavy rain, stop-start spells, and clearing starts", () => {
    const scenarios = Array.from({ length: 512 }, (_, index) => createWeatherScenario(120_000 + index));
    const byKind = new Map(scenarios.map((scenario) => [scenario.kind, scenario]));

    expect(byKind.get("SUNSHOWER")?.cells.every((cell) => cell.durationSeconds >= 520)).toBe(true);
    expect(byKind.get("SUSTAINED_RAIN")?.cells.some((cell) => cell.durationSeconds >= 1_800)).toBe(true);
    expect(byKind.get("HEAVY_SUSTAINED")?.cells.some((cell) => cell.peakIntensity >= 0.72)).toBe(true);
    expect(byKind.get("STOP_START_SHOWERS")?.cells).toHaveLength(3);
    expect(byKind.get("MID_RACE_SHOWERS")?.cells.every((cell) => cell.startSeconds >= 1_250 && cell.startSeconds <= 2_750 + 420)).toBe(true);
    expect(byKind.get("LATE_STORM")?.cells.every((cell) => cell.startSeconds >= 2_300)).toBe(true);
    expect(byKind.get("CLEARING_RAIN")?.cells.some((cell) => cell.startSeconds < 0)).toBe(true);
  });

  it("moves the live sector rainfall profile as a weather cell crosses the circuit", () => {
    const seed = 20_260_804;
    const cell = createWeatherScenario(seed).cells[0];
    const early = summarizeWeatherSectors(createSpatialWeather(seed, cell.startSeconds + cell.durationSeconds * 0.25));
    const developed = summarizeWeatherSectors(createSpatialWeather(seed, cell.startSeconds + cell.durationSeconds * 0.55));
    const earlyRainfall = early.map((sector) => sector.rainIntensity);
    const developedRainfall = developed.map((sector) => sector.rainIntensity);

    expect(new Set(earlyRainfall.map((value) => value.toFixed(3))).size).toBeGreaterThan(1);
    expect(developedRainfall.some((value, index) => Math.abs(value - earlyRainfall[index]) > 0.08)).toBe(true);
  });

  it("dries in clear weather, with drainage and traffic accelerating water removal", () => {
    const dryWeather = createSpatialWeather(91, 1_600);
    const saturatedZones = dryWeather.surfaceZones?.map((zone, index) => ({
      ...zone,
      wetness: 0.82,
      standingWater: 0.32,
      dryingLine: 0.08,
      drainage: index % 2 === 0 ? 0.2 : 0.9,
    } satisfies TrackSurfaceZone)) ?? [];
    const saturated: WeatherState = {
      ...dryWeather,
      rainIntensity: 0,
      trackWetness: 0.82,
      surfaceZones: saturatedZones,
    };

    const noTraffic = updateSpatialWeather(saturated, 1_601, 91, { deltaSeconds: 1, trafficIntensity: 0 });
    const fullTraffic = updateSpatialWeather(saturated, 1_601, 91, { deltaSeconds: 1, trafficIntensity: 1 });
    const noTrafficZones = noTraffic.surfaceZones ?? [];
    const fullTrafficZones = fullTraffic.surfaceZones ?? [];

    expect(mean(fullTrafficZones.map((zone) => zone.wetness))).toBeLessThan(mean(noTrafficZones.map((zone) => zone.wetness)));
    expect(mean(fullTrafficZones.map((zone) => zone.standingWater))).toBeLessThan(mean(noTrafficZones.map((zone) => zone.standingWater)));
    expect(mean(fullTrafficZones.map((zone) => zone.dryingLine))).toBeGreaterThan(mean(noTrafficZones.map((zone) => zone.dryingLine)));
    expect(noTrafficZones[1].wetness).toBeLessThan(noTrafficZones[0].wetness);
    expect(noTrafficZones[1].standingWater).toBeLessThan(noTrafficZones[0].standingWater);

    let drying = saturated;
    for (let second = 1; second <= 60; second += 1) {
      drying = updateSpatialWeather(drying, 1_600 + second, 91, { deltaSeconds: 1, trafficIntensity: 0.55 });
    }
    expect(drying.trackWetness).toBeLessThan(saturated.trackWetness);
    expect(mean((drying.surfaceZones ?? []).map((zone) => zone.standingWater))).toBeLessThan(0.32);
  });

  it("provides stable sector summaries and interpolated forecasts", () => {
    const weather = createSpatialWeather(5_678, 360);
    const sectors = summarizeWeatherSectors(weather);
    const forecast = forecastAtMinutes(weather, 3.5);

    expect(sectors).toHaveLength(WEATHER_SECTOR_COUNT);
    expect(sectors.map((sector) => sector.sector)).toEqual([1, 2, 3]);
    expect(forecast.minutesAhead).toBe(3.5);
    expectUnitInterval(forecast.rainIntensity);
    expectUnitInterval(forecast.rainProbability);
    expectUnitInterval(effectiveWaterAtDistance(weather, -100));
  });
});
