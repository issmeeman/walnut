import { INSIGHTS } from "./insights-data.js";
import { THIN_HOUR } from "./insight-gate.js";

/**
 * The one line this hour has earned. Weather on the card is optional and
 * unused unless a rebuild finds a real weather effect. A thinner hour keeps
 * the broader slice and says so.
 */
export function insightView(parts, wx, data = INSIGHTS) {
  if (!parts || !data?.cards?.length) return null;
  const matches = data.cards.filter((card) => matchesCard(card, parts, wx));
  if (!matches.length) return null;
  matches.sort((a, b) => b.specificity - a.specificity || Math.abs(b.diff) - Math.abs(a.diff));
  const card = matches[0];
  const hourN = card.hourN?.[String(parts.hour)] ?? 0;
  const thin = hourN < THIN_HOUR;
  let detail = card.detail;
  if (thin) detail += " · this hour is thin";
  else if (card.waiting === "less" || card.waiting === "more") detail += `, from ${card.waiting} waiting`;
  return {
    id: card.id,
    headline: card.headline,
    detail,
    thin,
  };
}

function matchesCard(card, parts, wx) {
  if (card.dow && !card.dow.includes(parts.dow)) return false;
  if (card.hours && !card.hours.includes(parts.hour)) return false;
  if (card.weather && !weatherOk(card.weather, wx)) return false;
  return true;
}

function weatherOk(need, wx) {
  if (!wx || !Number.isFinite(Number(wx.tempF))) return false;
  const temp = Number(wx.tempF);
  const wet = Boolean(wx.rain || wx.snow || wx.ice || (wx.pop || 0) >= 50 || (wx.precipIn || 0) >= 0.01);
  const windy = Number(wx.windMph) >= 12;
  if (need.cold === true && !(temp < 45)) return false;
  if (need.cold === false && temp < 45) return false;
  if (need.wet === true && !wet) return false;
  if (need.wet === false && wet) return false;
  if (need.windy === true && !windy) return false;
  if (need.windy === false && windy) return false;
  return true;
}
