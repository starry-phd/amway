/** 電池在資料庫以 0.1 顆為單位存整數，畫面與 API 用「顆」。 */
export const UNITS_PER_BATTERY = 10;
export const INITIAL_UNITS = 6 * UNITS_PER_BATTERY;

export const toUnits = (batteries: unknown) => {
  const value = Number(batteries);
  return Number.isFinite(value) ? Math.round(value * UNITS_PER_BATTERY) : 0;
};
export const toBatteries = (units: unknown) => {
  const value = Number(units);
  return Number.isFinite(value) ? Math.round(value) / UNITS_PER_BATTERY : 0;
};
export const formatBatteries = (batteries: unknown) => String(toBatteries(toUnits(batteries)));
