import { internalMutation, mutation, query, MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { Doc } from "./_generated/dataModel";
import { requireCrew } from "./lib";

/** Today in the shop's time zone, YYYY-MM-DD. The server itself runs on UTC. */
export function shopToday(now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

const nextMonth = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/** Credits are taken off what the giver is owed, so the payer or the giver themself may enter one. */
export function canCredit(me: Doc<"crew">, who: string) {
  return me.canPay || me.short === who;
}

/** Post every month a rule has come due and hasn't posted yet. Safe to run any number of times. */
async function postRule(ctx: MutationCtx, rule: Doc<"creditRules">, today: string) {
  if (rule.stopped) return 0;
  const posted = new Set(
    (await ctx.db.query("payments").withIndex("by_who", (q) => q.eq("who", rule.who)).collect())
      .filter((p) => p.rule === rule._id)
      .map((p) => p.period)
      .concat(rule.skipped ?? []),
  );
  let n = 0;
  for (let m = rule.start; m <= today.slice(0, 7); m = nextMonth(m)) {
    const date = `${m}-${String(rule.day).padStart(2, "0")}`;
    if (date > today || posted.has(m)) continue;
    await ctx.db.insert("payments", {
      who: rule.who, amount: rule.amount, date, note: rule.note, by: rule.by, applied: false, createdAt: Date.now(),
      kind: "credit", rule: rule._id, period: m,
    });
    n++;
  }
  return n;
}

/** Monthly credits, newest first. Anyone on the crew can look. */
export const rules = query({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    const rows = await ctx.db.query("creditRules").collect();
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/** Start a monthly credit. Any months already due (start month onward) post right away. */
export const addRule = mutation({
  args: { who: v.string(), amount: v.number(), note: v.string(), day: v.number(), start: v.string() },
  handler: async (ctx, { who, amount, note, day, start }) => {
    const me = await requireCrew(ctx);
    if (!canCredit(me, who)) throw new Error("Only the payer, or the person giving the credit, can set one up");
    if (!(amount > 0)) throw new Error("Amount has to be more than zero");
    if (!Number.isInteger(day) || day < 1 || day > 28) throw new Error("Pick a day from 1 to 28");
    if (!/^\d{4}-\d{2}$/.test(start)) throw new Error("Start month should look like 2026-12");
    const to = await ctx.db.query("crew").withIndex("by_short", (q) => q.eq("short", who)).unique();
    if (!to) throw new Error(`No crew member ${who}`);
    if (to.canPay) throw new Error("The payer doesn't take credits");
    const id = await ctx.db.insert("creditRules", {
      who, amount: Math.round(amount * 100) / 100, note: note.trim(), day, start, stopped: false, by: me.short, createdAt: Date.now(),
    });
    const rule = (await ctx.db.get(id))!;
    return await postRule(ctx, rule, shopToday());
  },
});

/** Stop a monthly credit. What it already posted stays on the books. */
export const stopRule = mutation({
  args: { id: v.id("creditRules") },
  handler: async (ctx, { id }) => {
    const me = await requireCrew(ctx);
    const rule = await ctx.db.get(id);
    if (!rule) throw new Error("No such monthly credit");
    if (!canCredit(me, rule.who)) throw new Error("Only the payer, or the person giving the credit, can stop it");
    await ctx.db.patch(id, { stopped: true, stoppedAt: Date.now() });
  },
});

/** Daily, from crons.ts: post whatever monthly credits came due. */
export const postDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = shopToday();
    let n = 0;
    for (const rule of await ctx.db.query("creditRules").collect()) n += await postRule(ctx, rule, today);
    return n;
  },
});
