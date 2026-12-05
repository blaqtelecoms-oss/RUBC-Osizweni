/* global Deno */
// Supabase Edge Function: fetch-ccel-section
//
// CCEL sends no CORS headers, so the browser cannot read a section directly.
// This function fetches one public section from CCEL, strips scripts, styles,
// navigation chrome and every attribute except safe links, and returns the
// clean HTML fragment as JSON.
//
// Some CCEL pages are only a chapter heading with the real text in sub-sections.
// When that happens — or when the section page itself fails — the function falls
// back to the work's ThML source, which holds the whole chapter, and returns that
// instead so a member never lands on a blank page.
//
// Deployed with verify_jwt = false: the upstream content is public, and the
// function only ever talks to www.ccel.org.

const ALLOWED_HOST = "www.ccel.org";
const SLUG = /^(?!.*\.\.)[A-Za-z0-9._-]{1,120}$/;
const MAX_BYTES = 24 * 1024 * 1024;
const THIN_TEXT = 400;
// A chapter index page is filled from the work source, but a whole book is not:
// past this size the reader offers its sub-sections instead of one huge page.
const MAX_FRAGMENT = 400 * 1024;
// Whole-Bible sets (Matthew Henry's volumes, Schaff) are ~10 MB: too slow to pull
// per page, so those keep their section list instead.
const MAX_XML_BYTES = 4 * 1024 * 1024;
const USER_AGENT = "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type",
};

const ALLOWED_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "em", "strong",
  "i", "b", "br", "hr", "ul", "ol", "li", "sup", "sub", "span", "a", "div",
]);

const DROP_WITH_CONTENT =
  /<(script|style|iframe|object|embed|form|select|textarea|svg|math|link|meta|base)\b[^>]*>[\s\S]*?<\/\1>/gi;
const DROP_VOID =
  /<(script|style|iframe|object|embed|form|input|button|select|textarea|svg|math|link|meta|base|img)\b[^>]*\/?>/gi;
const NAVBAR = /<table[^>]*class="[^"]*book_navbar[^"]*"[\s\S]*?<\/table>/gi;

function safeHref(attrs) {
  const doubleQuoted = attrs.match(/href\s*=\s*"([^"]*)"/i);
  const singleQuoted = attrs.match(/href\s*=\s*'([^']*)'/i);
  const href = (doubleQuoted && doubleQuoted[1]) || (singleQuoted && singleQuoted[1]) || "";
  return /^https?:\/\//i.test(href) ? href.replace(/"/g, "&quot;") : null;
}

function sanitizeCcelHtml(html) {
  let clean = String(html || "");
  clean = clean.replace(/<!--[\s\S]*?-->/g, " ");
  clean = clean.replace(DROP_WITH_CONTENT, " ");
  clean = clean.replace(DROP_VOID, " ");
  clean = clean.replace(NAVBAR, " ");
  clean = clean.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (match, rawTag, attrs) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return " ";
    if (match.startsWith("</")) return `</${tag}>`;
    if (tag === "br" || tag === "hr") return `<${tag}>`;
    if (tag === "a") {
      const href = safeHref(attrs);
      return href ? `<a href="${href}" target="_blank" rel="noopener noreferrer">` : "<a>";
    }
    return `<${tag}>`;
  });
  clean = clean.replace(/<a>\s*<\/a>/gi, " ");
  clean = clean.replace(/[ \t\r\n]+/g, " ");
  clean = clean.replace(/>\s+</g, "> <").trim();
  return clean;
}

function textLength(html) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
}

/** Keep only the reading pane of a CCEL section page. */
function extractContent(html) {
  const source = String(html || "");
  const start = source.search(/<div[^>]*class="[^"]*\bbook-content\b[^"]*"/i);
  if (start < 0) return source;
  const after = source.slice(start);
  const end = after.search(/<table[^>]*class="[^"]*book_navbar/i);
  return end > 0 ? after.slice(0, end) : after;
}

