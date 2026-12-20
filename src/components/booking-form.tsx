"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { fetchClientOptions } from "@/app/actions/options";
import type { ClientOption } from "@/lib/data";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { saveBooking } from "@/app/actions/bookings";
import { calcBooking, inr, type Booking } from "@/lib/bookings";
import { BOX_CBM, calcLcl, DEFAULT_FX, FIXED, MARKUP_PCT, ORIGIN_PORTS, SELL_KEYS, TERMS, type OvKey, type Terms } from "@/lib/margin";
import { COMMON_PORTS, CONTAINER_LABELS, money, suggestedQuote, validity, type ContainerType, type Currency, type Direction, type Rate } from "@/lib/rates";
import { formatDate } from "@/lib/dates";
import { LazyClientPicker } from "./lazy-client-picker";
import { Sheet } from "./log-sheet";

type RateLite = Pick<Rate, "origin" | "destination" | "container_type" | "buy_rate" | "currency" | "valid_until">;

const CURRENCIES: Currency[] = ["USD", "INR", "EUR"];
const LOADS: ContainerType[] = ["LCL", "20GP", "40GP", "40HC"];
/** Empty field = 0 for the sums, but stays empty on screen. */
const n = (v: string) => (v.trim() === "" ? 0 : Number(v) || 0);
const s = (v: number | null | undefined) => (v == null || v === 0 ? "" : String(v));
/** Up to 2 decimals, no trailing zeros. */
const fmt = (v: number) => String(Math.round(v * 100) / 100);
const usd = (v: number) => `$${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Math.round(v * 100) / 100)}`;

