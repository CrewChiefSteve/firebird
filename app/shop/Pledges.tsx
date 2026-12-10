"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Sponsors from the public Adopt-a-part page. Nothing to approve: a sponsor buys the part and ships it to
 * the shop, and the part is already marked ordered. Release is for a part that never shows up: it takes
 * the sponsor's name off and puts the part back on the Buy list.
 */
export function Pledges() {
  const pledges = useQuery(api.pledges.list);
  const decide = useMutation(api.pledges.decide);
  const [showOld, setShowOld] = useState(false);
  if (!pledges || pledges.length === 0) return null;
  const legacy = pledges.filter((p) => p.status === "new");
  const coming = pledges.filter((p) => p.status === "confirmed" && p.partStatus === "ordered");
  const arrived = pledges.filter((p) => p.status === "confirmed" && p.partStatus !== "ordered");
  const released = pledges.filter((p) => p.status === "declined");
  const when = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const creditText = (p: (typeof pledges)[number]) => p.credit === "anon" ? "anonymous" : p.credit === "company" ? `as ${p.company}` : `as ${p.name}`;
  const release = (p: (typeof pledges)[number]) => { if (confirm(`Release ${p.name} from the ${p.partName}? Their name comes off it${p.partStatus === "ordered" ? " and it goes back on the Buy list" : ""}.`)) decide({ id: p._id, action: "decline" }); };
  const who = (p: (typeof pledges)[number]) => <div className="who">{p.name}{p.company ? `, ${p.company}` : ""} <span className="m">· {when(p.createdAt)} · credit {creditText(p)}</span></div>;

  return (
    <section className="panel">
      <header><h2>Sponsors</h2><span className="hint">{coming.length === 0 ? "no parts on the way from sponsors" : `${coming.length} part${coming.length === 1 ? "" : "s"} on the way from sponsors · nothing to do until the box shows up`}</span></header>
      <div className="bd">
        {legacy.map((p) => (
          <div className="pledge-row" key={p._id}>
            <div>
              {who(p)}
              <div><b>{p.partName}</b> · {p.how === "ship" ? "will buy it and ship it to the shop" : "wants to cover the cost"} (an older pledge, from before sign-ups went automatic)</div>
              <div className="m"><a href={`mailto:${p.email}?subject=${encodeURIComponent("Joe's Trans Am: " + p.partName)}`}>{p.email}</a></div>
              {p.message && <blockquote>{p.message}</blockquote>}
            </div>
            <div className="row">
              <button className="btn primary" onClick={() => decide({ id: p._id, action: "confirm" })}>Confirm</button>
              <button className="btn quiet" onClick={() => { if (confirm(`Decline ${p.name}'s pledge for ${p.partName}?`)) decide({ id: p._id, action: "decline" }); }}>Decline</button>
            </div>
          </div>
        ))}
        {coming.length === 0 && legacy.length === 0 && <div className="empty">No parts on the way. When someone adopts a part, it shows up here and comes off the Buy list.</div>}
        {coming.map((p) => (
          <div className="pledge-row" key={p._id}>
            <div>
              {who(p)}
              <div>Shipping the <b>{p.partName}</b> to the shop. Mark it received when it arrives.</div>
              <div className="m"><a href={`mailto:${p.email}?subject=${encodeURIComponent("Joe's Trans Am: " + p.partName)}`}>{p.email}</a></div>
              {p.message && <blockquote>{p.message}</blockquote>}
            </div>
            <div className="row"><button className="btn quiet" title="It never showed up: take their name off and put the part back on the Buy list" onClick={() => release(p)}>Release</button></div>
          </div>
        ))}
        {arrived.length + released.length > 0 && (
          <>
            <button className="linkbtn" style={{ marginTop: 10 }} onClick={() => setShowOld((s) => !s)}>{showOld ? "Hide" : "Show"} {[arrived.length && `${arrived.length} arrived`, released.length && `${released.length} released`].filter(Boolean).join(", ")}</button>
            {showOld && [...arrived, ...released].map((p) => (
              <div className="pledge-row" key={p._id}>
                <div>
                  <div className="who">{p.name}{p.company ? `, ${p.company}` : ""} <span className="m">· {p.partName} · {p.status === "declined" ? `released${p.decidedAt ? ` ${when(p.decidedAt)}` : ""}` : p.partStatus}</span></div>
                  <div className="m">{p.email}</div>
                  {p.message && <blockquote>{p.message}</blockquote>}
                </div>
                {p.status === "confirmed" && <button className="btn quiet" onClick={() => release(p)}>Release</button>}
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
