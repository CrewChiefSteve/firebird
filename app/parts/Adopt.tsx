"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { PROJECT } from "@/lib/project";

type Part = { _id: Id<"parts">; name: string; phase: string; qty: number; cost: number; vendor: string; pn: string; status: string; sponsor: string | null; pending: boolean; buyUrl: string | null; pick?: boolean };
const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const shipTo = PROJECT.shipTo.join("\n");

/** What to buy, where, and where to send it. Shown before signing up and again after. */
function HowToSend({ part }: { part: Part }) {
  const [copied, setCopied] = useState(false);
  if (part.pick) return (
    <ol className="sendsteps">
      <li><b>Don&rsquo;t buy anything yet.</b> We&rsquo;ll get in touch to pick the exact one with you{part.cost > 0 ? `. Budget: about ${money(part.cost * part.qty)}` : ""}.</li>
      <li>
        <b>Then it ships to the shop.</b>
        <address>{PROJECT.shipTo.map((l) => <span key={l}>{l}<br /></span>)}</address>
      </li>
      <li><b>Put &ldquo;Trans Am&rdquo; and your name on the order,</b> so we know who to thank when it shows up.</li>
    </ol>
  );
  return (
    <ol className="sendsteps">
      <li>
        <b>Buy it.</b> {part.qty > 1 ? `${part.qty} × ` : ""}{part.name}{part.pn ? <> &middot; <span className="pnum">{part.pn}</span></> : null}{part.cost > 0 ? ` · about ${money(part.cost * part.qty)}` : ""}
        {part.buyUrl ? <> <a href={part.buyUrl} target="_blank" rel="noopener">Find it{part.vendor ? ` at ${part.vendor}` : ""} &rarr;</a></> : <> Any parts store that carries it will do.</>}
      </li>
      <li>
        <b>Ship it to the shop.</b>
        <address>{PROJECT.shipTo.map((l) => <span key={l}>{l}<br /></span>)}</address>
        <button type="button" className="quiet" onClick={() => navigator.clipboard?.writeText(shipTo).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? "Address copied" : "Copy the address"}</button>
      </li>
      <li><b>Put &ldquo;Trans Am&rdquo; and your name on the order,</b> so we know who to thank when the box shows up.</li>
    </ol>
  );
}

export function Adopt({ groups }: { groups: { phase: string; parts: Part[] }[] }) {
  const submit = useMutation(api.pledges.submit);
  const [picked, setPicked] = useState<Part | null>(null);
  const [form, setForm] = useState({ name: "", email: "", company: "", credit: "name" as "name" | "company" | "anon", message: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Part | null>(null);
  // The list is cached for up to a minute, so mark what this visitor adopted right away.
  const [mine, setMine] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function pick(p: Part) {
    setPicked(p); setDone(null); setErr("");
    setTimeout(() => document.getElementById("pledge")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) return;
    setBusy(true); setErr("");
    try {
      await submit({ partId: picked._id, name: form.name, email: form.email, company: form.company || undefined, credit: form.credit, message: form.message });
      setDone(picked); setMine((m) => [...m, picked._id]); setPicked(null);
      setForm((f) => ({ ...f, message: "" }));
      setTimeout(() => document.getElementById("pledge")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    } catch (ex) { setErr((ex as Error).message.replace(/^.*Uncaught Error: /, "").split("\n")[0]); }
    finally { setBusy(false); }
  }

  const state = (p: Part) => {
    if (p.status === "installed") return <span className="st done">On the car</span>;
    if (mine.includes(p._id)) return <span className="st claimed">Yours. Thank you</span>;
    if (p.sponsor) return <span className="st claimed">Sponsored by {p.sponsor}</span>;
    if (p.pending) return <span className="st pending">Spoken for</span>;
    if (p.status !== "need" && p.status !== "hot") return <span className="st pending">Ordered</span>;
    return <button type="button" className="st open" onClick={() => pick(p)}>Sponsor this</button>;
  };

  return (
    <>
      {groups.map((g) => (
        <div className="adopt-group" key={g.phase}>
          <h3>{g.phase}</h3>
          <div className="plist">
            {g.parts.map((p) => (
              <div className={`p${p.sponsor || mine.includes(p._id) || (p.status !== "need" && p.status !== "hot") ? " on" : ""}`} key={p._id}>
                <div>
                  <div className="nm">{p.name}{p.qty > 1 ? ` × ${p.qty}` : ""}{p.status === "hot" && !p.sponsor && <span className="hotnow">needed now</span>}</div>
                  <div className="pn">{[p.pn, p.vendor].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="cost">{p.cost > 0 ? money(p.cost * p.qty) : ""}</div>
                <div>{state(p)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {done && (
        <div className="pledge" id="pledge">
          <h3>Thank you. The {done.name} is yours.</h3>
          <p className="ok">Here&rsquo;s all there is to it. We also sent this to <b>{form.email}</b>.</p>
          <HowToSend part={done} />
          <p className="fine">Your name goes on the part right away{form.credit === "anon" ? " (as a friend of the family)" : ""}, and on the build log when it goes on the car.</p>
        </div>
      )}

      {picked && (
        <form className="pledge" id="pledge" onSubmit={send}>
          <h3>Adopt the {picked.name}</h3>
          <p className="fine">{picked.pick ? "We pick this one with you first. Here\u2019s how:" : "You buy it straight from the store and ship it to the shop. Here\u2019s how:"}</p>
          <HowToSend part={picked} />
          <div className="grid">
            <label>Your name<input required value={form.name} onChange={set("name")} autoComplete="name" /></label>
            <label>Email<input required type="email" value={form.email} onChange={set("email")} autoComplete="email" /></label>
            <label>Company <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(optional)</span><input value={form.company} onChange={set("company")} autoComplete="organization" /></label>
            <label>Credit on the site
              <select value={form.credit} onChange={set("credit")}>
                <option value="name">My name</option>
                <option value="company">My company</option>
                <option value="anon">Anonymous, &ldquo;a friend of the family&rdquo;</option>
              </select>
            </label>
          </div>
          <label>A note for Joe, if you like <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(optional)</span><textarea rows={3} value={form.message} onChange={set("message")} /></label>
          {err && <p className="fine" style={{ color: "var(--oxide)" }}>{err}</p>}
          <div className="actions">
            <button type="submit" disabled={busy}>{busy ? "Sending…" : "It's mine. Count me in"}</button>
            <button type="button" className="quiet" onClick={() => setPicked(null)}>Never mind</button>
            <span className="fine">No payment here. We use your email only to send you these steps.</span>
          </div>
        </form>
      )}
    </>
  );
}
