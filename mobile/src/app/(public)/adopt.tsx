import { useState } from "react";
import { Linking, Share, View } from "react-native";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { useM, useQ } from "@/lib/data";
import { F, useColors } from "@/lib/theme";
import { money, errText } from "@/lib/format";
import { PROJECT, SHOP_PHASES, isOpenPart, share } from "@/lib/site";
import { Body, Btn, Card, Chips, Display, Field, H2, Label, Loading, Muted, P, Pill, Row, Screen, Sheet } from "@/components/ui";

type Part = FunctionReturnType<typeof api.parts.publicList>[number];
const blank = { name: "", email: "", company: "", credit: "name" as "name" | "company" | "anon", message: "" };
const shipTo = PROJECT.shipTo.join("\n");

/** What to buy, where, and where to send it. Shown before signing up and again after. */
function HowToSend({ part }: { part: Part }) {
  if (part.pick) return (
    <View style={{ gap: 10 }}>
      <P><P style={{ fontFamily: F.sans7 }}>1. Don’t buy anything yet. </P>We’ll get in touch to pick the exact one with you{part.cost > 0 ? `. Budget: about ${money(part.cost * part.qty)}` : ""}.</P>
      <View style={{ gap: 4 }}>
        <P style={{ fontFamily: F.sans7 }}>2. Then it ships to the shop.</P>
        <P>{shipTo}</P>
      </View>
      <P><P style={{ fontFamily: F.sans7 }}>3. Put “Trans Am” and your name on the order, </P>so we know who to thank when it shows up.</P>
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 4 }}>
        <P><P style={{ fontFamily: F.sans7 }}>1. Buy it. </P>{part.qty > 1 ? `${part.qty} × ` : ""}{part.name}{part.pn ? ` · ${part.pn}` : ""}{part.cost > 0 ? ` · about ${money(part.cost * part.qty)}` : ""}</P>
        {part.buyUrl ? <Btn small title={`Find it${part.vendor ? ` at ${part.vendor}` : ""} →`} onPress={() => Linking.openURL(part.buyUrl!)} /> : <Muted>Any parts store that carries it will do.</Muted>}
      </View>
      <View style={{ gap: 4 }}>
        <P style={{ fontFamily: F.sans7 }}>2. Ship it to the shop.</P>
        <P>{shipTo}</P>
        <Btn small kind="quiet" title="Copy or send the address" onPress={() => Share.share({ message: shipTo }).catch(() => {})} />
      </View>
      <P><P style={{ fontFamily: F.sans7 }}>3. Put “Trans Am” and your name on the order, </P>so we know who to thank when the box shows up.</P>
    </View>
  );
}

function Thanks({ done }: { done: { part: Part; email: string; anon: boolean } }) {
  return (
    <>
      <H2>Thank you. The {done.part.name} is yours.</H2>
      <Muted>Here’s all there is to it. We also sent this to {done.email}.</Muted>
      <HowToSend part={done.part} />
      <Muted>Your name goes on the part right away{done.anon ? " (as a friend of the family)" : ""}, and on the build log when it goes on the car.</Muted>
    </>
  );
}

