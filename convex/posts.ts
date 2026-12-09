import { internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireCrew } from "./lib";
import { Doc } from "./_generated/dataModel";
import { QueryCtx } from "./_generated/server";

async function withUrls(ctx: QueryCtx, p: Doc<"posts">) {
  const photos = await Promise.all(
    p.photos.map(async (ph) => ({
      caption: ph.caption ?? "",
      url: ph.storageId ? await ctx.storage.getUrl(ph.storageId) : ph.url ?? null,
      storageId: ph.storageId ?? null,
    })),
  );
  return { ...p, photos: photos.filter((x) => x.url) as { caption: string; url: string; storageId: string | null }[] };
}

/** Public: published posts, newest first. */
export const published = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("posts").withIndex("by_date").order("desc").collect();
    const out = [];
    for (const p of rows) if (p.published) out.push(await withUrls(ctx, p));
    return out;
  },
});

/** Public: one post by slug (null if unpublished or missing). An old dated address
 *  (2026-09-14-back-on-the-bench) still finds the post now that addresses carry no date. */
export const bySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const find = (s: string) => ctx.db.query("posts").withIndex("by_slug", (q) => q.eq("slug", s)).unique();
    const undated = slug.replace(DATE_PREFIX, "");
    const p = (await find(slug)) ?? (undated !== slug ? await find(undated) : null);
    if (!p || !p.published) return null;
    return await withUrls(ctx, p);
  },
});

/** Crew: every post including drafts. */
export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    const rows = await ctx.db.query("posts").withIndex("by_date").order("desc").collect();
    return await Promise.all(rows.map((p) => withUrls(ctx, p)));
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireCrew(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// Post addresses carry no date, so a post shared months later doesn't read as old news.
const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "update";
}

export const save = mutation({
  args: {
    id: v.optional(v.id("posts")),
    title: v.string(),
    date: v.string(),
    phase: v.string(),
    summary: v.string(),
    body: v.string(),
    photos: v.array(v.object({ storageId: v.optional(v.id("_storage")), url: v.optional(v.string()), caption: v.optional(v.string()) })),
    published: v.boolean(),
  },
  handler: async (ctx, { id, ...data }) => {
    await requireCrew(ctx);
    const now = Date.now();
    if (id) {
      await ctx.db.patch(id, { ...data, updatedAt: now });
      return id;
    }
    const base = slugify(data.title);
    let slug = base;
    let n = 2;
    while (await ctx.db.query("posts").withIndex("by_slug", (q) => q.eq("slug", slug)).unique()) slug = `${base}-${n++}`;
    return await ctx.db.insert("posts", { ...data, slug, createdAt: now, updatedAt: now });
  },
});

export const remove = mutation({
  args: { id: v.id("posts") },
  handler: async (ctx, { id }) => {
    await requireCrew(ctx);
    const p = await ctx.db.get(id);
    if (!p) return;
    for (const ph of p.photos) if (ph.storageId) await ctx.storage.delete(ph.storageId);
    await ctx.db.delete(id);
  },
});

/** One-time: take the date off the front of every post address.
 *  npx convex run --prod posts:undateSlugs
 *  Safe to run again: posts already without a date are left alone. */
export const undateSlugs = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("posts").collect();
    const taken = new Set(rows.map((p) => p.slug));
    const changed: { from: string; to: string }[] = [];
    for (const p of rows) {
      if (!DATE_PREFIX.test(p.slug)) continue;
      const base = p.slug.replace(DATE_PREFIX, "") || "update";
      let slug = base;
      let n = 2;
      while (taken.has(slug)) slug = `${base}-${n++}`;
      taken.delete(p.slug);
      taken.add(slug);
      await ctx.db.patch(p._id, { slug });
      changed.push({ from: p.slug, to: slug });
    }
    return changed;
  },
});

/** Admin knob: edit a post's text from the CLI without touching its photos.
 *  npx convex run --prod posts:patchText '{"slug":"back-on-the-bench","summary":"..."}'
 */
export const patchText = internalMutation({
  args: { slug: v.string(), title: v.optional(v.string()), summary: v.optional(v.string()), body: v.optional(v.string()) },
  handler: async (ctx, { slug, ...fields }) => {
    const p = await ctx.db.query("posts").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    if (!p) throw new Error(`No post ${slug}`);
    const patch: { title?: string; summary?: string; body?: string } = {};
    for (const [k, val] of Object.entries(fields)) if (val !== undefined) patch[k as keyof typeof patch] = val;
    await ctx.db.patch(p._id, { ...patch, updatedAt: Date.now() });
    return { slug, ...patch };
  },
});

/** Admin knob: move one photo to the front so it becomes the lead picture (front page card, share image, wide shot).
 *  npx convex run --prod posts:setLead '{"slug":"2026-09-17-...","index":5}'
 */
export const setLead = internalMutation({
  args: { slug: v.string(), index: v.number() },
  handler: async (ctx, { slug, index }) => {
    const p = await ctx.db.query("posts").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    if (!p) throw new Error(`No post ${slug}`);
    if (!Number.isInteger(index) || index < 0 || index >= p.photos.length) throw new Error(`Post has ${p.photos.length} photos, index ${index} is out of range`);
    const photos = [p.photos[index], ...p.photos.filter((_, i) => i !== index)];
    await ctx.db.patch(p._id, { photos, updatedAt: Date.now() });
    return photos.map((ph) => ph.caption ?? "");
  },
});

/** Admin knob: take one photo off a post. The uploaded file stays in storage, same as the ✕ in the editor.
 *  npx convex run --prod posts:dropPhoto '{"slug":"2026-09-17-...","index":1}'
 */
export const dropPhoto = internalMutation({
  args: { slug: v.string(), index: v.number() },
  handler: async (ctx, { slug, index }) => {
    const p = await ctx.db.query("posts").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    if (!p) throw new Error(`No post ${slug}`);
    if (!Number.isInteger(index) || index < 0 || index >= p.photos.length) throw new Error(`Post has ${p.photos.length} photos, index ${index} is out of range`);
    const dropped = p.photos[index];
    const photos = p.photos.filter((_, i) => i !== index);
    await ctx.db.patch(p._id, { photos, updatedAt: Date.now() });
    return { dropped: dropped.caption ?? "", left: photos.map((ph) => ph.caption ?? "") };
  },
});

/** Admin knob: an upload URL for posting photos from the CLI. */
export const adminUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => await ctx.storage.generateUploadUrl(),
});

/** Admin knob: create a post from the CLI after uploading its photos with adminUploadUrl. */
export const adminCreate = internalMutation({
  args: {
    title: v.string(),
    date: v.string(),
    phase: v.string(),
    summary: v.string(),
    body: v.string(),
    photos: v.array(v.object({ storageId: v.id("_storage"), caption: v.optional(v.string()) })),
    published: v.boolean(),
  },
  handler: async (ctx, data) => {
    const now = Date.now();
    const base = slugify(data.title);
    let slug = base;
    let n = 2;
    while (await ctx.db.query("posts").withIndex("by_slug", (q) => q.eq("slug", slug)).unique()) slug = `${base}-${n++}`;
    await ctx.db.insert("posts", { ...data, slug, createdAt: now, updatedAt: now });
    return slug;
  },
});
