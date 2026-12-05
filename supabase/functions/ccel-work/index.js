/* global Deno */
// Supabase Edge Function: ccel-work
//
// The catalogue lists every CCEL work, but each work's table of contents lives on
// its own CCEL page, which the browser cannot read (no CORS headers). This
// function fetches `{author}/{work}.toc.html`, parses the section links and
// returns them as JSON so the reader can open any work in the catalogue.
//
// Deployed with verify_jwt = false: the upstream content is public.

const ALLOWED_HOST = "www.ccel.org";
const SLUG = /^(?!.*\.\.)[A-Za-z0-9._-]{1,120}$/;
const MAX_SECTIONS = 2000;
const USER_AGENT = "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}

function attr(attrs, name) {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  return match ? match[1] : "";
}

function decode(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Section slug from a CCEL table-of-contents link. */
function slugFromHref(href, work) {
  const clean = String(href || "").split("?")[0].split("#")[0];
  if (!/\.html$/i.test(clean)) return "";
  const name = clean.split("/").pop().replace(/\.html$/i, "");
  if (!name || /^(toc|index|Page_)/i.test(name)) return "";
  if (!name.startsWith(`${work}.`) && name !== work) return "";
  return name;
}

/** Parse the section links out of a CCEL table-of-contents page. */
function parseToc(html, work) {
  const sections = [];
  const seen = new Set();

  const push = (href, title, fallback) => {
    const slug = slugFromHref(href, work);
    if (!slug || seen.has(slug)) return;
    const label = decode(title) || decode(fallback) || slug;
    seen.add(slug);
    sections.push({ slug, title: label, order: sections.length + 1 });
  };

  // Standard CCEL contents page: <a class="TOC" href="work.i.html" title="...">
  const tocLinks = /<a\b([^>]*\bclass="[^"]*\bTOC\b[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  let match = tocLinks.exec(html);
  while (match && sections.length < MAX_SECTIONS) {
    push(attr(match[1], "href"), attr(match[1], "title"), match[2]);
    match = tocLinks.exec(html);
  }

  if (sections.length) return sections;

  // Older pages list the same links inside <p class="TOC1"> without the class.
  const plainLinks = /<p[^>]*class="[^"]*TOC[^"]*"[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  match = plainLinks.exec(html);
  while (match && sections.length < MAX_SECTIONS) {
    push(attr(match[1], "href"), "", match[2]);
    match = plainLinks.exec(html);
  }
  return sections;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "GET") return json({ error: "Method not allowed." }, 405);

  const url = new URL(req.url);
  const author = url.searchParams.get("author") || "";
  const work = url.searchParams.get("work") || "";

  if (!SLUG.test(author) || !SLUG.test(work)) {
    return json({ error: "A valid author and work are required." }, 400);
  }

  let upstream;
  try {
    upstream = await fetch(`https://${ALLOWED_HOST}/ccel/${author}/${work}.toc.html`, {
      headers: { accept: "text/html", "user-agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    return json({ error: "CCEL could not be reached." }, 502);
  }

  if (!upstream.ok) {
    // A few short works have no contents page: they are one section named after
    // the work itself, and CCEL serves it at `{work}.html`.
    return json({
      sections: [{ slug: work, title: "Full text", order: 1 }],
      single: true,
    });
  }

  const html = await upstream.text();
  const sections = parseToc(html, work);

  if (!sections.length) {
    return json({
      sections: [{ slug: work, title: "Full text", order: 1 }],
      single: true,
    });
  }

  return json({ sections, single: false });
});
