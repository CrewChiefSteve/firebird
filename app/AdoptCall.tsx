import Link from "next/link";

type PublicPart = { sponsor: string | null; pending: boolean; status: string };

/** The "Adopt a part" call to action, on the home page and at the end of every build log post. */
export function AdoptCall({ parts }: { parts: PublicPart[] }) {
  if (parts.length === 0) return null;
  const open = parts.filter((p) => !p.sponsor && !p.pending && (p.status === "need" || p.status === "hot")).length;
  return (
    <div className="adopt-call">
      <div>
        <div className="label">Adopt a part</div>
        <h2>{open > 0 ? `${open} part${open === 1 ? "" : "s"} still need${open === 1 ? "s" : ""} a sponsor` : "Every listed part has a sponsor"}</h2>
        <p>Ball joints, bushings, tie rods. Real parts with real prices, going on the car as the build moves along. Pick one and we&rsquo;ll put your name on it when it goes on.</p>
      </div>
      <Link className="btn-big" href="/parts">See the list &rarr;</Link>
    </div>
  );
}
