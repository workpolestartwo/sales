"use client";

import { useMemo, useState, useTransition } from "react";
import { fetchClientOptions } from "@/app/actions/options";
import type { ClientOption } from "@/lib/data";
import { useRouter } from "next/navigation";
import { RotateCcw, Users } from "lucide-react";
import { saveBooking } from "@/app/actions/bookings";
import { calcBooking, inr, type Booking } from "@/lib/bookings";
import { calcLcl, DEFAULT_FX, FIXED, MARKUP_PCT, TERMS, type OvKey, type Terms } from "@/lib/margin";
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
  const [freightBuy, setFreightBuy] = useState(s(d?.freightBuy));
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
  const lclIn = { pol, terms, cbm: n(qty), weightKg: n(weight), shipments: n(shipments) || 1, fx: rateFx, freightBuy: n(freightBuy), pickupBuy: n(pickupBuy), ov: ovNum };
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
      setFreightBuy(String(r.buy_rate));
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
    for (const k of ["exwSell", "originSell", "freightSell", "thcSell", "cfsSell", "doSell", "weighment", "chc"] as OvKey[]) delete c[k];
    return c;
  });

  function save(status: "quoted" | "booked") {
    setError(null);
    start(async () => {
      const res = await saveBooking({
        id: booking?.id, status, clientId, clientName, direction, pol, pod, containerType: type,
        quantity: n(qty), currency: fxCur, exchangeRate: rateFx,
        ...(lclMode
          ? { lcl: { terms, weightKg: n(weight), shipments: n(shipments) || 1, freightBuy: n(freightBuy), pickupBuy: n(pickupBuy), ov: ovNum } }
          : { buyRate: n(buy), sellRate: n(sell), otherCostInr: n(otherCost), otherSaleInr: n(otherSale) }),
        quoteDate: booking?.quote_date ?? today, bookedDate: status === "booked" ? bookedDate : null, notes,
      });
      if (res.error) setError(res.error);
      else router.push(`/bookings?tab=${status === "booked" ? "booked" : "quotes"}`);
    });
  }

  /** A worked-out amount the rep can type over; ↺ puts the automatic value back. */
  const amount = ({ k, label, hint, cur }: { k: OvKey; label: string; hint?: string; cur: "$" | "₹" }) => {
    const auto = lcl.auto[k];
    const typed = ov[k] != null;
    return (
      <div className="flex items-center gap-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="text-sm">{label}</p>
          {hint && <p className="text-[11px] text-muted">{hint}</p>}
        </div>
        {typed && (
          <button type="button" className="grid size-8 shrink-0 place-items-center rounded-full text-muted" onClick={() => resetO(k)} aria-label={`Back to ${cur}${fmt(auto)}`} title={`Back to ${cur}${fmt(auto)}`}>
            <RotateCcw size={14} />
          </button>
        )}
        <div className="relative w-28 shrink-0">
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted">{cur}</span>
          <input
            className={`input min-h-10 pl-6 text-right tabular-nums ${typed ? "border-amber-400" : ""}`}
            inputMode="decimal"
            value={typed ? ov[k] : fmt(auto)}
            onChange={(e) => setO(k, e.target.value)}
            aria-label={label}
          />
        </div>
      </div>
    );
  };

  const line = ({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) => (
    <div className={`flex items-center justify-between py-1.5 text-sm ${strong ? "font-bold" : ""}`}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <span className={`tabular-nums ${tone ?? ""}`}>{value}</span>
    </div>
  );

  const per = lcl.shipments > 1 ? ` × ${lcl.shipments} shipments` : "/shipment";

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
        <>
          {/* ---------------- BUY ---------------- */}
          <section className="card p-4">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-sm font-bold">Buy</h2>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                1 USD = ₹
                <input className="input min-h-9 w-20 px-2 text-sm" inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value)} aria-label="Exchange rate" />
              </label>
            </div>

            {match && (
              <div className="my-2 flex items-center gap-2 rounded-xl bg-bg p-3 text-xs">
                <p className="min-w-0 flex-1">
                  Rates tab: <b>{money(match.buy_rate, match.currency)}</b> per CBM
                  <span className={validity(match.valid_until, today) === "expired" ? " text-red-600" : " text-muted"}> · valid till {formatDate(match.valid_until)}</span>
                </p>
                <button type="button" className="btn-secondary min-h-9 shrink-0 px-3 text-xs" onClick={() => applyRate(match)}>Use</button>
              </div>
            )}

            <div className="divide-y divide-line">
              <div className="flex items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">Freight buy / CBM</p>
                  <p className="text-[11px] text-muted">{n(qty) > 0 && n(freightBuy) > 0 ? `${usd(lcl.buy.freightBuyTotal)} for ${n(qty)} CBM` : "USD per CBM"}</p>
                </div>
                <div className="relative w-28 shrink-0">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted">$</span>
                  <input className="input min-h-10 pl-6 text-right tabular-nums" inputMode="decimal" value={freightBuy} onChange={(e) => setFreightBuy(e.target.value)} placeholder="0" aria-label="Freight buy per CBM" />
                </div>
              </div>
              {terms === "EXW" && (
                <div className="flex items-center gap-2 py-1.5">
                  <p className="min-w-0 flex-1 text-sm">Pickup buy</p>
                  <div className="relative w-28 shrink-0">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted">$</span>
                    <input className="input min-h-10 pl-6 text-right tabular-nums" inputMode="decimal" value={pickupBuy} onChange={(e) => setPickupBuy(e.target.value)} placeholder="0" aria-label="Pickup buy" />
                  </div>
                </div>
              )}
              {amount({ k: "originBuy", cur: "$", label: "Origin buy", hint: lcl.tariff ? `${lcl.tariff.label}: $${lcl.tariff.buy[0]}/CBM + $${lcl.tariff.buy[1]}${per}` : "No fixed rate for this port, enter it" })}
              {line({ label: "Total buy (USD)", value: usd(lcl.buy.totalBuyUsd), strong: true })}
              {line({ label: `Total buy (INR) at ₹${fmt(rateFx)}`, value: inr(lcl.buy.totalBuyInr) })}
              {amount({ k: "thcBuy", cur: "₹", label: "THC total", hint: `₹${FIXED.thcBuyPerCbm}/CBM` })}
              {amount({ k: "cfsBuy", cur: "₹", label: "CFS total", hint: `₹${FIXED.cfsBuyPerCbm}/CBM` })}
              {line({ label: "Grand total", value: inr(lcl.grandCost), strong: true })}
              {line({ label: `Grand total + ${MARKUP_PCT}% (aim to sell at)`, value: inr(lcl.target), tone: "text-brand font-semibold" })}
            </div>
          </section>

          {/* ---------------- SELL ---------------- */}
          <section className="card p-4">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-sm font-bold">Sell</h2>
              {OV_SELL.some((k) => ov[k] != null) && (
                <button type="button" className="text-xs font-semibold text-brand" onClick={resetSells}>Use all suggestions</button>
              )}
            </div>
            <div className="divide-y divide-line">
              {terms === "FOB" ? (
                amount({ k: "originSell", cur: "$", label: "Origin sell", hint: lcl.tariff ? `${lcl.tariff.label}: $${lcl.tariff.sell[0]}/CBM + $${lcl.tariff.sell[1]}${per}` : "No fixed rate for this port, enter it" })
              ) : (
                amount({ k: "exwSell", cur: "$", label: `${terms} sell`, hint: `Suggested: ${terms === "EXW" ? "pickup + " : ""}origin buy at cost` })
              )}
              {amount({ k: "freightSell", cur: "$", label: "Freight sell / CBM", hint: lcl.auto.freightSell < 0
                  ? `Lowest keeping ${MARKUP_PCT}%: minus $${fmt(-lcl.auto.freightSell)}/CBM (paid back to client)`
                  : `Lowest keeping ${MARKUP_PCT}% over grand total: $${fmt(lcl.auto.freightSell)}` })}
              {line({ label: "Total sell (USD)", value: usd(lcl.sell.totalSellUsd), strong: true })}
              {amount({ k: "thcSell", cur: "₹", label: "THC sell", hint: `₹${FIXED.thcSellPerCbm}/CBM, min ₹${FIXED.thcSellMin}` })}
              {amount({ k: "cfsSell", cur: "₹", label: "CFS sell", hint: `₹${FIXED.cfsSellPerCbm}/CBM, min ₹${FIXED.cfsSellMin}` })}
              {amount({ k: "doSell", cur: "₹", label: "DO", hint: `₹${FIXED.doSellPerShipment}${per}` })}
              {amount({ k: "weighment", cur: "₹", label: "Weighment", hint: `₹${FIXED.weighmentPerShipment}${per}` })}
              {amount({ k: "chc", cur: "₹", label: "CHC", hint: `₹${FIXED.chcPerCbm}/CBM or ₹${FIXED.chcPerTon}/ton, whichever is higher${n(weight) ? "" : " (add weight)"}` })}
              {line({ label: "Grand sell", value: inr(lcl.grandSell), strong: true })}
            </div>
          </section>
        </>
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

const OV_SELL: OvKey[] = ["exwSell", "originSell", "freightSell", "thcSell", "cfsSell", "doSell", "weighment", "chc"];
