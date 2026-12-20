// LCL quote calculator, following the DAILY MARGIN LAT sheet (one tab per origin port).
// Every rate below is only a starting value: the rep can type over any of them per quote.

export type Terms = "FOB" | "EXW" | "FCA";
export const TERMS: Terms[] = ["FOB", "EXW", "FCA"];

/** Suggested sell = grand total cost + this %. The rep can change it per quote. */
export const MARKUP_PCT = 15;
/** Freight is bought per box: box rate ÷ this many CBM = freight buy per CBM. Editable per quote. */
export const BOX_CBM = 70;
/** Default USD rate, as used in the sheet. Reps can change it per quote. */
export const DEFAULT_FX = 97;

/** Fixed charges in INR. */
export const FIXED = {
  thcBuyCbm: 750,
  cfsBuyCbm: 350,
  ediPerShipment: 350, // EDI filing (buy)
  thcSellCbm: 925,
  thcSellMin: 1325,
  cfsSellCbm: 650,
  cfsSellMin: 2500,
  doPerShipment: 1500,
  weighmentPerShipment: 350,
  chc: 200, // per CBM or per ton, whichever is higher
};

/** Origin charges in USD per port: [per CBM, per shipment]. */
export const ORIGIN: Record<string, { label: string; buy: [number, number]; sell: [number, number]; names: string[] }> = {
  shanghai: { label: "Shanghai", buy: [7, 50], sell: [17, 95], names: ["shanghai", "shangai", "shanghi", "sha"] },
  shenzhen: { label: "Shenzhen", buy: [8, 80], sell: [17, 120], names: ["shenzhen", "shenzen", "shenzhan", "szx", "shekou", "yantian"] },
  ningbo: { label: "Ningbo", buy: [10, 65], sell: [17, 120], names: ["ningbo", "ningpo", "nbo"] },
};
export const ORIGIN_PORTS = Object.values(ORIGIN).map((o) => o.label);

export function originTariff(pol: string) {
  const p = pol.toLowerCase().replace(/[^a-z ]/g, " ").trim();
  if (!p) return null;
  const words = p.split(/\s+/);
  return Object.values(ORIGIN).find((o) => o.names.some((nm) => (nm.length <= 3 ? words.includes(nm) : p.includes(nm)))) ?? null;
}

/**
 * Rates that start from a default and can be typed over. All are per CBM or per shipment,
 * except exwSell (a total) and freightSell (per CBM, may be negative = "minus freight").
 */
export type OvKey =
  | "originBuyCbm" | "originBuyShip" | "originSellCbm" | "originSellShip"
  | "thcBuyCbm" | "cfsBuyCbm" | "edi"
  | "exwSell" | "freightSell" | "thcSellCbm" | "cfsSellCbm" | "doSell" | "weighment" | "chc";
export const OV_KEYS: OvKey[] = [
  "originBuyCbm", "originBuyShip", "originSellCbm", "originSellShip", "thcBuyCbm", "cfsBuyCbm", "edi",
  "exwSell", "freightSell", "thcSellCbm", "cfsSellCbm", "doSell", "weighment", "chc",
];
export const SELL_KEYS: OvKey[] = ["originSellCbm", "originSellShip", "exwSell", "freightSell", "thcSellCbm", "cfsSellCbm", "doSell", "weighment", "chc"];

export interface LclInput {
  pol: string;
  terms: Terms;
  cbm: number;
  weightKg: number;
  shipments: number;
  fx: number;
  /** USD per box (container); freight buy per CBM = boxRate ÷ boxCbm. */
  boxRate: number;
  /** CBM per box, normally 70. */
  boxCbm: number;
  /** Suggested sell = grand total + this %. */
  markupPct: number;
  /** USD, EXW only. */
  pickupBuy: number;
  ov: Partial<Record<OvKey, number>>;
}

const up = (v: number) => Math.ceil(Math.round(v * 1000) / 1000);

