import { useState } from "react";
import { Linking, View } from "react-native";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { buyLink, vendorKey } from "@shared/buylist";
import { useM, useQ } from "@/lib/data";
import { F, useColors } from "@/lib/theme";
import { errText, money } from "@/lib/format";
import { confirm } from "@/lib/confirm";
import { Btn, Card, Empty, Field, Loading, Msg, Muted, P, Pill, Row, Screen, Section } from "@/components/ui";

/** Everything hot or needed, grouped by store: open each part on the store's site, tick it, then mark the store ordered. */
export default function BuyList() {
  const c = useColors();
  const parts = useQ(api.parts.list);
  const carts = useQ(api.parts.carts);
  const setCart = useM(api.parts.setCart);
  const markOrdered = useM(api.parts.markOrdered);
  // Ticks track what's in the store's cart until the order is placed; they reset when the screen closes.
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState("");
  if (!parts) return <Loading text="Loading parts…" />;

  const toBuy = parts.filter((p) => p.status === "hot" || p.status === "need");
  const groups = new Map<string, Doc<"parts">[]>();
  for (const p of toBuy) groups.set(vendorKey(p.vendor), [...(groups.get(vendorKey(p.vendor)) ?? []), p]);
  const vendors = [...groups.keys()].sort((a, b) => (a === "Not picked yet" ? 1 : b === "Not picked yet" ? -1 : groups.get(b)!.length - groups.get(a)!.length));
  const cost = (ps: Doc<"parts">[]) => ps.reduce((a, p) => a + p.cost * p.qty, 0);
  const hot = toBuy.filter((p) => p.status === "hot");
  const unpriced = toBuy.filter((p) => !p.cost).length;

  return (
    <Screen>
      <P><P style={{ fontFamily: F.mono }}>{money(cost(toBuy))}</P> for {toBuy.length} parts · {money(cost(hot))} of it hot ({hot.length}){unpriced > 0 ? ` · ${unpriced} without a price yet` : ""}</P>
      <Muted>Open each part, add it to that store’s cart, tick it. When the order’s placed, mark the store’s ticked parts ordered.</Muted>
      <Msg text={msg} />
      {toBuy.length === 0 && <Empty>Nothing to buy. Mark parts hot or need and they show up here.</Empty>}
      {vendors.map((vendor) => {
        const rows = groups.get(vendor)!.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "hot" ? -1 : 1));
        const done = rows.filter((p) => ticked[p._id]);
        const cart = carts?.find((x) => x.vendor === vendor);
        const draft = drafts[vendor];
        const showing = open[vendor] ?? rows.some((p) => p.status === "hot");
        return (
          <Section key={vendor} title={vendor} hint={`${rows.length} part${rows.length === 1 ? "" : "s"} · ${money(cost(rows))}${done.length ? ` · ${done.length} ticked` : ""}`}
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
                    setMsg(draft ? `Saved the ${vendor} cart link.` : `Cleared the ${vendor} cart link.`);
                  } catch (e) { setMsg(errText(e)); }
                }} />
              </Row>
            ))}
            {showing && rows.map((p) => {
              const link = buyLink(p);
              const on = !!ticked[p._id];
              return (
                <Card key={p._id} accent={p.status === "hot" ? c.crit : undefined} onPress={() => setTicked((t) => ({ ...t, [p._id]: !on }))} style={on ? { opacity: 0.55 } : undefined}>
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
                    <View style={{ flex: 1 }} />
                    {link ? <Btn small title="Open" onPress={() => Linking.openURL(link.url)} /> : <Muted>{vendor === "Not picked yet" ? "pick a store" : "buy in person"}</Muted>}
                  </Row>
                </Card>
              );
            })}
            {showing && (
              <Row wrap>
                <Btn small kind="primary" disabled={done.length === 0} title={`Mark ${done.length || ""} ticked ordered`} onPress={async () => {
                  if (!(await confirm(`Mark ${done.length} ${vendor} part${done.length === 1 ? "" : "s"} ordered?`, money(cost(done)), "Ordered"))) return;
                  try {
                    const n = await markOrdered({ ids: done.map((p) => p._id) });
                    setTicked((t) => { const n2 = { ...t }; done.forEach((p) => delete n2[p._id]); return n2; });
                    setMsg(`Marked ${n} ${vendor} part${n === 1 ? "" : "s"} ordered.`);
                  } catch (e) { setMsg(errText(e)); }
                }} />
                {done.length < rows.length && <Btn small kind="quiet" title={`Tick all ${rows.length}`} onPress={() => setTicked((t) => ({ ...t, ...Object.fromEntries(rows.map((p) => [p._id, true])) }))} />}
              </Row>
            )}
          </Section>
        );
      })}
    </Screen>
  );
}
