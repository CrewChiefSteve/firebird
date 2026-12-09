"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { fmtClock, fmtDate, fmtH, money, todayIso } from "./util";

/** Unpaid hours per person. Everyone can look; only the payer (Jennifer) can mark hours paid. */
export function Payroll({ canPay }: { canPay: boolean }) {
  const board = useQuery(api.clock.board);
  const receipts = useQuery(api.receipts.list);
  const markPaid = useMutation(api.clock.markPaid);
  const setReimbursed = useMutation(api.receipts.setReimbursed);
  const reimburseAll = useMutation(api.receipts.reimburseAll);
  const [cashMsg, setCashMsg] = useState("");
  const payments = useQuery(api.payments.list);
  const addPayment = useMutation(api.payments.add);
  const removePayment = useMutation(api.payments.remove);
  const settle = useMutation(api.payments.settle);
  const rules = useQuery(api.credits.rules);
  const addRule = useMutation(api.credits.addRule);
  const stopRule = useMutation(api.credits.stopRule);
  const [pay, setPay] = useState({ who: "", amount: "", date: todayIso(), note: "", kind: "payment" as "payment" | "credit", monthly: false });
  const [payMsg, setPayMsg] = useState("");
  const [through, setThrough] = useState(todayIso());
  const [msg, setMsg] = useState("");
  if (!board) return <div className="shop-loading">Loading…</div>;
  const { crew, sessions } = board;
  const clockers = crew.filter((c) => c.canClock);

  // Anyone who isn't the payer can be owed for receipts; the payer's own buys enter the book settled.
  const owedTo = crew.filter((c) => !c.canPay);
  const allOwed = (receipts ?? []).filter((r) => !r.reimbursed && owedTo.some((c) => c.short === r.who));
  const owedTotal = allOwed.reduce((a, r) => a + r.total, 0);

  // Bottom line: wages through the chosen date plus unpaid receipts, per person and all together.
  const [ty, tm, td] = through.split("-").map(Number);
  const throughCutoff = new Date(ty, tm - 1, td, 23, 59, 59).getTime();
  // One calculation for everyone's balance: unpaid hours up to a cutoff, plus unpaid receipts, less payments on account.
  const balance = (c: (typeof crew)[number], cutoff: number) => {
    const min = c.canClock ? sessions.filter((s) => s.who === c.short && !s.paid && s.start <= cutoff).reduce((a, s) => a + s.minutes, 0) : 0;
    const wages = (min / 60) * c.rate;
    const cash = (receipts ?? []).filter((r) => r.who === c.short && !r.reimbursed && !c.canPay).reduce((a, r) => a + r.total, 0);
    const paidSoFar = (payments ?? []).filter((p) => p.who === c.short && !p.applied).reduce((a, p) => a + p.amount, 0);
    return { c, min, wages, cash, paidSoFar, total: wages + cash - paidSoFar };
  };
  const payout = crew.map((c) => balance(c, throughCutoff)).filter((p) => p.total !== 0 || p.paidSoFar > 0 || p.c.canClock);
  const grand = payout.reduce((a, p) => ({ min: a.min + p.min, wages: a.wages + p.wages, cash: a.cash + p.cash, paidSoFar: a.paidSoFar + p.paidSoFar, total: a.total + p.total }), { min: 0, wages: 0, cash: 0, paidSoFar: 0, total: 0 });
  const payable = crew.filter((c) => !c.canPay);
  // A credit comes off what the giver is owed, so a crew member can enter their own; payments are the payer's.
  const me = board.me;
  const canCredit = (who: string) => canPay || who === me.short;
  const formWho = canPay ? payable : payable.filter((c) => c.short === me.short);
  const showForm = formWho.length > 0;
  const kind = canPay ? pay.kind : "credit";
  const payerName = crew.find((c) => c.canPay)?.name ?? "Jennifer";
  const activeRules = (rules ?? []).filter((r) => !r.stopped);
  const ordinal = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th"}`;
  const entry = (p: NonNullable<typeof payments>[number]) =>
    p.kind === "credit" ? `${nameOf(p.who)} credited ${payerName} ${money(p.amount)}${p.rule ? " (monthly)" : ""}` : `${nameOf(p.who)} got ${money(p.amount)}`;
  const openPayments = (payments ?? []).filter((p) => !p.applied);
  const settledPayments = (payments ?? []).filter((p) => p.applied);
  const nameOf = (short: string) => crew.find((c) => c.short === short)?.name ?? short;
  const owe = (n: number) => (n < 0 ? `${money(-n)} credit` : money(n));

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    const who = pay.who || formWho[0]?.short;
    const amount = parseFloat(pay.amount.replace(/[$,]/g, ""));
    if (!who || !(amount > 0)) return;
    try {
      if (kind === "credit" && pay.monthly) {
        const day = Number(pay.date.slice(8));
        if (day > 28) return setPayMsg("Monthly credits post on day 1 to 28, so every month has that day. Pick an earlier date.");
        const n = await addRule({ who, amount, note: pay.note, day, start: pay.date.slice(0, 7) });
        setPayMsg(`${nameOf(who)} credits ${payerName} ${money(amount)} on the ${ordinal(day)} of every month.${n > 0 ? ` Posted ${n} so far.` : ""}`);
      } else {
        await addPayment({ who, amount, date: pay.date, note: pay.note, kind });
        setPayMsg(kind === "credit" ? `Recorded a ${money(amount)} credit from ${nameOf(who)} to ${payerName}.` : `Recorded ${money(amount)} paid to ${nameOf(who)}.`);
      }
      setPay((p) => ({ ...p, amount: "", note: "", monthly: false }));
    } catch (err) {
      setPayMsg(err instanceof Error ? err.message.replace(/^[\s\S]*Uncaught Error: /, "").split("\n")[0] : String(err));
    }
  }

  return (
    <>
    <section className="panel">
      <header><h2>Payroll</h2><span className="hint">{canPay ? "wages owed for hours · receipts are below · pay through a date, then mark it" : "wages owed for hours · receipts are below · Jennifer marks these paid"}</span></header>
      <div className="bd">
        {canPay && <div className="row">
          <label className="f">Paid through<input type="date" value={through} onChange={(e) => setThrough(e.target.value)} /></label>
          <span className="hint" style={{ alignSelf: "end" }}>{msg}</span>
        </div>}
        <div className="pay-grid">
          {clockers.map((c) => {
            const mine = sessions.filter((s) => s.who === c.short);
            const unpaid = mine.filter((s) => !s.paid);
            const paidMin = mine.filter((s) => s.paid).reduce((a, s) => a + s.minutes, 0);
            // Every unpaid hour, not just through the date, so the card matches its own entry list below.
            // Hours only: receipts have their own card below, and Total Payout adds the two together.
            const { min: unpaidMin, wages, paidSoFar } = balance(c, Infinity);
            const onAccount = Math.min(paidSoFar, wages);
            const hoursOwed = Math.round((wages - onAccount) * 100) / 100;
            const extra = Math.round((paidSoFar - onAccount) * 100) / 100;
            const dueMin = unpaid.filter((s) => s.start <= throughCutoff).reduce((a, s) => a + s.minutes, 0);
            const due = Math.round((dueMin / 60) * c.rate * 100) / 100;
            // Marking hours paid closes out open payments against these wages, so only the difference changes hands.
            const credit = Math.min(paidSoFar, due);
            const hand = Math.round((due - credit) * 100) / 100;
            const upTo = through.slice(5).replace("-", "/");
            return (
              <div className="pay" key={c.short} style={{ ["--pc" as string]: c.color }}>
                <div className="who">{c.name}</div>
                <div className="big"><span className="num">{money(hoursOwed)}</span> <small>owed for hours</small></div>
                <div className="m">{money(wages)} for {fmtH(unpaidMin)} hrs{c.rate ? ` at ${money(c.rate)}/hr` : ""}</div>
                {!c.rate && <div className="m">No hourly rate set for {c.name} yet.</div>}
                {onAccount > 0 && <div className="m">− {money(onAccount)} already paid or credited on account</div>}
                {extra > 0 && <div className="m">{money(extra)} more was paid or credited than these hours. It comes off the receipts in Total Payout.</div>}
                <div className="m">{fmtH(paidMin)} hrs already paid · {mine.length} entries</div>
                {canPay && <button className="btn primary" disabled={dueMin === 0} onClick={async () => {
                  const why = credit > 0 ? `\n\nThat's ${money(due)} in wages less ${money(credit)} already paid or credited on ${c.name}'s account, which gets closed out.` : "";
                  if (!confirm(`Paid ${c.name} ${money(hand)} for ${fmtH(dueMin)} hrs through ${through}?${why}`)) return;
                  const n = await markPaid({ who: c.short, through, cutoff: throughCutoff });
                  setMsg(`Paid ${c.name} ${money(hand)}${credit > 0 ? ` (${money(due)} less ${money(credit)} already paid or credited)` : ""}. Marked ${n} entr${n === 1 ? "y" : "ies"} paid.`);
                }}>{hand === 0 && credit > 0 ? `Hours through ${upTo} already covered, mark paid` : `Paid ${money(hand)} through ${upTo}`}</button>}
                <div className="log" style={{ marginTop: 10 }}>
                  {unpaid.length === 0 && <div className="empty">Nothing outstanding.</div>}
                  {unpaid.map((s) => (
                    <div className="r" key={s._id}><i /><div>{s.phase}{s.note && <span className="m"> · {s.note}</span>}</div><div className="num">{fmtClock(s.minutes)}</div><div className="m">{fmtDate(s.start)}{c.rate ? ` · ${money((s.minutes / 60) * c.rate)}` : ""}</div></div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>

    <section className="panel">
      <header><h2>Cash Reimbursements</h2><span className="hint">{owedTotal > 0 ? `${money(owedTotal)} owed across the crew` : "all square"} · {canPay ? "pay a line or the whole table, then clear it" : "Jennifer clears these when she pays"}</span></header>
      <div className="bd">
        {!receipts && <div className="shop-loading">Loading receipts…</div>}
        {cashMsg && <div className="hint" style={{ marginLeft: 0 }}>{cashMsg}</div>}
        {receipts && (
          <div className="cash-grid">
            {owedTo.map((c) => {
              const rows = receipts.filter((r) => r.who === c.short && !r.reimbursed).sort((a, b) => a.date.localeCompare(b.date));
              const total = rows.reduce((a, r) => a + r.total, 0);
              const last = receipts.filter((r) => r.who === c.short && r.reimbursed && r.reimbursedAt).sort((a, b) => (b.reimbursedAt ?? 0) - (a.reimbursedAt ?? 0))[0];
              return (
                <div className="pay cash" key={c.short} style={{ ["--pc" as string]: c.color }}>
                  <div className="who">{c.name}</div>
                  <div className="big"><span className="num">{money(total)}</span> <small>{rows.length === 0 ? "nothing owed" : `owed on ${rows.length} receipt${rows.length === 1 ? "" : "s"}`}</small></div>
                  {last?.reimbursedAt && <div className="m">Last paid {fmtDate(last.reimbursedAt)}</div>}
                  {rows.length > 0 && (
                    <div className="ledger-wrap"><table className="ledger">
                      <thead><tr><th>Date</th><th>Vendor</th><th>For</th><th></th><th className="num">Amount</th>{canPay && <th></th>}</tr></thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r._id}>
                            <td className="num">{r.date.slice(5).replace("-", "/")}</td>
                            <td>{r.vendor || "—"}</td>
                            <td><span className="m">{[r.phase, r.note].filter(Boolean).join(" · ")}</span></td>
                            <td>{r.url ? <a className="scan" href={r.url} target="_blank" rel="noreferrer">{r.kind === "pdf" ? "PDF" : <img src={r.url} alt="receipt" />}</a> : null}</td>
                            <td className="num">{money(r.total)}</td>
                            {canPay && <td><button className="btn quiet" style={{ padding: "3px 8px" }} title="Paid this one" onClick={() => setReimbursed({ id: r._id, reimbursed: true })}>Paid</button></td>}
                          </tr>
                        ))}
                        <tr className="tot"><td colSpan={4}><b>Total to pay {c.name}</b></td><td className="num"><b>{money(total)}</b></td>{canPay && <td></td>}</tr>
                      </tbody>
                    </table></div>
                  )}
                  {canPay && rows.length > 0 && <button className="btn primary" onClick={async () => {
                    if (!confirm(`Paid ${c.name} ${money(total)} for ${rows.length} receipt${rows.length === 1 ? "" : "s"}? This clears the table.`)) return;
                    const n = await reimburseAll({ who: c.short });
                    setCashMsg(`Paid ${c.name} ${money(total)}. Cleared ${n} receipt${n === 1 ? "" : "s"}.`);
                  }}>Paid {c.name} {money(total)}, clear it</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>

    <section className="panel">
      <header><h2>Total Payout</h2><span className="hint">hours through {through.slice(5).replace("-", "/")} plus unpaid receipts · pay the right-hand column</span></header>
      <div className="bd">
        <div className="ledger-wrap"><table className="ledger payout">
          <thead><tr><th>Who</th><th className="num">Hours</th><th className="num">Rate</th><th className="num">Wages</th><th className="num">Receipts</th><th className="num">Paid &amp; credits</th><th className="num">Still owed</th>{canPay && <th></th>}</tr></thead>
          <tbody>
            {payout.map(({ c, min, wages, cash, paidSoFar, total }) => (
              <tr key={c.short}>
                <td><b>{c.name}</b></td>
                <td className="num">{c.canClock ? fmtH(min) : "—"}</td>
                <td className="num">{c.rate ? `${money(c.rate)}/hr` : "—"}</td>
                <td className="num">{money(wages)}</td>
                <td className="num">{money(cash)}</td>
                <td className="num">{paidSoFar > 0 ? `−${money(paidSoFar)}` : "—"}</td>
                <td className="num"><b>{owe(total)}</b></td>
                {canPay && <td>{(wages + cash + paidSoFar) > 0 && <button className="btn quiet" style={{ padding: "3px 8px" }} title="Paid in full: clears hours, receipts, payments and credits" onClick={async () => {
                  if (!confirm(`Settle up with ${c.name}? That marks hours through ${through} paid, clears ${c.name}'s receipts, and closes out ${money(paidSoFar)} in payments and credits. Only do this once ${c.name} is paid in full.`)) return;
                  await settle({ who: c.short, through, cutoff: throughCutoff });
                  setPayMsg(`Settled up with ${c.name}.`);
                }}>Settled up</button>}</td>}
              </tr>
            ))}
            <tr className="tot grand"><td><b>Total payout</b></td><td className="num"><b>{fmtH(grand.min)}</b></td><td></td><td className="num"><b>{money(grand.wages)}</b></td><td className="num"><b>{money(grand.cash)}</b></td><td className="num"><b>{grand.paidSoFar > 0 ? `−${money(grand.paidSoFar)}` : "—"}</b></td><td className="num"><b>{owe(grand.total)}</b></td>{canPay && <td></td>}</tr>
          </tbody>
        </table></div>
        {payMsg && <div className="hint" style={{ marginLeft: 0 }}>{payMsg}</div>}
        {showForm && (
          <form className="row" onSubmit={recordPayment} style={{ flexWrap: "wrap", alignItems: "end" }}>
            {canPay && <label className="f">Kind<select value={pay.kind} onChange={(e) => setPay((p) => ({ ...p, kind: e.target.value as "payment" | "credit", monthly: false }))}><option value="payment">Payment to crew</option><option value="credit">Credit to {payerName}</option></select></label>}
            <label className="f">{kind === "credit" ? "Credit from" : "Paid to"}<select value={pay.who || formWho[0]?.short || ""} onChange={(e) => setPay((p) => ({ ...p, who: e.target.value }))}>{formWho.map((c) => <option key={c.short} value={c.short}>{c.name}</option>)}</select></label>
            <label className="f">Amount<input inputMode="decimal" required value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value }))} placeholder={kind === "credit" ? "1000" : "500"} /></label>
            <label className="f">{kind === "credit" && pay.monthly ? "First month" : "Date"}<input type="date" value={pay.date} onChange={(e) => setPay((p) => ({ ...p, date: e.target.value }))} /></label>
            <label className="f">Note<input value={pay.note} onChange={(e) => setPay((p) => ({ ...p, note: e.target.value }))} placeholder={kind === "credit" ? "shop rent, printers" : "check #, Venmo, cash"} /></label>
            {kind === "credit" && <label className="f" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" checked={pay.monthly} onChange={(e) => setPay((p) => ({ ...p, monthly: e.target.checked }))} />Every month</label>}
            <button className="btn primary" type="submit">{kind === "credit" ? (pay.monthly ? "Start monthly credit" : "Record credit") : "Record payment"}</button>
          </form>
        )}
        {activeRules.length > 0 && (
          <div className="log">
            {activeRules.map((r) => (
              <div className="r" key={r._id}><i /><div>{nameOf(r.who)} credits {payerName} {money(r.amount)} on the {ordinal(r.day)} of every month{r.note && <span className="m"> · {r.note}</span>}</div><div className="m">since {fmtDate(new Date(r.start + "-01T12:00").getTime()).replace(/ \d+$/, "")} {r.start.slice(0, 4)}</div>{canCredit(r.who) ? <button className="btn quiet" style={{ padding: "3px 8px" }} title="Stop this monthly credit" onClick={() => { if (confirm(`Stop the monthly ${money(r.amount)} credit from ${nameOf(r.who)}? Months already posted stay on the books.`)) stopRule({ id: r._id }); }}>Stop</button> : <div />}</div>
            ))}
          </div>
        )}
        {openPayments.length > 0 && (
          <div className="log">
            {openPayments.map((p) => (
              <div className="r" key={p._id}><i /><div>{entry(p)}{p.note && <span className="m"> · {p.note}</span>}</div><div className="m">{fmtDate(new Date(p.date + "T12:00").getTime())}</div>{canPay || (p.kind === "credit" && p.who === me.short) ? <button className="btn quiet" style={{ padding: "3px 8px" }} title={p.kind === "credit" ? "Remove this credit" : "Remove this payment"} onClick={() => { if (confirm(p.kind === "credit" ? `Remove the ${money(p.amount)} credit from ${nameOf(p.who)}?${p.rule ? " This month's credit stays off; the monthly credit keeps going." : ""}` : `Remove the ${money(p.amount)} payment to ${nameOf(p.who)}?`)) removePayment({ id: p._id }); }}>✕</button> : <div />}</div>
            ))}
          </div>
        )}
        <div className="hint" style={{ marginLeft: 0 }}>{canPay ? "Paid part of it? Record the payment and it comes off. A credit (shop rent, say) comes off the same way. Paid someone in full? Hit Settled up and their row goes back to zero." : `Payments ${payerName} records come off what's owed. So do credits you give ${payerName}, like shop rent.`}</div>
        {settledPayments.length > 0 && (
          <details>
            <summary>Settled payments &amp; credits ({settledPayments.length})</summary>
            <div className="log">{settledPayments.map((p) => <div className="r" key={p._id}><i /><div>{entry(p)}{p.note && <span className="m"> · {p.note}</span>}</div><div className="m">{fmtDate(new Date(p.date + "T12:00").getTime())}</div><div /></div>)}</div>
          </details>
        )}
      </div>
    </section>
    </>
  );
}
