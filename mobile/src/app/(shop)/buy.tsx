import { useState } from "react";
import { Linking, View } from "react-native";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { buyLink, toBuy, vendorKey } from "@shared/buylist";
import { useM, useQ } from "@/lib/data";
import { F, useColors } from "@/lib/theme";
import { errText, money } from "@/lib/format";
import { Btn, Card, Empty, Field, Loading, Muted, P, Pill, Row, Screen, Section } from "@/components/ui";
import { CartPrompt, NoteLine, useOrder, type Note } from "@/components/CartPrompt";

/** Everything hot or needed, grouped by store. Two ways to take a part off: Ordered on the part, or tick the cart and mark the store's order placed. */
export default function BuyList() {
  const c = useColors();
  const parts = useQ(api.parts.list);
  const carts = useQ(api.parts.carts);
  const setCart = useM(api.parts.setCart);
  const setInCart = useM(api.parts.setInCart);
  const order = useOrder();
  // A tick is saved on the part, so it shows on the website and for everyone, and it's still here after the
  // app closes. `pending` only flips the card at once while the save is on its way.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState<Note | null>(null);
  if (!parts) return <Loading text="Loading parts…" />;

  const inCart = (p: Doc<"parts">) => pending[p._id] ?? !!p.inCart;
  const tick = async (ids: Id<"parts">[], on: boolean) => {
    setPending((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, on])) }));
    try { await setInCart({ ids, on }); } catch (e) { setNote({ text: errText(e) }); }
    setPending((s) => { const n = { ...s }; ids.forEach((id) => delete n[id]); return n; });
  };

  const buying = parts.filter((p) => toBuy(p.status));
  const groups = new Map<string, Doc<"parts">[]>();
  for (const p of buying) groups.set(vendorKey(p.vendor), [...(groups.get(vendorKey(p.vendor)) ?? []), p]);
  const vendors = [...groups.keys()].sort((a, b) => (a === "Not picked yet" ? 1 : b === "Not picked yet" ? -1 : groups.get(b)!.length - groups.get(a)!.length));
  const cost = (ps: Doc<"parts">[]) => ps.reduce((a, p) => a + p.cost * p.qty, 0);
  const hot = buying.filter((p) => p.status === "hot");
  const unpriced = buying.filter((p) => !p.cost).length;

  return (
    <Screen>
      <P><P style={{ fontFamily: F.mono }}>{money(cost(buying))}</P> for {buying.length} parts · {money(cost(hot))} of it hot ({hot.length}){unpriced > 0 ? ` · ${unpriced} without a price yet` : ""}</P>
      <Muted>Bought one? Press Ordered. Filling a cart? Tap each part as it goes in, then mark the store ordered once the order’s placed. Ticks are saved for everyone.</Muted>
      <CartPrompt parts={parts} />
      <NoteLine note={note} set={setNote} />
      {buying.length === 0 && <Empty>Nothing to buy. Mark parts hot or need and they show up here.</Empty>}
      {vendors.map((vendor) => {
        const rows = groups.get(vendor)!.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "hot" ? -1 : 1));
        const done = rows.filter(inCart);
        const cart = carts?.find((x) => x.vendor === vendor);
        const draft = drafts[vendor];
        const showing = open[vendor] ?? rows.some((p) => p.status === "hot");
        return (
          <Section key={vendor} title={vendor} hint={`${rows.length} part${rows.length === 1 ? "" : "s"} · ${money(cost(rows))}${done.length ? ` · ${done.length} in the cart` : ""}`}
            right={<Btn small kind="quiet" title={showing ? "Hide" : "Show"} onPress={() => setOpen((o) => ({ ...o, [vendor]: !showing }))} />}>
            {showing && vendor !== "Not picked yet" && (cart && draft === undefined ? (
              <Row wrap>
                <Btn small kind="primary" title={`Open the shared ${vendor} cart`} onPress={() => Linking.openURL(cart.url)} />
                <Btn small kind="quiet" title="Change" onPress={() => setDrafts((d) => ({ ...d, [vendor]: cart.url }))} />
              </Row>
            ) : (
              <Row gap={8} style={{ alignItems: "flex-end" }}>
                <Field label="Shared cart link (optional)" value={draft ?? ""} onChangeText={(v) => setDrafts((d) => ({ ...d, [vendor]: v }))} placeholder={vendor === "Rock Auto" ? "Rock Auto Share Cart link" : "link to a filled cart"} autoCapitalize="none" keyboardType="url" />
                <Btn small title="Save" disabled={draft === undefined} onPress={async () => {
                  try {
                    await setCart({ vendor, url: draft ?? "" });
                    setDrafts((d) => { const n = { ...d }; delete n[vendor]; return n; });
                    setNote({ text: draft ? `Saved the ${vendor} cart link.` : `Cleared the ${vendor} cart link.` });
                  } catch (e) { setNote({ text: errText(e) }); }
                }} />
              </Row>
            ))}
            {showing && rows.map((p) => {
              const link = buyLink(p);
              const on = inCart(p);
              return (
                <Card key={p._id} accent={p.status === "hot" ? c.crit : undefined} onPress={() => tick([p._id], !on)} style={on ? { opacity: 0.55 } : undefined}>
                  <Row style={{ alignItems: "flex-start" }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <P style={{ fontFamily: F.sans6, textDecorationLine: on ? "line-through" : "none" }}>{p.name}{p.qty > 1 ? ` × ${p.qty}` : ""}</P>
                      {p.pn ? <Muted>{p.pn}</Muted> : null}
                    </View>
                    <P style={{ fontFamily: F.mono }}>{p.cost ? money(p.cost * p.qty) : "price TBD"}</P>
                  </Row>
                  <Row wrap>
                    {p.status === "hot" && <Pill text="hot" tone="critSolid" />}
                    <Pill text={on ? "in the cart ✓" : "tap when it’s in the cart"} tone={on ? "good" : "muted"} />
                  </Row>
                  <Row style={{ justifyContent: "flex-end" }}>
                    {link ? <Btn small kind="quiet" title="Open" onPress={() => Linking.openURL(link.url)} /> : <Muted>{vendor === "Not picked yet" ? "pick a store" : "buy in person"}</Muted>}
                    <Btn small title="Ordered" onPress={async () => setNote(await order([p], vendor))} />
                  </Row>
                </Card>
              );
            })}
            {showing && (
              <Row wrap>
                <Btn small kind="primary" disabled={done.length === 0} title={done.length ? `Mark ${done.length} in the cart ordered${cost(done) > 0 ? ` (${money(cost(done))})` : ""}` : "Mark the cart ordered"} onPress={async () => setNote(await order(done, vendor))} />
                {done.length < rows.length && <Btn small kind="quiet" title={`Tick all ${rows.length}`} onPress={() => tick(rows.map((p) => p._id), true)} />}
                {done.length > 0 && <Btn small kind="quiet" title="Untick all" onPress={() => tick(done.map((p) => p._id), false)} />}
              </Row>
            )}
          </Section>
        );
      })}
    </Screen>
  );
}
