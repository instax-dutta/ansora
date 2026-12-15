import { loadPublishedPost } from "@/lib/content/bodies";
import { safeListPosts } from "@/lib/content";
import { blogUrl } from "@/lib/seo/jsonld";
import {
  MARKDOWN_RESPONSE_HEADERS,
  buildAboutMarkdown,
  buildListingMarkdown,
  buildPostMarkdown,
  buildTagMarkdown,
  buildTagsIndexMarkdown,
} from "@/lib/seo/markdown-doc";
import { getSiteConfig } from "@/lib/site-config";
import { resolveTagFromSlug, tagSlug } from "@/lib/utils";

/**
 * Markdown mirror of the public site, reached through content negotiation:
 * a request with `Accept: text/markdown` for a public HTML route is rewritten
 * here (see the `rewrites()` block in next.config.ts).
 *
 * Reached directly it is still a normal, valid route, so agents that prefer
 * explicit paths can use them. It sends `X-Robots-Tag: noindex, follow` because
 * it duplicates the HTML route and must not compete with it.
 *
 * Prerendered like every other public surface: this used to be the last route
 * that ran a function on every request, because a catch-all resolves an
 * arbitrary path. An empty `generateStaticParams` plus `force-static` means
 * "generate whatever is asked for, then cache it" — every existing URL
 * (including the legacy raw-tag forms) keeps resolving, and the answer is
 * served from the CDN instead of a function.
 */
export const dynamic = "force-static";
export const revalidate = 3600;

/**
 * No paths are known at build time on purpose.
 *
 * The mirror resolves any tag spelling, so the path set cannot be enumerated
 * without dropping URLs that work today. Returning an empty list keeps the
 * runtime path open; `force-static` is what caches the result.
 *
 * A static export has no runtime to keep open, so there the mirror is
 * enumerated from the content and shipped as files.
 */
export async function generateStaticParams() {
  if (!process.env.STATIC_EXPORT) return [];
  const posts = (await safeListPosts()).filter((p) => p.published);
  const tags = new Set(
    [...new Set(posts.flatMap((p) => p.tags))].filter((t) => t.trim()).map(tagSlug)
  );
  return [
    { slug: ["about"] },
    // The `/md/blog` and `/md/tags` listing leaves are deliberately absent: a
    // static export writes a route handler's body to the path itself, so a leaf
    // at `/md/blog` would be a file where `/md/blog/<slug>` needs a directory.
    ...posts.map((p) => ({ slug: ["blog", p.slug] })),
    ...[...tags].map((t) => ({ slug: ["tags", t] })),
  ];
}
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string[] }> }
) {
  const { slug } = await params;
  const [config] = await Promise.all([getSiteConfig()]);
  const path = slug.map((s) => s.toLowerCase());

  // /md/about
  if (path.length === 1 && path[0] === "about") {
    return new Response(buildAboutMarkdown(config), {
      headers: MARKDOWN_RESPONSE_HEADERS,
    });
  }

  const posts = await safeListPosts();
  const published = posts.filter((p) => p.published);

  // /md/tags
  if (path.length === 1 && path[0] === "tags") {
    const counts = new Map<string, number>();
    for (const post of published) {
      for (const tag of post.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const entries = [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    return new Response(buildTagsIndexMarkdown(entries, config), {
      headers: MARKDOWN_RESPONSE_HEADERS,
    });
  }

  // /md/tags/<tag> — resolved through the same slug rules as the HTML route so
  // legacy raw-tag URLs keep working here too.
  if (path.length === 2 && path[0] === "tags") {
    const allTags = [...new Set(posts.flatMap((p) => p.tags))].filter((t) =>
      t.trim()
    );
    const tag = resolveTagFromSlug(allTags, slug[1]);
    if (!tag) return new Response("Not found", { status: 404 });
    const tagged = published.filter((p) => p.tags.includes(tag));
    return new Response(buildTagMarkdown(tag, tagged, config), {
      headers: MARKDOWN_RESPONSE_HEADERS,
    });
  }

  // /md/blog
  if (path.length === 1 && path[0] === "blog") {
    return new Response(
      buildListingMarkdown(
        "All posts",
        `Every post published on ${config.title}, newest first.`,
        published,
        config,
        blogUrl(config)
      ),
      { headers: MARKDOWN_RESPONSE_HEADERS }
    );
  }

  // /md/blog/<slug>
  if (path.length === 2 && path[0] === "blog") {
    // Drafts stay private on the markdown mirror too.
    const post = await loadPublishedPost(slug[1]);
    if (!post) return new Response("Not found", { status: 404 });
    return new Response(
      buildPostMarkdown(post.meta, post.content, config),
      { headers: MARKDOWN_RESPONSE_HEADERS }
    );
  }

  return new Response("Not found", { status: 404 });
}