export function calcLcl(i: LclInput) {
  const t = originTariff(i.pol);
  const cbm = Math.max(0, i.cbm || 0);
  const n = Math.max(1, Math.round(i.shipments || 1));
  const tons = Math.max(0, i.weightKg || 0) / 1000;
  const fx = Math.max(0, i.fx || 0);
  const exw = i.terms !== "FOB";
  const pick = (k: OvKey, auto: number) => {
    const v = i.ov[k];
    return v != null && Number.isFinite(v) ? v : auto;
  };

  // ---- Rates (defaults, then what the rep typed) ----
  const auto: Record<OvKey, number> = {
    originBuyCbm: t?.buy[0] ?? 0,
    originBuyShip: t?.buy[1] ?? 0,
    originSellCbm: t?.sell[0] ?? 0,
    originSellShip: t?.sell[1] ?? 0,
    thcBuyCbm: FIXED.thcBuyCbm,
    cfsBuyCbm: FIXED.cfsBuyCbm,
    edi: FIXED.ediPerShipment,
    exwSell: 0, // worked out below
    freightSell: 0, // worked out below
    thcSellCbm: FIXED.thcSellCbm,
    cfsSellCbm: FIXED.cfsSellCbm,
    doSell: FIXED.doPerShipment,
    weighment: FIXED.weighmentPerShipment,
    chc: FIXED.chc,
  };
  const r = Object.fromEntries(Object.entries(auto).map(([k, v]) => [k, pick(k as OvKey, v)])) as Record<OvKey, number>;

  // ---- Buy ----
  const boxCbm = i.boxCbm > 0 ? i.boxCbm : BOX_CBM;
  const freightBuy = (i.boxRate || 0) / boxCbm; // exact, as the sheet does (=3200/70)
  const freightBuyTotal = freightBuy * cbm;
  const pickupBuy = i.terms === "EXW" ? i.pickupBuy || 0 : 0;
  const originBuy = r.originBuyCbm * cbm + r.originBuyShip * n;
  const totalBuyUsd = freightBuyTotal + pickupBuy + originBuy;
  const totalBuyInr = totalBuyUsd * fx;
  const thcBuy = r.thcBuyCbm * cbm;
  const cfsBuy = r.cfsBuyCbm * cbm;
  const edi = r.edi * n;
  const grandCost = totalBuyInr + thcBuy + cfsBuy + edi;
  const markupPct = Number.isFinite(i.markupPct) && i.markupPct >= 0 ? i.markupPct : MARKUP_PCT;
  const target = grandCost * (1 + markupPct / 100);

  // ---- Sell ----
  // EXW / FCA: pickup + origin buy passed on at cost (whole dollars); the margin is made overall.
  auto.exwSell = exw ? up(pickupBuy + originBuy) : 0;
  const exwSell = exw ? pick("exwSell", auto.exwSell) : 0;
  const originSell = exw ? 0 : r.originSellCbm * cbm + r.originSellShip * n;
  const thcSell = Math.max(r.thcSellCbm * cbm, FIXED.thcSellMin);
  const cfsSell = Math.max(r.cfsSellCbm * cbm, FIXED.cfsSellMin);
  const doSell = r.doSell * n;
  const weighment = r.weighment * n;
  const chc = r.chc * Math.max(cbm, tons);
  const otherSellInr = (exwSell + originSell) * fx + thcSell + cfsSell + doSell + weighment + chc;

  // Lowest freight per CBM that still reaches grand total + markup, in whole dollars. It can be
  // negative ("minus freight", paid back to the client) when the local charges already cover it.
  auto.freightSell = cbm > 0 && fx > 0 ? up((target - otherSellInr) / fx / cbm) || 0 : 0;
  const freightSell = pick("freightSell", auto.freightSell);
  const freightSellTotal = freightSell * cbm;
  const totalSellUsd = exwSell + originSell + freightSellTotal;
  const grandSell = otherSellInr + freightSellTotal * fx;
  const profit = grandSell - grandCost;

  return {
    tariff: t,
    shipments: n,
    auto,
    rates: { ...r, exwSell, freightSell },
    markupPct,
    buy: { freightBuy, freightBuyTotal, pickupBuy, originBuy, totalBuyUsd, totalBuyInr, thcBuy, cfsBuy, edi },
    grandCost,
    target,
    sell: { exwSell, originSell, freightSell, freightSellTotal, totalSellUsd, thcSell, cfsSell, doSell, weighment, chc },
    grandSell,
    profit,
    /** Profit as % over the grand total (cost), as in "15% over grand total". */
    marginPct: grandCost > 0 ? (profit / grandCost) * 100 : 0,
  };
}
