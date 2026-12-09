"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { buyLink, vendorKey } from "@/lib/buylist";
import { money } from "./util";

const CHECKED_KEY = "firebird-buylist-checked";

/** Everything hot or needed, grouped by store, with a link to buy each part and a button to mark a store's order placed. */
export function BuyList({ parts }: { parts: Doc<"parts">[] }) {
  const carts = useQuery(api.parts.carts);
  const setCart = useMutation(api.parts.setCart);
  const markOrdered = useMutation(api.parts.markOrdered);
  // Ticks live in this browser only: they track what's in the store's cart until the order is placed.
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [cartDraft, setCartDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  useEffect(() => { try { setChecked(JSON.parse(localStorage.getItem(CHECKED_KEY) ?? "{}")); } catch { /* fresh start */ } }, []);
  const tick = (id: Id<"parts">, on: boolean) => setChecked((c) => { const n = { ...c, [id]: on }; if (!on) delete n[id]; localStorage.setItem(CHECKED_KEY, JSON.stringify(n)); return n; });

  const toBuy = parts.filter((p) => p.status === "hot" || p.status === "need");
  const groups = new Map<string, Doc<"parts">[]>();
  for (const p of toBuy) groups.set(vendorKey(p.vendor), [...(groups.get(vendorKey(p.vendor)) ?? []), p]);
  // Biggest order first; parts with no store picked go last.
  const vendors = [...groups.keys()].sort((a, b) => (a === "Not picked yet" ? 1 : b === "Not picked yet" ? -1 : groups.get(b)!.length - groups.get(a)!.length));
  const cost = (ps: Doc<"parts">[]) => ps.reduce((a, p) => a + p.cost * p.qty, 0);
  const hot = toBuy.filter((p) => p.status === "hot");
  const unpriced = toBuy.filter((p) => !p.cost).length;

  return (
    <section className="panel">
      <header><h2>Buy List</h2><span className="hint">hot and need parts by store · open each one, add it to that store&rsquo;s cart, tick it · then mark the store ordered</span></header>
      <div className="bd">
        <div className="m" style={{ marginBottom: 8 }}>
          <b>{money(cost(toBuy))}</b> for {toBuy.length} parts · {money(cost(hot))} of it hot ({hot.length}){unpriced > 0 ? ` · ${unpriced} without a price yet` : ""}
        </div>
        {msg && <div className="hint" style={{ marginLeft: 0 }}>{msg}</div>}
        {toBuy.length === 0 && <div className="empty">Nothing to buy. Mark parts hot or need and they show up here.</div>}
        {vendors.map((vendor) => {
          const rows = groups.get(vendor)!.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "hot" ? -1 : 1));
          const ticked = rows.filter((p) => checked[p._id]);
          const cart = carts?.find((c) => c.vendor === vendor);
          const draft = cartDraft[vendor];
          return (
            <details className="buy-store" key={vendor} open={rows.some((p) => p.status === "hot")}>
              <summary>
                <b>{vendor}</b> <span className="m">· {rows.length} part{rows.length === 1 ? "" : "s"} · {money(cost(rows))}{ticked.length > 0 ? ` · ${ticked.length} ticked` : ""}</span>
              </summary>
              {vendor !== "Not picked yet" && (
                <div className="row" style={{ alignItems: "center", flexWrap: "wrap", margin: "6px 0" }}>
                  {cart && draft === undefined ? (
                    <>
                      <a className="btn primary" href={cart.url} target="_blank" rel="noreferrer">Open the shared {vendor} cart ↗</a>
                      <button className="btn quiet" type="button" onClick={() => setCartDraft((d) => ({ ...d, [vendor]: cart.url }))}>change</button>
                    </>
                  ) : (
                    <form className="row" style={{ flex: 1, alignItems: "end" }} onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await setCart({ vendor, url: draft ?? "" });
                        setCartDraft((d) => { const n = { ...d }; delete n[vendor]; return n; });
                        setMsg(draft ? `Saved the ${vendor} cart link.` : `Cleared the ${vendor} cart link.`);
                      } catch (err) { setMsg(err instanceof Error ? err.message.replace(/^[\s\S]*Uncaught Error: /, "").split("\n")[0] : String(err)); }
                    }}>
                      <label className="f" style={{ flex: 1 }}>Shared cart link (optional)<input value={draft ?? ""} onChange={(e) => setCartDraft((d) => ({ ...d, [vendor]: e.target.value }))} placeholder={vendor === "Rock Auto" ? "Fill the cart on Rock Auto, use Share Cart, paste the link here" : "a link that opens a filled cart"} /></label>
                      <button className="btn" type="submit" disabled={draft === undefined}>Save</button>
                      {cart && <button className="btn quiet" type="button" onClick={() => setCartDraft((d) => { const n = { ...d }; delete n[vendor]; return n; })}>Cancel</button>}
                    </form>
                  )}
                </div>
              )}
              <div className="tablewrap"><table className="parts buy">
                <thead><tr><th></th><th>Part</th><th>Qty</th><th>Each</th><th>Total</th><th></th></tr></thead>
                <tbody>
                  {rows.map((p) => {
                    const link = buyLink(p);
                    return (
                      <tr key={p._id} className={checked[p._id] ? "done" : undefined}>
                        <td><input type="checkbox" checked={!!checked[p._id]} onChange={(e) => tick(p._id, e.target.checked)} title="In the cart" /></td>
                        <td className="n">{p.status === "hot" && <span className="pill hot" style={{ marginRight: 6 }}>hot</span>}{p.name}{p.pn && <small>{p.pn}</small>}</td>
                        <td className="num">{p.qty}</td>
                        <td className="num">{p.cost ? money(p.cost) : "—"}</td>
                        <td className="num">{p.cost ? money(p.cost * p.qty) : "price TBD"}</td>
                        <td>{link ? <a className="btn quiet" href={link.url} target="_blank" rel="noreferrer" title={link.how}>Open ↗</a> : <span className="m">{vendor === "Not picked yet" ? "pick a store" : "buy in person"}</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn primary" type="button" disabled={ticked.length === 0} onClick={async () => {
                  if (!confirm(`Mark ${ticked.length} ${vendor} part${ticked.length === 1 ? "" : "s"} ordered (${money(cost(ticked))})?`)) return;
                  const n = await markOrdered({ ids: ticked.map((p) => p._id) });
                  ticked.forEach((p) => tick(p._id, false));
                  setMsg(`Marked ${n} ${vendor} part${n === 1 ? "" : "s"} ordered.`);
                }}>Mark {ticked.length || ""} ticked ordered</button>
                {ticked.length < rows.length && <button className="btn quiet" type="button" onClick={() => rows.forEach((p) => tick(p._id, true))}>Tick all {rows.length}</button>}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
