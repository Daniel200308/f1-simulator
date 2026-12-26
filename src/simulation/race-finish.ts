import type { RaceCarState, RaceStatus } from "@/domain/race";

/** Retirements are classified as out and never hold the chequered flag open. */
export function classifiedFieldHasFinished(cars: readonly RaceCarState[]): boolean {
  return cars
    .filter((car) => car.incidentStatus !== "RETIRED")
    .every((car) => car.finished && car.finishTime !== null);
}

/** The circuit layer closes after classification. Individual finishers clear sooner. */
export function shouldShowDriverMarkers(status: RaceStatus): boolean {
  return status !== "FINISHED";
}


export function hasLiveMarker(car: Pick<RaceCarState, "finished" | "incidentStatus">): boolean {
  return !car.finished && car.incidentStatus !== "RETIRED";
}
