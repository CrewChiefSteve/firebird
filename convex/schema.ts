import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Who may sign in. Matched against the Clerk email, case-insensitive.
  crew: defineTable({
    email: v.string(),
    name: v.string(),
    short: v.string(), // "steve" | "nick" | "jen" — stable key used in sessions
    color: v.string(),
    canClock: v.boolean(), // Jennifer sees the clock but doesn't punch
    canPay: v.boolean(), // Jennifer marks hours paid
    rate: v.optional(v.number()), // dollars per hour, for the Payroll tab
    order: v.number(),
  }).index("by_email", ["email"]).index("by_short", ["short"]),

  active: defineTable({
    who: v.string(), // crew.short
    start: v.number(),
    phase: v.string(),
    note: v.string(),
  }).index("by_who", ["who"]),

  sessions: defineTable({
    who: v.string(),
    phase: v.string(),
    note: v.string(),
    start: v.number(),
    end: v.number(),
    minutes: v.number(),
    manual: v.boolean(),
    paid: v.boolean(),
    paidAt: v.optional(v.number()),
  }).index("by_start", ["start"]).index("by_who", ["who", "start"]),

  // The whiteboard: self-contained jobs anyone can walk in cold and do. Steps and
  // materials live on the card so nobody has to ask where the POR-15 is.
  jobs: defineTable({
    title: v.string(),
    where: v.string(), // "truck area", "driver door", "bench"
    phase: v.string(), // phases.key / SHOP_PHASES, or "Other"
    priority: v.union(v.literal("now"), v.literal("soon"), v.literal("whenever")),
    time: v.string(), // rough, free text: "1 hr", "half a day"
    needs: v.string(), // tools and materials, one per line, with where they are
    steps: v.string(), // how to do it, one per line
    status: v.union(v.literal("open"), v.literal("claimed"), v.literal("done")),
    claimedBy: v.optional(v.string()), // crew.short
    claimedAt: v.optional(v.number()),
    doneBy: v.optional(v.string()),
    doneAt: v.optional(v.number()),
    result: v.optional(v.string()), // what whoever did it wants the next person to know
    addedBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_status", ["status", "priority"]),

  tasks: defineTable({
    phase: v.string(),
    title: v.string(),
    status: v.union(v.literal("todo"), v.literal("doing"), v.literal("done")),
    order: v.number(),
    note: v.optional(v.string()),
    doneAt: v.optional(v.number()),
  }).index("by_phase", ["phase", "order"]),

  parts: defineTable({
    name: v.string(),
    phase: v.string(),
    qty: v.number(),
    vendor: v.string(),
    cost: v.number(),
    pn: v.string(),
    eta: v.string(), // YYYY-MM-DD or ""
    // hot = needed now, hold = parked but keep the research
    status: v.union(v.literal("hot"), v.literal("need"), v.literal("ordered"), v.literal("received"), v.literal("installed"), v.literal("hold")),
    note: v.string(),
    updated: v.number(),
    public: v.optional(v.boolean()), // listed on the public Adopt-a-part page
    url: v.optional(v.string()), // the exact page to buy it from, for the Buy list
    // Ticked on the Buy list: it's in the store's cart, order not placed yet. Everyone on the crew sees the same ticks.
    inCart: v.optional(v.object({ by: v.string(), at: v.number() })),
    sponsor: v.optional(
      v.object({
        name: v.string(),
        company: v.optional(v.string()),
        credit: v.union(v.literal("name"), v.literal("company"), v.literal("anon")),
        pledgeId: v.optional(v.id("pledges")),
      }),
    ),
  }),

  // Someone offering to cover a part. Jennifer confirms or declines from the Parts tab.
  pledges: defineTable({
    partId: v.id("parts"),
    partName: v.string(),
    name: v.string(),
    email: v.string(),
    company: v.optional(v.string()),
    credit: v.union(v.literal("name"), v.literal("company"), v.literal("anon")),
    how: v.union(v.literal("cost"), v.literal("ship")), // cover the cost, or buy it and ship it to the shop
    message: v.string(),
    status: v.union(v.literal("new"), v.literal("confirmed"), v.literal("declined")),
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    prevStatus: v.optional(v.union(v.literal("hot"), v.literal("need"))), // the part's status before the sponsor took it, for Release
  }).index("by_status", ["status"]).index("by_part", ["partId"]),

  phases: defineTable({
    key: v.string(),
    name: v.string(),
    status: v.union(v.literal("done"), v.literal("active"), v.literal("up-next"), v.literal("later")),
    pct: v.number(),
    blurb: v.string(),
    order: v.number(),
  }).index("by_order", ["order"]).index("by_key", ["key"]),

  posts: defineTable({
    slug: v.string(),
    title: v.string(),
    date: v.string(), // YYYY-MM-DD
    phase: v.string(), // phases.key
    summary: v.string(),
    body: v.string(), // simple markdown
    photos: v.array(
      v.object({
        storageId: v.optional(v.id("_storage")),
        url: v.optional(v.string()), // legacy static photo under /photos
        caption: v.optional(v.string()),
      }),
    ),
    published: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]).index("by_date", ["date"]),

  // The ledger: every dollar spent on the car. Crew out-of-pocket rows wait on reimbursement
  // from Jennifer; rows she paid herself are settled on entry.
  receipts: defineTable({
    who: v.string(), // crew.short of whoever paid
    date: v.string(), // YYYY-MM-DD on the receipt
    vendor: v.string(),
    total: v.number(), // dollars
    phase: v.string(), // phases.key or "other"
    note: v.string(),
    storageId: v.optional(v.id("_storage")), // the receipt scan, if there is one
    kind: v.optional(v.union(v.literal("image"), v.literal("pdf"))),
    reimbursed: v.boolean(),
    reimbursedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_who", ["who", "date"]).index("by_date", ["date"]),

  // Money Jennifer has handed someone toward what they're owed, before a full settle-up,
  // and credits: something a crew member takes off what they're owed (shop rent, say).
  // Open rows come off the Payroll payout either way; settling up closes them out.
  payments: defineTable({
    who: v.string(), // crew.short who got the money, or who gave the credit
    amount: v.number(), // dollars
    date: v.string(), // YYYY-MM-DD
    note: v.string(),
    by: v.string(), // crew.short who recorded it
    applied: v.boolean(), // closed out by a settle-up
    appliedAt: v.optional(v.number()),
    createdAt: v.number(),
    kind: v.optional(v.union(v.literal("payment"), v.literal("credit"))), // missing = payment
    rule: v.optional(v.id("creditRules")), // posted by a monthly credit
    period: v.optional(v.string()), // YYYY-MM the monthly credit was for
  }).index("by_who", ["who", "date"]),

  // A cart someone filled on a vendor's site and shared (Rock Auto's "share cart" link), one per vendor.
  // The Buy list shows it so Jennifer can open the whole order in one click.
  carts: defineTable({
    vendor: v.string(), // vendorKey(), e.g. "Rock Auto"
    url: v.string(),
    by: v.string(), // crew.short
    updated: v.number(),
  }).index("by_vendor", ["vendor"]),

  // A credit that posts itself every month, e.g. Steve's $1,000 shop rent to Jennifer.
  creditRules: defineTable({
    who: v.string(), // crew.short giving the credit
    amount: v.number(),
    note: v.string(),
    day: v.number(), // day of the month it posts, 1-28
    start: v.string(), // first month, YYYY-MM
    stopped: v.boolean(),
    stoppedAt: v.optional(v.number()),
    skipped: v.optional(v.array(v.string())), // months whose posted credit was taken back; don't post again
    by: v.string(),
    createdAt: v.number(),
  }).index("by_who", ["who"]),
});