/** ThML markup (the work's source XML) turned into the HTML subset we allow. */
function thmlToHtml(xml) {
  return String(xml || "")
    .replace(/<\?xml[\s\S]*?\?>/gi, " ")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(pb|scripCom)\b[^>]*\/?>/gi, " ")
    .replace(/<div([2-6])\b[^>]*\btitle="([^"]*)"[^>]*>/gi, (match, level, title) => {
      const tag = `h${Math.min(6, Number(level) + 1)}`;
      return `<${tag}>${title}</${tag}><div>`;
    })
    .replace(/<\/div[2-6]>/gi, "</div>")
    .replace(/<div1\b[^>]*>/gi, "<div>")
    .replace(/<\/div1>/gi, "</div>")
    .replace(/<q\b[^>]*>/gi, "<blockquote>")
    .replace(/<\/q>/gi, "</blockquote>")
    .replace(/<(scripture|note|scripRef|foreign|gloss|term)\b[^>]*>/gi, "<span>")
    .replace(/<\/(scripture|note|scripRef|foreign|gloss|term)>/gi, "</span>")
    .replace(/<td\b[^>]*>/gi, " ")
    .replace(/<\/td>/gi, " ")
    .replace(/<tr\b[^>]*>/gi, "<p>")
    .replace(/<\/tr>/gi, "</p>");
}

/**
 * The whole chapter from the work's XML source, used when the section page is
 * only a heading or cannot be read at all.
 */
async function fromWorkXml(author, work, section) {
  let response;
  try {
    response = await fetch(`https://${ALLOWED_HOST}/ccel/${author}/${work}.xml`, {
      headers: { accept: "application/xml", "user-agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    return "";
  }
  if (!response.ok) return "";

  const announced = Number(response.headers.get("content-length") || 0);
  if (announced > MAX_XML_BYTES) return "";

  const xml = await response.text();
  if (xml.length > MAX_BYTES) return "";

  const prefix = `${work}.`;
  const rest = section.startsWith(prefix) ? section.slice(prefix.length) : section;
  const rootId = rest.split(".")[0];
  if (!SLUG.test(rootId)) return "";

  const open = new RegExp(`<div1\\b[^>]*\\bid="${rootId}"`, "i");
  const match = open.exec(xml);
  if (!match) return "";

  const end = xml.indexOf("</div1>", match.index);
  const fragment = end > 0 ? xml.slice(match.index, end + 7) : xml.slice(match.index);
  if (fragment.length > MAX_FRAGMENT * 4) return "";
  const html = sanitizeCcelHtml(thmlToHtml(fragment));
  return html.length > MAX_FRAGMENT ? "" : html;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "GET") return json({ error: "Method not allowed." }, 405);

  const url = new URL(req.url);
  const author = url.searchParams.get("author") || "";
  const work = url.searchParams.get("work") || "";
  const section = url.searchParams.get("section") || "";

  if (![author, work, section].every((part) => SLUG.test(part))) {
    return json({ error: "A valid author, work and section are required." }, 400);
  }

  const target = `https://${ALLOWED_HOST}/ccel/${author}/${work}/${section}.html?html=true`;

  let upstream = null;
  try {
    upstream = await fetch(target, {
      headers: { accept: "text/html", "user-agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    upstream = null;
  }

  if (upstream && upstream.ok) {
    const size = Number(upstream.headers.get("content-length") || 0);
    if (size <= MAX_BYTES) {
      const raw = await upstream.text();
      const notFound = /error\s*-\s*christian classics ethereal library/i.test(raw);
      if (!notFound) {
        const html = sanitizeCcelHtml(extractContent(raw));
        if (html && textLength(html) >= THIN_TEXT) {
          return json({ html, source: target });
        }
        // A heading-only page: fall through to the work's own text.
        const full = await fromWorkXml(author, work, section);
        if (full) return json({ html: full, source: `${target} (work source)` });
        if (html) return json({ html, source: target, thin: true });
      }
    }
  }

  const fallback = await fromWorkXml(author, work, section);
  if (fallback) return json({ html: fallback, source: "work source" });

  return json({ error: "That section could not be loaded from CCEL." }, 502);
});
