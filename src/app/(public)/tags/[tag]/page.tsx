import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ContentUnavailable } from "@/components/ContentUnavailable";
import { JsonLd } from "@/components/JsonLd";
import { PostCard } from "@/components/PostCard";
import { getAdapter, safeListPosts } from "@/lib/content";
import type { PostMeta } from "@/lib/content/types";
import { buildTagGraph, tagUrl } from "@/lib/seo/jsonld";
import { withFeeds } from "@/lib/seo/metadata";
import { MIN_POSTS_FOR_TAG_INDEX } from "@/lib/seo/publish";
import { getSiteConfig } from "@/lib/site-config";
import { resolveTagFromSlug, tagSlug } from "@/lib/utils";

export const revalidate = 3600;
// `dynamicParams` stays at its default (true), so a server build still renders
// an unlisted path on demand. A static export cannot, and rejects an explicit
// `true`, so it only ever ships the enumerated paths.

/** One list read per request, shared by generateMetadata and the page body. */
const listPosts = cache(safeListPosts);

export async function generateStaticParams() {
  // A serverless build prerenders each post on demand. A static export has no
  // server to do that, so every path has to be enumerated at build time.
  if (process.env.DEPLOYMENT_MODE === "serverless" && !process.env.STATIC_EXPORT) {
    return [];
  }
  const posts = await (await getAdapter()).listPosts();
  const slugs = new Set(
    posts
      .filter((p) => p.published)
      .flatMap((p) => p.tags)
      .filter((tag) => tag.trim())
      .map((tag) => tagSlug(tag))
  );
  return [...slugs].map((tag) => ({ tag }));
}

/**
 * Resolve a `/tags/<slug>` param to the raw tag it refers to.
 *
 * Backward compatibility: tag URLs used to be the raw tag string, so existing
 * blogs have links like `/tags/SEO` and `/tags/Search%20Engine%20Optimization`
 * out in the wild. Resolution is slug-based, so every one of those still
 * renders, and the canonical below consolidates them onto the normalized URL.
 * Tags that are already URL-safe resolve to themselves, so nothing about them
 * changes.
 */
async function resolveTag(param: string): Promise<{ tag: string | null }> {
  const posts = await listPosts();
  const allTags = [...new Set(posts.flatMap((p) => p.tags))].filter((t) => t.trim());
  return { tag: resolveTagFromSlug(allTags, param) };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tag: string }>;
}): Promise<Metadata> {
  const { tag: param } = await params;
  const [config, { tag }] = await Promise.all([
    getSiteConfig(),
    resolveTag(param),
  ]);
  if (!tag) return { title: "Tag not found", robots: { index: false, follow: true } };

  const posts = await listPosts();
  const tagged = posts.filter((p) => p.published && p.tags.includes(tag));

  return {
    title: `Posts tagged "${tag}"`,
    description: `All published posts on ${config.title} tagged "${tag}".`,
    // Canonicalize onto the normalized slug so legacy raw-tag URLs consolidate
    // here instead of competing with each other.
    alternates: withFeeds(config, tagUrl(config, tag)),
    // A tag page with no posts is empty; one with a single post is a
    // near-duplicate of that post. Both stay crawlable via the tag links on
    // every post, but neither earns an index. See MIN_POSTS_FOR_TAG_INDEX.
    robots: tagged.length < MIN_POSTS_FOR_TAG_INDEX
      ? { index: false, follow: true }
      : undefined,
    openGraph: {
      title: `Posts tagged "${tag}"`,
      description: `All published posts on ${config.title} tagged "${tag}".`,
      url: tagUrl(config, tag),
    },
  };
}

export default async function TagPage({
  params,
}: {
  params: Promise<{ tag: string }>;
}) {
  const { tag: param } = await params;
  const [posts, config, { tag }] = await Promise.all([
    listPosts(),
    getSiteConfig(),
    resolveTag(param),
  ]);
  // A slug that matches no tag at all is a genuine 404.
  if (!tag) notFound();

  const tagged: PostMeta[] = posts.filter(
    (p) => p.published && p.tags.includes(tag)
  );
  const graph = buildTagGraph(config, tag, tagged);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <JsonLd graph={graph} />

      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <Link href="/tags" className="transition-colors hover:text-brand">
          Tags
        </Link>
        <span aria-hidden="true" className="mx-1.5">
          /
        </span>
        <span className="text-ink">{tag}</span>
      </nav>

      <h1 className="mt-3 font-display text-3xl tracking-display text-ink sm:text-4xl">
        Posts tagged &ldquo;{tag}&rdquo;
      </h1>
      <p className="mt-3 text-ink-muted">
        {tagged.length} {tagged.length === 1 ? "post" : "posts"} on {config.title}.
      </p>

      {tagged.length > 0 ? (
        <section
          aria-label={`Posts tagged ${tag}`}
          className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
        >
          {tagged.map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </section>
      ) : (
        <div className="mt-10">
          <ContentUnavailable />
        </div>
      )}
    </div>
  );
}
