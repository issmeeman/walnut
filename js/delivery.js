import { INSIGHTS } from "./insights-data.js";

export const DELIVERY_FALLBACK = {
  avgPay: 9.92,
  lowPay: 8.21,
  highPay: 12.6,
  deliveries: 594,
  dashes: 106,
};

function finiteStats(raw) {
  if (!raw || typeof raw !== "object") return null;
  const avgPay = Number(raw.avgPay);
  const lowPay = Number(raw.lowPay);
  const highPay = Number(raw.highPay);
  const deliveries = Number(raw.deliveries);
  const dashes = Number(raw.dashes);
  if (![avgPay, lowPay, highPay, deliveries, dashes].every(Number.isFinite)) return null;
  if (!(avgPay > 0) || !(lowPay > 0) || highPay < lowPay || deliveries < 1 || dashes < 1) return null;
  return { avgPay, lowPay, highPay, deliveries, dashes };
}

export function currentDeliveryStats() {
  return finiteStats(INSIGHTS?.deliveryStats) || { ...DELIVERY_FALLBACK };
}

export function payForOrders(orders, stats = currentDeliveryStats()) {
  const n = Math.max(0, Number(orders) || 0);
  const low = Math.round(n * stats.lowPay);
  const high = Math.max(low, Math.round(n * stats.highPay));
  return { low, high, label: `~$${low}–$${high}` };
}
