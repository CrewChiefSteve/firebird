// Shared by the website's Parts tab and the phone app's Buy list: where to go to buy a part.

export type Buyable = { name: string; vendor: string; pn: string; note: string; url?: string };

/** One name per store, so "Rock Auto", "RockAuto" and "rockauto.com" land in the same group. */
export function vendorKey(vendor: string) {
  const v = vendor.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!v || v === "tbd") return "Not picked yet";
  if (v.startsWith("rockauto")) return "Rock Auto";
  if (v.startsWith("ebay")) return "eBay";
  if (v.startsWith("npd")) return "NPD";
  if (v.startsWith("classic")) return "Classic Industries";
  if (v.startsWith("autozone")) return "AutoZone";
  return vendor.trim();
}

/** The first token with a digit in it: "Moog K5208" -> "K5208", "Dorman HW2532 (LH) + HW2533 (RH)" -> "HW2532". */
export function partNumber(pn: string) {
  return pn.split(/[\s,+/]+/).find((t) => /\d/.test(t) && !/^\(/.test(t))?.replace(/[()]/g, "") ?? "";
}

const google = (site: string, q: string) => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${q}`)}`;

/** Where the Buy list's "Open" goes for a part, or null when there's nothing to open (local store, no part number). */
export function buyLink(p: Buyable): { url: string; how: string } | null {
  if (p.url?.trim()) return { url: p.url.trim(), how: "saved link" };
  const ebay = `${p.pn} ${p.note}`.match(/ebay item (\d{9,})/i);
  if (ebay) return { url: `https://www.ebay.com/itm/${ebay[1]}`, how: "eBay listing" };
  const num = partNumber(p.pn);
  const key = vendorKey(p.vendor);
  if (key === "Rock Auto" && num) return { url: `https://www.rockauto.com/en/partsearch/?partnum=${encodeURIComponent(num)}`, how: "Rock Auto part number search" };
  if (key === "NPD" && p.pn) return { url: google("npdlink.com", p.pn), how: "search on NPD" };
  if (key === "Classic Industries" && p.pn) return { url: google("classicindustries.com", partNumber(p.pn) || p.pn), how: "search on Classic Industries" };
  // AutoZone rows carry a description, not a part number ("2 quarts"), so search by the part's name.
  if (key === "AutoZone") return { url: google("autozone.com", p.name), how: "search on AutoZone" };
  return null;
}

/** Still to buy: these are the statuses the Buy list shows. */
export function toBuy(status: string) {
  return status === "hot" || status === "need";
}

type Carted = { vendor: string; status: string; qty: number; cost: number; inCart?: { by: string; at: number } };

/**
 * Parts ticked as in a store's cart and not ordered yet, grouped by store. While this isn't empty the
 * Parts screens keep asking "order placed?", so a finished order can't be left sitting on the list.
 */
export function inCartByStore<T extends Carted>(parts: T[]): { vendor: string; parts: T[]; cost: number }[] {
  const groups = new Map<string, T[]>();
  for (const p of parts) {
    if (!p.inCart || !toBuy(p.status)) continue;
    const k = vendorKey(p.vendor);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return [...groups.entries()]
    .map(([vendor, ps]) => ({ vendor, parts: ps, cost: ps.reduce((a, p) => a + p.cost * p.qty, 0) }))
    .sort((a, b) => b.parts.length - a.parts.length);
}

/** No store and no link yet (the LS swap, paint supplies): a sponsor shouldn't buy just any one, so we pick it with them first. */
export function pickTogether(p: Buyable) {
  return vendorKey(p.vendor) === "Not picked yet" && !buyLink(p);
}
