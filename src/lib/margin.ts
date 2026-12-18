// LCL quote calculator, following the DAILY MARGIN LAT sheet (one tab per origin port).
// All the fixed rates are here, so they can be changed in one place.

export type Terms = "FOB" | "EXW" | "FCA";
export const TERMS: Terms[] = ["FOB", "EXW", "FCA"];

/** Suggested sell = grand total cost + this %. */
export const MARKUP_PCT = 15;
/** Default USD rate, as used in the sheet. Reps can change it per quote. */
export const DEFAULT_FX = 97;

/** Fixed destination charges in INR. */
export const FIXED = {
  thcBuyPerCbm: 750,
  cfsBuyPerCbm: 350,
  thcSellPerCbm: 925,
  thcSellMin: 1325,
  cfsSellPerCbm: 650,
  cfsSellMin: 2500,
  doSellPerShipment: 1500,
  weighmentPerShipment: 350,
  chcPerCbm: 200,
  chcPerTon: 200,
};

/** Origin charges in USD per port: [per CBM, per shipment]. */
export const ORIGIN: Record<string, { label: string; buy: [number, number]; sell: [number, number] }> = {
  shanghai: { label: "Shanghai", buy: [7, 50], sell: [17, 95] },
  shenzhen: { label: "Shenzhen", buy: [8, 80], sell: [17, 120] },
  ningbo: { label: "Ningbo", buy: [10, 65], sell: [17, 120] },
};

export function originTariff(pol: string) {
  const p = pol.toLowerCase();
  const key = Object.keys(ORIGIN).find((k) => p.includes(k) || (k === "shenzhen" && p.includes("shekou")));
  return key ? ORIGIN[key] : null;
}

/** Amounts that are worked out automatically but can be typed over. */
export type OvKey =
  | "originBuy" | "thcBuy" | "cfsBuy"
  | "exwSell" | "originSell" | "freightSell" | "thcSell" | "cfsSell" | "doSell" | "weighment" | "chc";
export const OV_KEYS: OvKey[] = ["originBuy", "thcBuy", "cfsBuy", "exwSell", "originSell", "freightSell", "thcSell", "cfsSell", "doSell", "weighment", "chc"];

export interface LclInput {
  pol: string;
  terms: Terms;
  cbm: number;
  weightKg: number;
  shipments: number;
  fx: number;
  /** USD per CBM. */
  freightBuy: number;
  /** USD, EXW only. */
  pickupBuy: number;
  /** Typed-over amounts (totals, not per CBM; freightSell is per CBM and may be negative). */
  ov: Partial<Record<OvKey, number>>;
}

const up = (v: number) => Math.ceil(Math.round(v * 1000) / 1000);

export function calcLcl(i: LclInput) {
  const t = originTariff(i.pol);
  const cbm = Math.max(0, i.cbm || 0);
  const n = Math.max(1, Math.round(i.shipments || 1));
  const fx = Math.max(0, i.fx || 0);
  const pick = (k: OvKey, auto: number) => {
    const v = i.ov[k];
    return v != null && Number.isFinite(v) ? v : auto;
  };
  const exw = i.terms !== "FOB";

  // ---- Buy (USD), then INR ----
  const freightBuyTotal = (i.freightBuy || 0) * cbm;
  const pickupBuy = i.terms === "EXW" ? i.pickupBuy || 0 : 0;
  const auto = {
    originBuy: t ? t.buy[0] * cbm + t.buy[1] * n : 0,
    thcBuy: FIXED.thcBuyPerCbm * cbm,
    cfsBuy: FIXED.cfsBuyPerCbm * cbm,
  };
  const originBuy = pick("originBuy", auto.originBuy);
  const totalBuyUsd = freightBuyTotal + pickupBuy + originBuy;
  const totalBuyInr = totalBuyUsd * fx;
  const thcBuy = pick("thcBuy", auto.thcBuy);
  const cfsBuy = pick("cfsBuy", auto.cfsBuy);
  const grandCost = totalBuyInr + thcBuy + cfsBuy;
  const target = grandCost * (1 + MARKUP_PCT / 100);

  // ---- Sell ----
  const sellAuto = {
    // EXW / FCA: pickup + origin buy passed on at cost (whole dollars); the margin is made overall.
    exwSell: exw ? up(pickupBuy + originBuy) : 0,
    originSell: !exw && t ? t.sell[0] * cbm + t.sell[1] * n : 0,
    thcSell: Math.max(FIXED.thcSellPerCbm * cbm, FIXED.thcSellMin),
    cfsSell: Math.max(FIXED.cfsSellPerCbm * cbm, FIXED.cfsSellMin),
    doSell: FIXED.doSellPerShipment * n,
    weighment: FIXED.weighmentPerShipment * n,
    chc: Math.max(FIXED.chcPerCbm * cbm, FIXED.chcPerTon * ((i.weightKg || 0) / 1000)),
  };
  const exwSell = exw ? pick("exwSell", sellAuto.exwSell) : 0;
  const originSell = exw ? 0 : pick("originSell", sellAuto.originSell);
  const thcSell = pick("thcSell", sellAuto.thcSell);
  const cfsSell = pick("cfsSell", sellAuto.cfsSell);
  const doSell = pick("doSell", sellAuto.doSell);
  const weighment = pick("weighment", sellAuto.weighment);
  const chc = pick("chc", sellAuto.chc);
  const otherSellInr = (exwSell + originSell) * fx + thcSell + cfsSell + doSell + weighment + chc;

  // Lowest freight per CBM that still reaches grand total + markup, in whole dollars. It can be
  // negative ("minus freight", paid back to the client) when the local charges already cover it.
  const suggestedFreightSell = cbm > 0 && fx > 0 ? up((target - otherSellInr) / fx / cbm) || 0 : 0;
  const freightSell = pick("freightSell", suggestedFreightSell);
  const freightSellTotal = freightSell * cbm;
  const totalSellUsd = exwSell + originSell + freightSellTotal;
  const grandSell = otherSellInr + freightSellTotal * fx;
  const profit = grandSell - grandCost;

  return {
    tariff: t,
    shipments: n,
    auto: { ...auto, ...sellAuto, freightSell: suggestedFreightSell },
    buy: { freightBuyTotal, pickupBuy, originBuy, totalBuyUsd, totalBuyInr, thcBuy, cfsBuy },
    grandCost,
    target,
    sell: { exwSell, originSell, freightSell, freightSellTotal, totalSellUsd, thcSell, cfsSell, doSell, weighment, chc },
    grandSell,
    profit,
    /** Profit as % over the grand total (cost), as in "15% over grand total". */
    marginPct: grandCost > 0 ? (profit / grandCost) * 100 : 0,
  };
}
