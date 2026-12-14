import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireCrew } from "./lib";
import { Doc } from "./_generated/dataModel";
import { buyLink, pickTogether, toBuy } from "../lib/buylist";

// hot = needed now, need = on the list, hold = parked (keeps the research, drops out of totals and the public page)
const status = v.union(v.literal("hot"), v.literal("need"), v.literal("ordered"), v.literal("received"), v.literal("installed"), v.literal("hold"));
const fields = {
  name: v.string(), phase: v.string(), qty: v.number(), vendor: v.string(), cost: v.number(),
  pn: v.string(), eta: v.string(), status, note: v.string(),
  public: v.optional(v.boolean()),
  url: v.optional(v.string()),
};

/** How a sponsor asked to be shown. */
export function sponsorLabel(s: { name: string; company?: string; credit: "name" | "company" | "anon" }) {
  if (s.credit === "anon") return "a friend of the family";
  if (s.credit === "company" && s.company) return s.company;
  return s.name;
}

/** Public: the parts the crew chose to list, with sponsor credit and where to buy each one, but no email or notes. */
export const publicList = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("parts").collect();
    const out = [];
    for (const p of all) {
      if (!p.public || p.status === "hold") continue;
      const pending = p.sponsor ? false : !!(await ctx.db.query("pledges").withIndex("by_part", (q) => q.eq("partId", p._id)).filter((q) => q.eq(q.field("status"), "new")).first());
      out.push({ _id: p._id, name: p.name, phase: p.phase, qty: p.qty, cost: p.cost, vendor: p.vendor, pn: p.pn, status: p.status, sponsor: p.sponsor ? sponsorLabel(p.sponsor) : null, pending, buyUrl: buyLink(p)?.url ?? null, pick: pickTogether(p) });
    }
    return out;
  },
});

export const setPublic = mutation({
  args: { id: v.id("parts"), public: v.boolean() },
  handler: async (ctx, { id, public: pub }) => {
    await requireCrew(ctx);
    await ctx.db.patch(id, { public: pub, updated: Date.now() });
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    return await ctx.db.query("parts").collect();
  },
});

/** A cart tick only means something while the part is still to buy. Any other status drops it. */
const cartTick = (s: Doc<"parts">["status"]) => (toBuy(s) ? {} : { inCart: undefined });

export const save = mutation({
  args: { id: v.optional(v.id("parts")), ...fields },
  handler: async (ctx, { id, ...data }) => {
    await requireCrew(ctx);
    const row = { ...data, name: data.name.trim(), updated: Date.now() };
    if (id) { await ctx.db.patch(id, { ...row, ...cartTick(row.status) }); return id; }
    return await ctx.db.insert("parts", row);
  },
});

export const advance = mutation({
  args: { id: v.id("parts") },
  handler: async (ctx, { id }) => {
    await requireCrew(ctx);
    const p = await ctx.db.get(id);
    if (!p) return;
    // Tap-to-advance walks the buying workflow. Hot behaves like need; hold comes back to need.
    const next = p.status === "hot" ? "ordered" : p.status === "hold" ? "need" : p.status === "need" ? "ordered" : p.status === "ordered" ? "received" : p.status === "received" ? "installed" : "need";
    await ctx.db.patch(id, { status: next, ...cartTick(next), updated: Date.now() });
  },
});

export const setStatus = mutation({
  args: { id: v.id("parts"), status },
  handler: async (ctx, { id, status: s }) => {
    await requireCrew(ctx);
    await ctx.db.patch(id, { status: s, ...cartTick(s), updated: Date.now() });
  },
});

/**
 * Buy list: tick parts as in the store's cart, or untick them. The tick is saved on the part, so the phone,
 * the website and everyone on the crew see the same cart, and it's still there after the app closes.
 * Only hot or need parts take a tick.
 */
export const setInCart = mutation({
  args: { ids: v.array(v.id("parts")), on: v.boolean() },
  handler: async (ctx, { ids, on }) => {
    const me = await requireCrew(ctx);
    const now = Date.now();
    let n = 0;
    for (const id of ids) {
      const p = await ctx.db.get(id);
      if (!p || !!p.inCart === on) continue;
      if (on && !toBuy(p.status)) continue;
      await ctx.db.patch(id, { inCart: on ? { by: me.short, at: now } : undefined });
      n++;
    }
    return n;
  },
});

/** Buy list: mark the parts Jennifer just bought as ordered. Only hot or need parts move. */
export const markOrdered = mutation({
  args: { ids: v.array(v.id("parts")) },
  handler: async (ctx, { ids }) => {
    await requireCrew(ctx);
    let n = 0;
    for (const id of ids) {
      const p = await ctx.db.get(id);
      if (p && toBuy(p.status)) { await ctx.db.patch(id, { status: "ordered", inCart: undefined, updated: Date.now() }); n++; }
    }
    return n;
  },
});

/** Shared carts, one per vendor. */
export const carts = query({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    return await ctx.db.query("carts").collect();
  },
});

/** Save (or with an empty url, clear) the shared cart link for a vendor. */
export const setCart = mutation({
  args: { vendor: v.string(), url: v.string() },
  handler: async (ctx, { vendor, url }) => {
    const me = await requireCrew(ctx);
    const clean = url.trim();
    if (clean && !/^https:\/\//i.test(clean)) throw new Error("That doesn't look like a link. It should start with https://");
    const row = await ctx.db.query("carts").withIndex("by_vendor", (q) => q.eq("vendor", vendor)).unique();
    if (!clean) { if (row) await ctx.db.delete(row._id); return; }
    if (row) await ctx.db.patch(row._id, { url: clean, by: me.short, updated: Date.now() });
    else await ctx.db.insert("carts", { vendor, url: clean, by: me.short, updated: Date.now() });
  },
});

export const remove = mutation({
  args: { id: v.id("parts") },
  handler: async (ctx, { id }) => {
    await requireCrew(ctx);
    await ctx.db.delete(id);
  },
});

/** Admin knobs for the CLI. adminUpsert matches on name so re-running doesn't duplicate rows.
 *  npx convex run --prod parts:adminList
 *  npx convex run --prod parts:adminUpsert '{"rows":[{"name":"...","phase":"front","qty":2,"vendor":"Rock Auto","cost":21.79,"pn":"Moog K5208","eta":"","status":"need","note":""}]}'
 */
export const adminList = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("parts").collect(),
});

export const adminUpsert = internalMutation({
  args: { rows: v.array(v.object(fields)) },
  handler: async (ctx, { rows }) => {
    const existing = await ctx.db.query("parts").collect();
    const out: string[] = [];
    for (const r of rows) {
      const name = r.name.trim();
      const hit = existing.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (hit) { await ctx.db.patch(hit._id, { ...r, name, ...cartTick(r.status), updated: Date.now() }); out.push("updated " + name); }
      else { await ctx.db.insert("parts", { ...r, name, updated: Date.now() }); out.push("added " + name); }
    }
    return out;
  },
});
