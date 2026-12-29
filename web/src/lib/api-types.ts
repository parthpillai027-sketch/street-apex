import type { CarId } from "@apex/shared";

export interface Profile {
  id: string;
  username: string;
  isGuest: boolean;
  selectedCar: CarId;
  liveries: Record<CarId, number>;
  races: number;
  wins: number;
  podiums: number;
  bestLapMs: number | null;
}
export interface LapRow {
  rank: number;
  username: string;
  house: boolean;
  you: boolean;
  carId: CarId;
  lapMs: number;
  sectors: number[];
  mode: "solo" | "race";
  at: string;
}
export interface WinRow {
  rank: number;
  username: string;
  house: boolean;
  you: boolean;
  carId: CarId;
  wins: number;
  podiums: number;
  races: number;
}
export interface LapSaved {
  rank: number;
  personalBest: boolean;
}
