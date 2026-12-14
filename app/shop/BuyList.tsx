"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { buyLink, inCartByStore, toBuy, vendorKey } from "@/lib/buylist";
import { money } from "./util";

type Part = Doc<"parts">;
type Note = { text: string; undo?: () => Promise<void> };

/** Ticks used to live in this browser only. Any still here are sent to the shared cart once, then forgotten. */
const OLD_TICKS_KEY = "firebird-buylist-checked";
const errLine = (err: unknown) => (err instanceof Error ? err.message.replace(/^[\s\S]*Uncaught Error: /, "").split("\n")[0] : String(err));
const NOTE_MS = 20_000;
const plural = (n: number) => (n === 1 ? "" : "s");
/** "Rock Auto " in front of "parts", or nothing for parts with no store picked. */
const storeWord = (vendor: string) => (vendor === "Not picked yet" ? "" : `${vendor} `);

/** Tick or untick parts as in the store's cart. The tick is saved on the part; the box flips right away. */
function useSetInCart() {
  return useMutation(api.parts.setInCart).withOptimisticUpdate((store, { ids, on }) => {
    const cur = store.getQuery(api.parts.list, {});
    if (!cur) return;
    store.setQuery(api.parts.list, {}, cur.map((p) => (ids.includes(p._id) && toBuy(p.status) ? { ...p, inCart: on ? (p.inCart ?? { by: "", at: Date.now() }) : undefined } : p)));
  });
}

/** Marks parts ordered, and hands back a note with an Undo that puts each one back the way it was. */
function useOrder() {
  const markOrdered = useMutation(api.parts.markOrdered);
  const setStatus = useMutation(api.parts.setStatus);
  const setInCart = useSetInCart();
  return async (ps: Part[], label: string): Promise<Note> => {
    try {
      const n = await markOrdered({ ids: ps.map((p) => p._id) });
      return {
        text: `Marked ${n === 1 && ps.length === 1 ? ps[0].name : `${n} ${storeWord(label)}part${plural(n)}`} ordered.`,
        undo: async () => {
          for (const p of ps) await setStatus({ id: p._id, status: p.status });
          const ticked = ps.filter((p) => p.inCart).map((p) => p._id);
          if (ticked.length > 0) await setInCart({ ids: ticked, on: true });
        },
      };
    } catch (err) { return { text: errLine(err) }; }
  };
}

/** What just happened, with Undo when it can be taken back. Clears itself after a while. */
function NoteLine({ note, clear }: { note: Note | null; clear: (n: Note | null) => void }) {
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => clear(null), NOTE_MS);
    return () => clearTimeout(t);
  }, [note, clear]);
  if (!note) return null;
  return (
    <div className="hint" style={{ marginLeft: 0 }} role="status">
      {note.text}{" "}
      {note.undo && <button className="linkbtn" type="button" onClick={async () => { try { await note.undo!(); clear({ text: "Put back." }); } catch (err) { clear({ text: errLine(err) }); } }}>Undo</button>}
    </div>
  );
}

/**
 * Top of the Parts tab. While any part is ticked as in a store's cart, this keeps asking whether the order
 * was placed, so a finished order can't be left sitting on the Buy list. One button takes the parts off.
 */
