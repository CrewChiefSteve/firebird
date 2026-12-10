import { internalAction, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { requireCrew } from "./lib";
import { buyLink } from "../lib/buylist";
import { PROJECT } from "../lib/project";

const credit = v.union(v.literal("name"), v.literal("company"), v.literal("anon"));
const how = v.union(v.literal("cost"), v.literal("ship"));

/** Most open pledges one email address can make in a day, so one visitor can't empty the list. */
const DAILY_LIMIT = 5;

/**
 * Public: someone adopts a listed part. No sign-in, and nobody has to follow up: the sponsor buys the part
 * from the store and ships it to the shop. Their credit goes on the part right away, and the part moves to
 * "ordered" so it drops off the crew's Buy list and nobody buys it twice. The crew can Release it if it
 * never shows up. `how` is accepted for older app versions and ignored: every pledge is buy-and-ship now.
 */
export const submit = mutation({
  args: { partId: v.id("parts"), name: v.string(), email: v.string(), company: v.optional(v.string()), credit, how: v.optional(how), message: v.string() },
  handler: async (ctx, args) => {
    const name = args.name.trim().slice(0, 80);
    const email = args.email.trim().toLowerCase().slice(0, 120);
    const company = args.company?.trim().slice(0, 80) || undefined;
    const message = args.message.trim().slice(0, 1000);
    if (name.length < 2) throw new Error("Please give us a name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That email doesn't look right.");
    if (args.credit === "company" && !company) throw new Error("Add the company name, or pick a different credit.");
    const part = await ctx.db.get(args.partId);
    if (!part || !part.public) throw new Error("That part isn't listed.");
    if (part.sponsor) throw new Error("Someone already has that one. Pick another, and thank you.");
    if (part.status !== "need" && part.status !== "hot") throw new Error("That one's already been ordered. Pick another, and thank you.");
    const now = Date.now();
    const recent = (await ctx.db.query("pledges").collect()).filter((p) => p.email === email && p.status === "confirmed" && p.createdAt > now - 86_400_000);
    if (recent.length >= DAILY_LIMIT) throw new Error(`That's ${DAILY_LIMIT} parts today, which is very generous. Send those, and come back for more tomorrow.`);
    const id = await ctx.db.insert("pledges", {
      partId: args.partId, partName: part.name, name, email, company, credit: args.credit, how: "ship", message,
      status: "confirmed", createdAt: now, decidedAt: now, prevStatus: part.status,
    });
    await ctx.db.patch(part._id, { sponsor: { name, company, credit: args.credit, pledgeId: id }, status: "ordered", updated: now });
    await ctx.scheduler.runAfter(0, internal.pledges.notify, { id });
    return id;
  },
});

/** Crew: every pledge, newest first, with where its part stands now. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    const rows = await ctx.db.query("pledges").collect();
    const out = [];
    for (const p of rows.sort((a, b) => b.createdAt - a.createdAt)) {
      const part = await ctx.db.get(p.partId);
      out.push({ ...p, partStatus: part?.status ?? null });
    }
    return out;
  },
});

/**
 * Crew. "decline" releases a sponsor: their name comes off the part, and if the part is still waiting
 * to arrive it goes back to hot or need, onto the Buy list. "confirm" is only for pledges made before
 * sign-ups went automatic.
 */
export const decide = mutation({
  args: { id: v.id("pledges"), action: v.union(v.literal("confirm"), v.literal("decline")) },
  handler: async (ctx, { id, action }) => {
    await requireCrew(ctx);
    const p = await ctx.db.get(id);
    if (!p) return;
    const now = Date.now();
    await ctx.db.patch(id, { status: action === "confirm" ? "confirmed" : "declined", decidedAt: now });
    const part = await ctx.db.get(p.partId);
    if (!part) return;
    if (action === "confirm") {
      await ctx.db.patch(part._id, { sponsor: { name: p.name, company: p.company, credit: p.credit, pledgeId: id }, updated: now });
    } else if (part.sponsor?.pledgeId === id) {
      const back = part.status === "ordered" && p.prevStatus ? { status: p.prevStatus } : {};
      await ctx.db.patch(part._id, { sponsor: undefined, ...back, updated: now });
    }
  },
});

export const get = internalQuery({
  args: { id: v.id("pledges") },
  handler: async (ctx, { id }) => {
    const p = await ctx.db.get(id);
    if (!p) return null;
    const part = await ctx.db.get(p.partId);
    return { ...p, qty: part?.qty ?? 1, pn: part?.pn ?? "", vendor: part?.vendor ?? "", buyUrl: part ? buyLink(part)?.url ?? null : null };
  },
});

/**
 * Emails the sponsor what to buy and where to ship it, and sends the crew a heads-up that needs no action.
 * Needs RESEND_API_KEY on the deployment; without it the pledge still works (the page shows the same
 * instructions) and this just returns "skipped".
 *   npx convex env set --prod PLEDGE_FROM "Project Trans Am <pledges@crewchiefsteve.com>"   (a domain verified in Resend)
 *   npx convex env set --prod PLEDGE_TO jencobb@me.com          (the crew heads-up; default)
 *   npx convex env set --prod PLEDGE_REPLY_TO <address>          (where sponsors' replies go; unset = the From address)
 */
export const notify = internalAction({
  args: { id: v.id("pledges") },
  handler: async (ctx, { id }) => {
    const p = await ctx.runQuery(internal.pledges.get, { id });
    if (!p) return "no pledge";
    const key = process.env.RESEND_API_KEY;
    if (!key) return "skipped: RESEND_API_KEY not set";
    const to = process.env.PLEDGE_TO ?? "jencobb@me.com";
    const replyTo = process.env.PLEDGE_REPLY_TO;
    const from = process.env.PLEDGE_FROM ?? "Project Trans Am <pledges@crewchiefsteve.com>";
    const site = process.env.SITE_URL ?? PROJECT.siteUrl;
    const creditText = p.credit === "anon" ? "anonymous" : p.credit === "company" ? `as ${p.company}` : `as ${p.name}`;
    const what = `${p.qty > 1 ? `${p.qty} × ` : ""}${p.partName}${p.pn ? ` (${p.pn}${p.vendor ? `, ${p.vendor}` : ""})` : ""}`;
    const send = (body: object) =>
      fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });

    const r1 = await send({
      from, to: [p.email], ...(replyTo ? { reply_to: replyTo } : {}),
      subject: `Thank you for adopting the ${p.partName}`,
      text: [
        `${p.name},`,
        ``,
        `Thank you. The ${p.partName} on Joe's Trans Am is yours.`,
        ``,
        `1. Buy it: ${what}`,
        p.buyUrl ? `   ${p.buyUrl}` : `   Any parts store that carries it will do.`,
        `2. Ship it to the shop:`,
        ...PROJECT.shipTo.map((l) => `   ${l}`),
        `3. Put "Trans Am" and your name on the order, so we know who to thank when the box shows up.`,
        ``,
        `When it goes on the car, it goes on the build log: ${site}`,
        ``,
        `Jennifer, Steve, and Nick`,
      ].join("\n"),
    });
    const r2 = await send({
      from, to: [to], reply_to: p.email,
      subject: `Adopted: ${p.partName} by ${p.name}`,
      text: [
        `Nothing to do. ${p.name}${p.company ? ` (${p.company})` : ""} is buying the ${p.partName} and shipping it to the shop.`,
        `Credit on the site: ${creditText}. Email: ${p.email}`,
        p.message ? `\nTheir note for Joe:\n${p.message}` : "",
        `\nIt's marked ordered, so it's off the Buy list. When the box shows up, mark it received.`,
        `If it never arrives, Release it on the Parts tab (${site}/shop) and it goes back on the Buy list.`,
      ].join("\n"),
    });
    return `sponsor:${r1.status} crew:${r2.status}`;
  },
});
