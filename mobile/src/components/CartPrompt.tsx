import { useEffect, useState } from "react";
import { View } from "react-native";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { inCartByStore } from "@shared/buylist";
import { useM } from "@/lib/data";
import { F, useColors } from "@/lib/theme";
import { errText, money } from "@/lib/format";
import { Btn, Card, Muted, P, Row } from "@/components/ui";

type Part = Doc<"parts">;
export type Note = { text: string; undo?: () => Promise<void> };
const plural = (n: number) => (n === 1 ? "" : "s");
/** "Rock Auto " in front of "parts", or nothing for parts with no store picked. */
const storeWord = (vendor: string) => (vendor === "Not picked yet" ? "" : `${vendor} `);

/** Marks parts ordered, and hands back a note with an Undo that puts each one back the way it was. */
export function useOrder() {
  const markOrdered = useM(api.parts.markOrdered);
  const setStatus = useM(api.parts.setStatus);
  const setInCart = useM(api.parts.setInCart);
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
    } catch (e) { return { text: errText(e) }; }
  };
}

/** What just happened, with Undo when it can be taken back. */
export function NoteLine({ note, set }: { note: Note | null; set: (n: Note | null) => void }) {
  const c = useColors();
  // Clears itself after a while, so an old note isn’t left on the screen.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => set(null), 20_000);
    return () => clearTimeout(t);
  }, [note, set]);
  if (!note) return null;
  return (
    <View style={{ backgroundColor: c.accentSoft, borderRadius: 6, padding: 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
      <P style={{ color: c.ink, flex: 1 }}>{note.text}</P>
      {note.undo && <Btn small title="Undo" onPress={async () => { try { await note.undo!(); set({ text: "Put back." }); } catch (e) { set({ text: errText(e) }); } }} />}
    </View>
  );
}

/**
 * While any part is ticked as in a store's cart, this keeps asking whether the order was placed, so a
 * finished order can't be left sitting on the Buy list. One button takes the parts off.
 */
export function CartPrompt({ parts }: { parts: Part[] }) {
  const c = useColors();
  const order = useOrder();
  const setInCart = useM(api.parts.setInCart);
  const [note, setNote] = useState<Note | null>(null);
  const stores = inCartByStore(parts);
  if (stores.length === 0 && !note) return null;
  return (
    <View style={{ gap: 10 }}>
      {stores.map(({ vendor, parts: ps, cost }) => {
        const who = [...new Set(ps.map((p) => p.inCart?.by).filter(Boolean))].join(", ");
        return (
          <Card key={vendor} accent={c.accent} style={{ backgroundColor: c.accentSoft }}>
            <P style={{ fontFamily: F.sans7 }}>{ps.length} {vendor === "Not picked yet" ? `part${plural(ps.length)} with no store` : `${vendor} part${plural(ps.length)}`} in the cart. Order placed?</P>
            <Muted style={{ color: c.ink2 }} numberOfLines={3}>{[cost > 0 && money(cost), who && `ticked by ${who}`, ps.map((p) => p.name).join(", ")].filter(Boolean).join(" · ")}</Muted>
            <Row wrap>
              <Btn small kind="primary" title={`Yes, mark ${ps.length} ordered`} onPress={async () => setNote(await order(ps, vendor))} />
              <Btn small title="No, untick" onPress={async () => {
                try { await setInCart({ ids: ps.map((p) => p._id), on: false }); setNote({ text: `Unticked ${ps.length} ${storeWord(vendor)}part${plural(ps.length)}. Still on the Buy list.` }); }
                catch (e) { setNote({ text: errText(e) }); }
              }} />
            </Row>
          </Card>
        );
      })}
      <NoteLine note={note} set={setNote} />
    </View>
  );
}