export function BookingForm({
  booking,
  rates,
  markupPct,
  lastFx,
  today,
}: {
  booking: Booking | null;
  rates: RateLite[];
  markupPct: number;
  /** Exchange rate used last time per currency, to start from. */
  lastFx: Partial<Record<Currency, number>>;
  today: string;
}) {
  const router = useRouter();
  const d = booking?.details ?? null;
  const [clientId, setClientId] = useState(booking?.client_id ?? null);
  const [clientName, setClientName] = useState(booking?.client_name ?? "");
  const [picking, setPicking] = useState(false);
  // Suggestions from the rep's client list while typing the client name (loaded on first focus).
  const [clientOptions, setClientOptions] = useState<ClientOption[] | null>(null);
  const [clientFocus, setClientFocus] = useState(false);
  const [direction, setDirection] = useState<Direction>(booking?.direction ?? "import");
  const [pol, setPol] = useState(booking?.pol ?? "");
  const [pod, setPod] = useState(booking?.pod ?? (booking ? "" : "Nhava Sheva"));
  const [type, setType] = useState<ContainerType>(booking?.container_type ?? "LCL");
  const [qty, setQty] = useState(s(booking?.quantity));
  const [currency, setCurrency] = useState<Currency>(booking?.currency ?? "USD");
  const [fx, setFx] = useState(booking ? String(booking.exchange_rate) : String(lastFx.USD ?? DEFAULT_FX));
  // Containers (FCL)
  const [buy, setBuy] = useState(s(booking?.buy_rate));
  const [sell, setSell] = useState(s(booking?.sell_rate));
  const [otherCost, setOtherCost] = useState(d ? "" : s(booking?.other_cost_inr));
  const [otherSale, setOtherSale] = useState(d ? "" : s(booking?.other_sale_inr));
  // LCL margin sheet
  const [terms, setTerms] = useState<Terms>(d?.terms ?? "FOB");
  const [weight, setWeight] = useState(s(d?.weightKg));
  const [shipments, setShipments] = useState(String(d?.shipments ?? 1));
  const [boxRate, setBoxRate] = useState(s(d?.boxRate));
  const [boxCbm, setBoxCbm] = useState(String(d?.boxCbm ?? BOX_CBM));
  const [markup, setMarkup] = useState(String(d?.markupPct ?? MARKUP_PCT));
  const [pickupBuy, setPickupBuy] = useState(s(d?.pickupBuy));
  const [ov, setOv] = useState<Partial<Record<OvKey, string>>>(() =>
    Object.fromEntries(Object.entries(d?.ov ?? {}).map(([k, v]) => [k, String(v)])),
  );

  const [bookedDate, setBookedDate] = useState(booking?.booked_date ?? today);
  const [notes, setNotes] = useState(booking?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const clientMatches = useMemo(() => {
    const q = clientName.trim().toLowerCase();
    if (!clientOptions || !q || clientId) return [];
    const starts = (c: ClientOption) => (c.company.toLowerCase().startsWith(q) ? 0 : 1);
    return clientOptions
      .filter((c) => [c.company, c.contact_person, c.area].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => starts(a) - starts(b) || a.company.localeCompare(b.company))
      .slice(0, 6);
  }, [clientOptions, clientName, clientId]);

  function loadClients() {
    setClientFocus(true);
    if (clientOptions) return;
    fetchClientOptions().then(setClientOptions).catch(() => setClientOptions([]));
  }

  function chooseClient(c: ClientOption) {
    setClientId(c.id);
    setClientName(c.company);
    setClientFocus(false);
  }

  const lclMode = type === "LCL";
  const fxCur: Currency = lclMode ? "USD" : currency;
  const rateFx = fxCur === "INR" ? 1 : n(fx);
  const ovNum = Object.fromEntries(Object.entries(ov).map(([k, v]) => [k, n(v ?? "")])) as Partial<Record<OvKey, number>>;
  const lclIn = { pol, terms, cbm: n(qty), weightKg: n(weight), shipments: n(shipments) || 1, fx: rateFx, boxRate: n(boxRate), boxCbm: n(boxCbm) || BOX_CBM, markupPct: markup.trim() === "" ? MARKUP_PCT : n(markup), pickupBuy: n(pickupBuy), ov: ovNum };
  const lcl = calcLcl(lclIn);
  const fcl = calcBooking({ quantity: n(qty), exchange_rate: rateFx, buy_rate: n(buy), sell_rate: n(sell), other_cost_inr: n(otherCost), other_sale_inr: n(otherSale) });
  const result = lclMode
    ? { sale: lcl.grandSell, cost: lcl.grandCost, profit: lcl.profit, marginPct: lcl.marginPct }
    : fcl;
  const unit = lclMode ? "CBM" : "container";

  // A rate on the Rates tab for this route and container, newest validity first.
  const match = useMemo(() => {
    const a = pol.trim().toLowerCase(), b = pod.trim().toLowerCase();
    if (!a || !b) return null;
    return rates
      .filter((r) => r.origin.trim().toLowerCase() === a && r.destination.trim().toLowerCase() === b && r.container_type === type)
      .sort((x, y) => y.valid_until.localeCompare(x.valid_until))[0] ?? null;
  }, [rates, pol, pod, type]);

  function applyRate(r: RateLite) {
    if (lclMode) {
      setBoxRate(fmt(r.buy_rate * (n(boxCbm) || BOX_CBM)));
      return;
    }
    setCurrency(r.currency);
    if (r.currency !== currency) setFx(s(lastFx[r.currency]));
    setBuy(String(r.buy_rate));
    if (!sell) setSell(String(suggestedQuote(r.buy_rate, markupPct)));
  }

  function chooseCurrency(c: Currency) {
    if (c === currency) return;
    setCurrency(c);
    setFx(c === "INR" ? "1" : s(lastFx[c]));
  }

  const setO = (k: OvKey, v: string) => setOv((o) => ({ ...o, [k]: v }));
  const resetO = (k: OvKey) => setOv((o) => { const c = { ...o }; delete c[k]; return c; });
  const resetSells = () => setOv((o) => {
    const c = { ...o };
    for (const k of SELL_KEYS) delete c[k];
    return c;
  });

  function save(status: "quoted" | "booked") {
    setError(null);
    start(async () => {
      const res = await saveBooking({
        id: booking?.id, status, clientId, clientName, direction, pol, pod, containerType: type,
        quantity: n(qty), currency: fxCur, exchangeRate: rateFx,
        ...(lclMode
          ? { lcl: { terms, weightKg: n(weight), shipments: n(shipments) || 1, boxRate: lclIn.boxRate, boxCbm: lclIn.boxCbm, markupPct: lclIn.markupPct, pickupBuy: n(pickupBuy), ov: ovNum } }
          : { buyRate: n(buy), sellRate: n(sell), otherCostInr: n(otherCost), otherSaleInr: n(otherSale) }),
        quoteDate: booking?.quote_date ?? today, bookedDate: status === "booked" ? bookedDate : null, notes,
      });
      if (res.error) setError(res.error);
      else router.push(`/bookings?tab=${status === "booked" ? "booked" : "quotes"}`);
    });
  }

  // ---- Margin sheet layout: label | Buy | Sell, like the Excel ----
  const COLS = "grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] gap-2";
  /**
   * One amount box. With `k` it starts from the default rate and can be typed over
   * (orange border, ↺ puts the default back); without `k` it's a plain field.
   */
  const cell = ({ k, cur, value, onChange, note, label }: { k?: OvKey; cur: "$" | "₹"; value?: string; onChange?: (v: string) => void; note?: string; label: string }) => {
    const typed = k != null && ov[k] != null;
    const shown = k ? (typed ? ov[k]! : fmt(lcl.auto[k])) : value ?? "";
    return (
      <div className="min-w-0">
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted">{cur}</span>
          <input
            className={`input min-h-10 pr-2 pl-5 text-right text-sm tabular-nums ${typed ? "border-amber-400" : ""}`}
            inputMode="decimal"
            value={shown}
            placeholder="0"
            onChange={(e) => (k ? setO(k, e.target.value) : onChange?.(e.target.value))}
            aria-label={label}
          />
        </div>
        <div className="mt-0.5 flex min-h-4 items-center justify-end gap-1 text-[10px] leading-none text-muted">
          {typed && (
            <button type="button" onClick={() => resetO(k!)} className="font-semibold text-brand" aria-label={`${label}: back to ${cur}${fmt(lcl.auto[k!])}`}>
              ↺ {cur}{fmt(lcl.auto[k!])}
            </button>
          )}
          {note && !typed && <span className="truncate">{note}</span>}
        </div>
      </div>
    );
  };
  const blank = <div />;
  const row = (label: string, hint: string | null, buyCell: ReactNode, sellCell: ReactNode) => (
    <div className={`${COLS} items-start py-1`}>
      <div className="min-w-0 pt-6">
        <p className="text-sm leading-tight">{label}</p>
        {hint && <p className="mt-0.5 text-[10px] leading-tight text-muted">{hint}</p>}
      </div>
      {[["Buy", buyCell], ["Sell", sellCell]].map(([side, c]) =>
        c === blank ? (
          <div key={side as string} />
        ) : (
          // "Buy" / "Sell" written above every box, so it's clear on a narrow phone.
          <div key={side as string} className="min-w-0">
            <p className={`mb-0.5 text-right text-[10px] font-semibold ${side === "Buy" ? "text-muted" : "text-brand"}`}>{side as string}</p>
            {c}
          </div>
        ),
      )}
    </div>
  );
  const totalRow = (label: string, buyText: string | null, sellText: string | null, opts: { strong?: boolean; tone?: string } = {}) => (
    <div className={`${COLS} items-center py-2 text-sm ${opts.strong ? "font-bold" : "text-muted"}`}>
      <span className="min-w-0">{label}</span>
      <span className={`text-right tabular-nums ${opts.tone ?? ""}`}>{buyText ?? ""}</span>
      <span className="text-right tabular-nums">{sellText ?? ""}</span>
    </div>
  );
  const head = (title: string) => <p className="pt-3 pb-1 text-[11px] font-bold tracking-wide text-muted uppercase">{title}</p>;
  const nShip = lcl.shipments;

  return (
    <div className="space-y-4 p-4 pb-40">
      <section className="card space-y-3 p-4">
        <div>
          <label className="label" htmlFor="client">Client</label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                id="client"
                className="input"
                value={clientName}
                autoComplete="off"
                onFocus={loadClients}
                onBlur={() => setClientFocus(false)}
                onChange={(e) => { setClientName(e.target.value); setClientId(null); setClientFocus(true); }}
                placeholder="Start typing a client name"
              />
              {clientFocus && clientMatches.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface shadow-lg">
                  {clientMatches.map((c) => (
                    <li key={c.id}>
                      {/* onMouseDown so the pick happens before the field loses focus */}
                      <button type="button" className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left active:bg-bg" onMouseDown={(e) => { e.preventDefault(); chooseClient(c); }}>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.company}</span>
                        {c.area && <span className="max-w-[40%] shrink-0 truncate text-xs text-muted">{c.area}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button type="button" className="btn-secondary shrink-0 px-3" onClick={() => setPicking(true)} aria-label="Pick from my clients"><Users size={18} /></button>
          </div>
          {clientId ? (
            <p className="mt-1 text-xs text-green-700">From your client list</p>
          ) : clientName.trim() && clientOptions && clientFocus && clientMatches.length === 0 ? (
            <p className="mt-1 text-xs text-muted">Not in your client list. It will be saved as typed.</p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-line/60 p-1">
          {(["import", "export"] as Direction[]).map((x) => (
            <button key={x} type="button" onClick={() => setDirection(x)} className={`min-h-9 rounded-lg text-sm font-semibold capitalize ${direction === x ? "bg-surface shadow-sm" : "text-muted"}`}>{x}</button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="pol">POL</label>
            <input id="pol" className="input" list="booking-ports" value={pol} onChange={(e) => setPol(e.target.value)} placeholder="Shanghai" />
          </div>
          <div>
            <label className="label" htmlFor="pod">POD</label>
            <input id="pod" className="input" list="booking-ports" value={pod} onChange={(e) => setPod(e.target.value)} placeholder="Nhava Sheva" />
          </div>
        </div>
        <datalist id="booking-ports">{COMMON_PORTS.map((p) => <option key={p} value={p} />)}</datalist>
        {lclMode && (
          <div className="-mt-1 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">POL:</span>
            {ORIGIN_PORTS.map((p) => (
              <button key={p} type="button" className="chip min-h-8 text-xs" data-on={lcl.tariff?.label === p} onClick={() => setPol(p)}>{p}</button>
            ))}
          </div>
        )}

        <div>
          <span className="label">Load</span>
          <div className="flex flex-wrap gap-2">
            {LOADS.map((t) => <button key={t} type="button" className="chip" data-on={type === t} onClick={() => setType(t)}>{CONTAINER_LABELS[t]}</button>)}
          </div>
        </div>

        <div className={lclMode ? "grid grid-cols-3 gap-2" : ""}>
          <div>
            <label className="label" htmlFor="qty">{lclMode ? "CBM" : "Number of containers"}</label>
            <input id="qty" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder={lclMode ? "4.5" : "e.g. 2"} />
          </div>
          {lclMode && (
            <>
              <div>
                <label className="label" htmlFor="weight">Weight (kg)</label>
                <input id="weight" className="input" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="for CHC" />
              </div>
              <div>
                <label className="label" htmlFor="ships">Shipments</label>
                <input id="ships" className="input" inputMode="numeric" value={shipments} onChange={(e) => setShipments(e.target.value)} />
              </div>
            </>
          )}
        </div>

        {lclMode && (
          <div>
            <span className="label">Terms</span>
            <div className="flex gap-2">
              {TERMS.map((t) => <button key={t} type="button" className="chip" data-on={terms === t} onClick={() => setTerms(t)}>{t}</button>)}
            </div>
          </div>
        )}
      </section>

      {lclMode ? (
        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Margin sheet</h2>
            <label className="ml-auto flex items-center gap-1 text-xs text-muted">
              Margin
              <input className="input min-h-9 w-12 px-1.5 text-center text-sm" inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value)} aria-label="Margin % for the suggestion" />
              %
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              1 USD = ₹
              <input className="input min-h-9 w-16 px-2 text-sm" inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value)} aria-label="Exchange rate" />
            </label>
          </div>

          {match && (
            <div className="mt-2 flex items-center gap-2 rounded-xl bg-bg p-3 text-xs">
              <p className="min-w-0 flex-1">
                Rates tab: <b>{money(match.buy_rate, match.currency)}</b> per CBM
                <span className={validity(match.valid_until, today) === "expired" ? " text-red-600" : " text-muted"}> · valid till {formatDate(match.valid_until)}</span>
              </p>
              <button type="button" className="btn-secondary min-h-9 shrink-0 px-3 text-xs" onClick={() => applyRate(match)}>Use</button>
            </div>
          )}

          {head("Freight (USD)")}
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_4.5rem] items-end gap-2 py-1">
            <p className="min-w-0 pb-2 text-sm leading-tight">Box rate <span className="text-[10px] text-muted">÷ CBM per box</span></p>
            <div className="min-w-0">
              <p className="mb-0.5 text-right text-[10px] font-semibold text-muted">Buy / box</p>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted">$</span>
                <input className="input min-h-10 pr-2 pl-5 text-right text-sm tabular-nums" inputMode="decimal" value={boxRate} placeholder="3000" onChange={(e) => setBoxRate(e.target.value)} aria-label="Box rate" />
              </div>
            </div>
            <div className="min-w-0">
              <p className="mb-0.5 text-right text-[10px] font-semibold text-muted">÷ CBM</p>
              <input className="input min-h-10 px-2 text-right text-sm tabular-nums" inputMode="decimal" value={boxCbm} onChange={(e) => setBoxCbm(e.target.value)} aria-label="CBM per box" />
            </div>
          </div>
          {row(
            "Freight / CBM",
            lcl.auto.freightSell < 0
              ? `Lowest for ${fmt(lcl.markupPct)}%: minus $${fmt(-lcl.auto.freightSell)} (paid back to client)`
              : `Lowest for ${fmt(lcl.markupPct)}%: $${fmt(lcl.auto.freightSell)}`,
            <div className="min-w-0 rounded-lg bg-bg px-1 py-2 text-right text-sm font-semibold tabular-nums">
              ${fmt(lcl.buy.freightBuy)}
              {lcl.buy.freightBuyTotal > 0 && <p className="text-[10px] font-normal text-muted">{usd(lcl.buy.freightBuyTotal)}</p>}
            </div>,
            cell({ k: "freightSell", cur: "$", label: "Freight sell per CBM", note: lcl.sell.freightSellTotal ? usd(lcl.sell.freightSellTotal) : undefined }),
          )}

          {head(`Origin (USD)${lcl.tariff ? ` · ${lcl.tariff.label} rates` : ""}`)}
          {!lcl.tariff && <p className="text-[11px] text-amber-700">No set rates for this POL. Pick Shanghai, Shenzhen or Ningbo above, or type the rates.</p>}
          {terms === "EXW" && row("Pickup", null, cell({ cur: "$", value: pickupBuy, onChange: setPickupBuy, label: "Pickup buy" }), blank)}
          {row("Origin / CBM", null,
            cell({ k: "originBuyCbm", cur: "$", label: "Origin buy per CBM", note: lcl.buy.originBuy ? `total ${usd(lcl.buy.originBuy)}` : undefined }),
            terms === "FOB" ? cell({ k: "originSellCbm", cur: "$", label: "Origin sell per CBM", note: lcl.sell.originSell ? `total ${usd(lcl.sell.originSell)}` : undefined }) : blank)}
          {row("Origin / shipment", nShip > 1 ? `× ${nShip} shipments` : null,
            cell({ k: "originBuyShip", cur: "$", label: "Origin buy per shipment" }),
            terms === "FOB" ? cell({ k: "originSellShip", cur: "$", label: "Origin sell per shipment" }) : blank)}
          {terms !== "FOB" && row(`${terms} sell`, `${terms === "EXW" ? "Pickup + origin" : "Origin"} buy at cost`, blank, cell({ k: "exwSell", cur: "$", label: `${terms} sell` }))}
          {totalRow("Total USD", usd(lcl.buy.totalBuyUsd), usd(lcl.sell.totalSellUsd), { strong: true })}
          {totalRow(`In ₹ at ${fmt(rateFx)}`, inr(lcl.buy.totalBuyInr), inr(lcl.sell.totalSellUsd * rateFx))}

          {head("Destination (₹)")}
          {row("THC / CBM", `Sell min ₹${FIXED.thcSellMin}`,
            cell({ k: "thcBuyCbm", cur: "₹", label: "THC buy per CBM", note: inr(lcl.buy.thcBuy) }),
            cell({ k: "thcSellCbm", cur: "₹", label: "THC sell per CBM", note: inr(lcl.sell.thcSell) }))}
          {row("CFS / CBM", `Sell min ₹${FIXED.cfsSellMin}`,
            cell({ k: "cfsBuyCbm", cur: "₹", label: "CFS buy per CBM", note: inr(lcl.buy.cfsBuy) }),
            cell({ k: "cfsSellCbm", cur: "₹", label: "CFS sell per CBM", note: inr(lcl.sell.cfsSell) }))}
          {row("DO / shipment", null, blank, cell({ k: "doSell", cur: "₹", label: "DO per shipment", note: nShip > 1 ? inr(lcl.sell.doSell) : undefined }))}
          {row("Weighment / shipment", null, blank, cell({ k: "weighment", cur: "₹", label: "Weighment per shipment", note: nShip > 1 ? inr(lcl.sell.weighment) : undefined }))}
          {row("CHC", `Per CBM or per ton, whichever is higher${n(weight) ? "" : " (add weight above)"}`, blank, cell({ k: "chc", cur: "₹", label: "CHC rate", note: inr(lcl.sell.chc) }))}

          {head("Fixed charges (₹)")}
          {row("EDI filing / shipment", null, cell({ k: "edi", cur: "₹", label: "EDI filing per shipment", note: nShip > 1 ? inr(lcl.buy.edi) : undefined }), blank)}

          <div className="mt-2 border-t border-line">
            {totalRow("Grand total", inr(lcl.grandCost), inr(lcl.grandSell), { strong: true })}
            {totalRow(`Grand total + ${fmt(lcl.markupPct)}%`, inr(lcl.target), null, { tone: "text-brand font-semibold" })}
          </div>
          {SELL_KEYS.some((k) => ov[k] != null) && (
            <button type="button" className="mt-1 text-xs font-semibold text-brand" onClick={resetSells}>Use all suggested sell rates</button>
          )}
        </section>
      ) : (
        <section className="card space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {CURRENCIES.map((c) => <button key={c} type="button" className="chip" data-on={currency === c} onClick={() => chooseCurrency(c)}>{c}</button>)}
            {currency !== "INR" && (
              <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
                1 {currency} = ₹
                <input className="input min-h-9 w-20 px-2 text-sm" inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value)} placeholder="85" aria-label="Exchange rate" />
              </label>
            )}
          </div>
          {match && (
            <div className="flex items-center gap-2 rounded-xl bg-bg p-3 text-xs">
              <p className="min-w-0 flex-1">
                Rates tab: <b>{money(match.buy_rate, match.currency)}</b> per {unit}
                <span className={validity(match.valid_until, today) === "expired" ? " text-red-600" : " text-muted"}> · valid till {formatDate(match.valid_until)}</span>
              </p>
              <button type="button" className="btn-secondary min-h-9 shrink-0 px-3 text-xs" onClick={() => applyRate(match)}>Use</button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label" htmlFor="buy">Buy rate / {unit}</label>
              <input id="buy" className="input" inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="label" htmlFor="sell">Quoted / {unit}</label>
              <input id="sell" className="input" inputMode="decimal" value={sell} onChange={(e) => setSell(e.target.value)} placeholder="0" />
            </div>
          </div>
          {n(buy) > 0 && (
            <button type="button" className="text-xs font-semibold text-brand" onClick={() => setSell(String(suggestedQuote(n(buy), markupPct)))}>
              Suggest quote (buy + {markupPct}%): {money(suggestedQuote(n(buy), markupPct), currency)}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label" htmlFor="ocost">Other costs (₹)</label>
              <input id="ocost" className="input" inputMode="decimal" value={otherCost} onChange={(e) => setOtherCost(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="label" htmlFor="osale">Other charges billed (₹)</label>
              <input id="osale" className="input" inputMode="decimal" value={otherSale} onChange={(e) => setOtherSale(e.target.value)} placeholder="0" />
            </div>
          </div>
        </section>
      )}

      <section className="card p-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div><p className="font-bold tabular-nums">{inr(result.sale)}</p><p className="text-[11px] text-muted">Sale</p></div>
          <div><p className="font-bold tabular-nums">{inr(result.cost)}</p><p className="text-[11px] text-muted">Cost</p></div>
          <div>
            <p className={`font-bold tabular-nums ${result.profit < 0 ? "text-red-600" : "text-green-700"}`}>{inr(result.profit)}</p>
            <p className="text-[11px] text-muted">Profit</p>
          </div>
        </div>
        <p className={`mt-3 text-center text-2xl font-bold tabular-nums ${result.profit < 0 ? "text-red-600" : ""}`}>{result.marginPct.toFixed(1)}% <span className="text-sm font-medium text-muted">over cost</span></p>
        {fxCur !== "INR" && !rateFx && <p className="mt-2 text-center text-xs text-red-600">Enter the exchange rate to see rupee amounts.</p>}
      </section>

      <section className="card space-y-3 p-4">
        {booking?.status === "booked" && (
          <div>
            <label className="label" htmlFor="bdate">Booked on</label>
            <input id="bdate" type="date" className="input" max={today} value={bookedDate} onChange={(e) => setBookedDate(e.target.value || today)} />
          </div>
        )}
        <div>
          <label className="label" htmlFor="notes">Notes</label>
          <textarea id="notes" className="input min-h-20 py-2" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Commodity, HBL, shipping line…" />
        </div>
      </section>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-line bg-surface/95 p-3 backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-2 gap-2">
          <button className="btn-secondary" disabled={pending} onClick={() => save("quoted")}>{booking?.status === "booked" ? "Move to quotes" : "Save quote"}</button>
          <button className="btn-primary" disabled={pending} onClick={() => save("booked")}>{pending ? "Saving…" : booking?.status === "booked" ? "Save booking" : "Final booking"}</button>
        </div>
      </div>

      {picking && (
        <Sheet title="Pick a client" onClose={() => setPicking(false)}>
          <LazyClientPicker autoFocus onPick={(c) => { setClientId(c.id); setClientName(c.company); setPicking(false); }} />
        </Sheet>
      )}
    </div>
  );
}

