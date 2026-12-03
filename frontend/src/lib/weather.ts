import type { WeatherData, WeatherForecast } from "../api/types";

/** False when the location came back with alerts only, because its forecast request failed. */
export const hasForecast = (w: WeatherData): w is WeatherData & WeatherForecast => !!(w.current && w.next_12h && w.daily && w.badges);