export default function Adopt() {
  const c = useColors();
  const parts = useQ(api.parts.publicList);
  const submit = useM(api.pledges.submit);
  const [picked, setPicked] = useState<Part | null>(null);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ part: Part; email: string; anon: boolean } | null>(null);
  if (!parts) return <Loading text="Loading the parts list…" />;

  const n = parts.filter(isOpenPart).length;
  const order = (ph: string) => { const i = SHOP_PHASES.indexOf(ph); return i < 0 ? 99 : i; };
  const groups = Array.from(new Set(parts.map((p) => p.phase))).sort((a, b) => order(a) - order(b))
    .map((ph) => ({ phase: ph, parts: parts.filter((p) => p.phase === ph).sort((a, b) => a.cost * a.qty - b.cost * b.qty) }));
  const set = (k: keyof typeof blank) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function send() {
    if (!picked) return;
    setBusy(true); setErr("");
    try {
      await submit({ partId: picked._id, name: form.name, email: form.email, company: form.company || undefined, credit: form.credit, message: form.message });
      // The thank-you shows in the same sheet, where the sponsor is looking, and stays on the page after it closes.
      setDone({ part: picked, email: form.email, anon: form.credit === "anon" });
      setForm((f) => ({ ...f, message: "" }));
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }

  const state = (p: Part) => {
    if (p.status === "installed") return <Pill text="On the car" tone="good" />;
    if (p.sponsor) return <Pill text={`Sponsored by ${p.sponsor}`} tone="gold" />;
    if (p.pending) return <Pill text="Spoken for" />;
    if (p.status !== "need" && p.status !== "hot") return <Pill text="Ordered" />;
    return <Btn title="Sponsor this" kind="gold" small onPress={() => { setPicked(p); setErr(""); setDone(null); }} />;
  };

  return (
    <Screen>
      <Label>Adopt a part</Label>
      <Display style={{ fontSize: 40 }}>
        {n > 0 ? `${n} part${n === 1 ? "" : "s"} still need${n === 1 ? "s" : ""} a home` : "Every part has a home"}
      </Display>
      <Body>Joe Cobb turns 80 on February 14, 2027, and his daughter Jennifer wants him driving the Trans Am he bought for her mom. Jennifer, Steve, and Nick are doing the work. The parts below are what it takes to get the car back on its wheels.</Body>
      <Body>Pick a part. We’ll show you exactly what to order, where to find it, and the shop’s address. You buy it straight from the store and ship it to us. Your name goes on the part right away, and on the build log when it goes on the car, or you can stay anonymous. Nothing is paid in the app.</Body>
      {done && <Card accent={c.gold} style={{ gap: 10 }}><Thanks done={done} /></Card>}

      {groups.map((g) => (
        <View key={g.phase} style={{ gap: 8 }}>
          <H2>{g.phase}</H2>
          {g.parts.map((p) => (
            <Card key={p._id} style={{ opacity: p.sponsor || (p.status !== "need" && p.status !== "hot") ? 0.75 : 1 }}>
              <Row style={{ alignItems: "flex-start" }}>
                <View style={{ flex: 1, gap: 3 }}>
                  <P style={{ fontFamily: F.sans6 }}>{p.name}{p.qty > 1 ? ` × ${p.qty}` : ""}</P>
                  {p.status === "hot" && !p.sponsor ? <Pill text="needed now" tone="critSolid" /> : null}
                  {(p.pn || p.vendor) ? <Muted>{[p.pn, p.vendor].filter(Boolean).join(" · ")}</Muted> : null}
                </View>
                {p.cost > 0 ? <P style={{ fontFamily: F.mono }}>{money(p.cost * p.qty)}</P> : null}
              </Row>
              <View style={{ alignItems: "flex-start" }}>{state(p)}</View>
            </Card>
          ))}
        </View>
      ))}

      <Muted>This is a family project, not a charity, so a sponsored part isn’t a tax deduction. It is a very good excuse to come see the car.</Muted>
      <Btn title="Share the parts list" onPress={() => share(PROJECT.siteUrl + "/parts")} />

      <Sheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? `Adopt the ${picked.name}` : ""}>
        {done && picked && done.part._id === picked._id ? <>
          <Thanks done={done} />
          <Btn title="Done" kind="primary" onPress={() => setPicked(null)} />
        </> : <>
        <Muted>{picked?.pick ? "We pick this one with you first. Here’s how:" : "You buy it straight from the store and ship it to the shop. Here’s how:"}</Muted>
        {picked && <HowToSend part={picked} />}
        <Field label="Your name" value={form.name} onChangeText={set("name")} autoComplete="name" textContentType="name" />
        <Field label="Email" value={form.email} onChangeText={set("email")} autoComplete="email" keyboardType="email-address" autoCapitalize="none" textContentType="emailAddress" />
        <Field label="Company" hint="(optional)" value={form.company} onChangeText={set("company")} />
        <Chips label="Credit on the site" value={form.credit} onChange={(v) => setForm((f) => ({ ...f, credit: v }))}
          options={[["name", "My name"], ["company", "My company"], ["anon", "Anonymous"]]} />
        <Field label="A note for Joe" hint="(optional)" value={form.message} onChangeText={set("message")} multiline />
        {err ? <P style={{ color: c.crit }}>{err}</P> : null}
        <Btn title={busy ? "Sending…" : "It’s mine. Count me in"} kind="primary" busy={busy} onPress={send} />
        <Muted>No payment here. We use your email only to send you these steps.</Muted>
        </>}
      </Sheet>
    </Screen>
  );
}
