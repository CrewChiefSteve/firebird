import { internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireCrew } from "./lib";
import { throughCutoff } from "./clock";
import { canCredit } from "./credits";

/** Every payment on account, newest first. Anyone on the crew can look. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    const rows = await ctx.db.query("payments").collect();
    return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  },
});

/** Jennifer records money paid toward what someone is owed. A credit (kind "credit") is the
 *  other way round: the person takes it off what they're owed, so they may enter it themself. */
export const add = mutation({
  args: { who: v.string(), amount: v.number(), date: v.string(), note: v.string(), kind: v.optional(v.union(v.literal("payment"), v.literal("credit"))) },
  handler: async (ctx, { who, amount, date, note, kind }) => {
    const me = await requireCrew(ctx);
    const credit = kind === "credit";
    if (credit ? !canCredit(me, who) : !me.canPay) throw new Error(credit ? "Only the payer, or the person giving the credit, can record it" : "Only the payer can record payments");
    if (!(amount > 0)) throw new Error("Amount has to be more than zero");
    const to = await ctx.db.query("crew").withIndex("by_short", (q) => q.eq("short", who)).unique();
    if (!to) throw new Error(`No crew member ${who}`);
    if (credit && to.canPay) throw new Error("The payer doesn't take credits");
    return await ctx.db.insert("payments", {
      who, amount: Math.round(amount * 100) / 100, date, note: note.trim(), by: me.short, applied: false, createdAt: Date.now(),
      ...(credit ? { kind: "credit" as const } : {}),
    });
  },
});

/** Take back an open payment or credit entered by mistake. Settled ones stay put.
 *  The person who gave a credit may take back their own. */
export const remove = mutation({
  args: { id: v.id("payments") },
  handler: async (ctx, { id }) => {
    const me = await requireCrew(ctx);
    const row = await ctx.db.get(id);
    if (!row) return;
    if (!(me.canPay || (row.kind === "credit" && row.who === me.short))) throw new Error("Only the payer can remove payments");
    if (row.applied) throw new Error("That payment is already settled");
    if (row.rule && row.period) {
      // A monthly credit taken back for one month stays taken back: the daily run skips that month.
      const rule = await ctx.db.get(row.rule);
      if (rule) await ctx.db.patch(rule._id, { skipped: [...(rule.skipped ?? []), row.period] });
    }
    await ctx.db.delete(id);
  },
});

/** Paid in full: mark hours through the date paid, receipts reimbursed, and open payments settled. */
export const settle = mutation({
  args: { who: v.string(), through: v.string(), cutoff: v.optional(v.number()) },
  handler: async (ctx, { who, through, cutoff: sent }) => {
    const me = await requireCrew(ctx);
    if (!me.canPay) throw new Error("Only the payer can settle up");
    const cutoff = throughCutoff(through, sent);
    const now = Date.now();
    const sessions = await ctx.db.query("sessions").withIndex("by_who", (q) => q.eq("who", who).lte("start", cutoff)).collect();
    for (const s of sessions) if (!s.paid) await ctx.db.patch(s._id, { paid: true, paidAt: now });
    const receipts = await ctx.db.query("receipts").withIndex("by_who", (q) => q.eq("who", who)).collect();
    for (const r of receipts) if (!r.reimbursed) await ctx.db.patch(r._id, { reimbursed: true, reimbursedAt: now });
    const payments = await ctx.db.query("payments").withIndex("by_who", (q) => q.eq("who", who)).collect();
    for (const p of payments) if (!p.applied) await ctx.db.patch(p._id, { applied: true, appliedAt: now });
  },
});

/** Admin knob: record a payment from the CLI.
 *  npx convex run --prod payments:put '{"who":"steve","amount":500,"date":"2026-09-29","note":"","by":"jen"}'
 */
export const put = internalMutation({
  args: { who: v.string(), amount: v.number(), date: v.string(), note: v.string(), by: v.string(), at: v.optional(v.number()) },
  handler: async (ctx, { who, amount, date, note, by, at }) => {
    const to = await ctx.db.query("crew").withIndex("by_short", (q) => q.eq("short", who)).unique();
    if (!to) throw new Error(`No crew member ${who}`);
    return await ctx.db.insert("payments", { who, amount, date, note, by, applied: false, createdAt: at ?? Date.now() });
  },
});