export function CartPrompt({ parts }: { parts: Part[] }) {
  const order = useOrder();
  const setInCart = useSetInCart();
  const [note, setNote] = useState<Note | null>(null);
  const stores = inCartByStore(parts);
  if (stores.length === 0 && !note) return null;
  return (
    <section className="cart-prompt">
      {stores.map(({ vendor, parts: ps, cost }) => {
        const who = [...new Set(ps.map((p) => p.inCart?.by).filter(Boolean))].join(", ");
        return (
          <div className="r" key={vendor}>
            <div>
              <div className="q">{ps.length} {vendor === "Not picked yet" ? `part${plural(ps.length)} with no store` : `${vendor} part${plural(ps.length)}`} in the cart. Order placed?</div>
              <div className="m">{[cost > 0 && money(cost), who && `ticked by ${who}`, ps.map((p) => p.name).join(", ")].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="row">
              <button className="btn primary" type="button" onClick={async () => setNote(await order(ps, vendor))}>Yes, mark {ps.length} ordered</button>
              <button className="btn" type="button" title="Take the ticks off and leave the parts on the Buy list" onClick={async () => {
                try { await setInCart({ ids: ps.map((p) => p._id), on: false }); setNote({ text: `Unticked ${ps.length} ${storeWord(vendor)}part${plural(ps.length)}. Still on the Buy list.` }); }
                catch (err) { setNote({ text: errLine(err) }); }
              }}>No, untick</button>
            </div>
          </div>
        );
      })}
      <NoteLine note={note} clear={setNote} />
    </section>
  );
}

/** Everything hot or needed, grouped by store, with a link to buy each part and two ways to take it off: Ordered on a part, or tick the cart and mark the store's order placed. */
export function BuyList({ parts }: { parts: Part[] }) {
  const carts = useQuery(api.parts.carts);
  const setCart = useMutation(api.parts.setCart);
  const setInCart = useSetInCart();
  const order = useOrder();
  const [cartDraft, setCartDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Note | null>(null);
  const tick = (ids: Id<"parts">[], on: boolean) => setInCart({ ids, on }).catch((err) => setNote({ text: errLine(err) }));

  // One time per browser: ticks made before they were shared move onto the parts.
  useEffect(() => {
    let old: Record<string, boolean> = {};
    try { old = JSON.parse(localStorage.getItem(OLD_TICKS_KEY) ?? "{}") ?? {}; } catch { /* nothing usable saved */ }
    const ids = parts.filter((p) => old[p._id] && toBuy(p.status)).map((p) => p._id);
    if (ids.length === 0) { localStorage.removeItem(OLD_TICKS_KEY); return; }
    setInCart({ ids, on: true }).then(() => localStorage.removeItem(OLD_TICKS_KEY), () => { /* try again next visit */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buying = parts.filter((p) => toBuy(p.status));
  const groups = new Map<string, Part[]>();
  for (const p of buying) groups.set(vendorKey(p.vendor), [...(groups.get(vendorKey(p.vendor)) ?? []), p]);
  // Biggest order first; parts with no store picked go last.
  const vendors = [...groups.keys()].sort((a, b) => (a === "Not picked yet" ? 1 : b === "Not picked yet" ? -1 : groups.get(b)!.length - groups.get(a)!.length));
  const cost = (ps: Part[]) => ps.reduce((a, p) => a + p.cost * p.qty, 0);
  const hot = buying.filter((p) => p.status === "hot");
  const unpriced = buying.filter((p) => !p.cost).length;

  return (
    <section className="panel">
      <header><h2>Buy List</h2><span className="hint">press Ordered when a part is bought · or tick the cart, then mark the store ordered</span></header>
      <div className="bd">
        <div className="m" style={{ marginBottom: 8 }}>
          <b>{money(cost(buying))}</b> for {buying.length} parts · {money(cost(hot))} of it hot ({hot.length}){unpriced > 0 ? ` · ${unpriced} without a price yet` : ""}
        </div>
        <NoteLine note={note} clear={setNote} />
        {buying.length === 0 && <div className="empty">Nothing to buy. Mark parts hot or need and they show up here.</div>}
        {vendors.map((vendor) => {
          const rows = groups.get(vendor)!.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "hot" ? -1 : 1));
          const ticked = rows.filter((p) => p.inCart);
          const cart = carts?.find((c) => c.vendor === vendor);
          const draft = cartDraft[vendor];
          return (
            <details className="buy-store" key={vendor} open={rows.some((p) => p.status === "hot")}>
              <summary>
                <b>{vendor}</b> <span className="m">· {rows.length} part{plural(rows.length)} · {money(cost(rows))}{ticked.length > 0 ? ` · ${ticked.length} in the cart` : ""}</span>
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
                        setNote({ text: draft ? `Saved the ${vendor} cart link.` : `Cleared the ${vendor} cart link.` });
                      } catch (err) { setNote({ text: errLine(err) }); }
                    }}>
                      <label className="f" style={{ flex: 1 }}>Shared cart link (optional)<input value={draft ?? ""} onChange={(e) => setCartDraft((d) => ({ ...d, [vendor]: e.target.value }))} placeholder={vendor === "Rock Auto" ? "Fill the cart on Rock Auto, use Share Cart, paste the link here" : "a link that opens a filled cart"} /></label>
                      <button className="btn" type="submit" disabled={draft === undefined}>Save</button>
                      {cart && <button className="btn quiet" type="button" onClick={() => setCartDraft((d) => { const n = { ...d }; delete n[vendor]; return n; })}>Cancel</button>}
                    </form>
                  )}
                </div>
              )}
              <div className="tablewrap"><table className="parts buy">
                <thead><tr><th title="In the store's cart">Cart</th><th>Part</th><th>Qty</th><th>Each</th><th>Total</th><th></th></tr></thead>
                <tbody>
                  {rows.map((p) => {
                    const link = buyLink(p);
                    return (
                      <tr key={p._id} className={p.inCart ? "done" : undefined}>
                        <td><input type="checkbox" checked={!!p.inCart} onChange={(e) => tick([p._id], e.target.checked)} title={p.inCart?.by ? `In the cart, ticked by ${p.inCart.by}` : "In the cart"} aria-label={`${p.name} is in the cart`} /></td>
                        <td className="n">{p.status === "hot" && <span className="pill hot" style={{ marginRight: 6 }}>hot</span>}{p.name}{p.pn && <small>{p.pn}</small>}</td>
                        <td className="num">{p.qty}</td>
                        <td className="num">{p.cost ? money(p.cost) : "—"}</td>
                        <td className="num">{p.cost ? money(p.cost * p.qty) : "price TBD"}</td>
                        <td className="acts">
                          {link ? <a className="btn quiet" href={link.url} target="_blank" rel="noreferrer" title={link.how}>Open ↗</a> : <span className="m">{vendor === "Not picked yet" ? "pick a store" : "buy in person"}</span>}
                          <button className="btn" type="button" title="It's bought: take it off the Buy list" onClick={async () => setNote(await order([p], vendor))}>Ordered</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn primary" type="button" disabled={ticked.length === 0} onClick={async () => setNote(await order(ticked, vendor))}>{ticked.length === 0 ? "Mark the cart ordered" : `Mark ${ticked.length} in the cart ordered${cost(ticked) > 0 ? ` (${money(cost(ticked))})` : ""}`}</button>
                {ticked.length < rows.length && <button className="btn quiet" type="button" onClick={() => tick(rows.map((p) => p._id), true)}>Tick all {rows.length}</button>}
                {ticked.length > 0 && <button className="btn quiet" type="button" onClick={() => tick(ticked.map((p) => p._id), false)}>Untick all</button>}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
