/* global Deno */
// Supabase Edge Function: fetch-ccel-section
//
// CCEL sends no CORS headers, so the browser cannot read a section directly.
// This function fetches one public section from CCEL, strips scripts, styles,
// navigation chrome and every attribute except safe links, and returns the
// clean HTML fragment as JSON.
//
// CCEL serves a section three ways, and they do not always agree:
//
//   1. `{section}.html?html=true` — the reader fragment, which is what the page
//      shows, but some pages answer with an error page instead;
//   2. `{section}.html` — the full page, whose `.book-content` block holds the
//      same text when the fragment endpoint fails;
//   3. the work's ThML source (`{version}.xml`), which holds the whole volume.
//
// The function walks those in order, so a member never lands on a blank page.
//
// Deployed with verify_jwt = false: the upstream content is public, and the
// function only ever talks to www.ccel.org.

const ALLOWED_HOST = "www.ccel.org";
const SLUG = /^(?!.*\.\.)[A-Za-z0-9._-]{1,120}$/;
const MAX_BYTES = 24 * 1024 * 1024;
const THIN_TEXT = 400;
// A whole volume is not a section: past this size the reader offers the work's
// sub-sections instead of one huge page.
const MAX_FRAGMENT = 400 * 1024;
// Whole-Bible sets (Matthew Henry's volumes, Schaff) are ~10 MB: too slow to pull
// per page, so those keep their section list instead.
const MAX_XML_BYTES = 4 * 1024 * 1024;
const USER_AGENT = "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)";
const NO_READER = /there does not appear to be a reader compatible version/i;
// CCEL answers a missing or broken page with its own error page (HTTP 200), which
// must never be shown as a chapter.
const ERROR_PAGE =
  /Error\s*-\s*Christian Classics Ethereal Library|Something went wrong|VIEWNAME is \d+|page (?:could not be found|not found)/i;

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

/** Keep only the reading pane of a CCEL section page, if it has one. */
function extractContent(html) {
  const source = String(html || "");
  const start = source.search(/<div[^>]*class="[^"]*\bbook-content\b[^"]*"/i);
  if (start < 0) return "";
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

async function fetchText(url, accept) {
  try {
    const response = await fetch(url, {
      headers: { accept, "user-agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) return "";
    const announced = Number(response.headers.get("content-length") || 0);
    if (announced > MAX_BYTES) return "";
    const text = await response.text();
    return text.length > MAX_BYTES ? "" : text;
  } catch {
    return "";
  }
}

/** The work's XML source, used when neither section page can be read. */
async function fromWorkXml(author, work, section) {
  const parts = String(section).split(".");
  const version = parts[0];
  const rest = parts.slice(1);
  const candidates = [`https://${ALLOWED_HOST}/ccel/${author}/${work}.xml`];
  if (version && version !== work) {
    candidates.push(`https://${ALLOWED_HOST}/ccel/s/${author}/${version}.xml`);
  }

  for (const url of candidates) {
    const xml = await fetchText(url, "application/xml");
    if (!xml || (!xml.startsWith("<?xml") && !xml.includes("<ThML"))) continue;

    // The section's root element is the first id below the volume's own name.
    const rootId = rest[0] || work;
    if (!SLUG.test(rootId)) continue;

    const open = new RegExp(`<div1\\b[^>]*\\bid="${rootId}"`, "i");
    const match = open.exec(xml);
    if (!match) continue;

    const end = xml.indexOf("</div1>", match.index);
    const fragment = end > 0 ? xml.slice(match.index, end + 7) : xml.slice(match.index);
    if (fragment.length > MAX_FRAGMENT * 4) continue;
    const html = sanitizeCcelHtml(thmlToHtml(fragment));
    if (html && html.length <= MAX_FRAGMENT) return html;
  }
  return "";
}

/**
 * The section's HTML: the reader fragment first, then the full page's reading
 * pane, then the volume source.
 */
async function readSection(author, work, section) {
  const base = `https://${ALLOWED_HOST}/ccel/${author}/${work}/${section}.html`;

  const fragment = await fetchText(`${base}?html=true`, "text/html");
  if (fragment && !NO_READER.test(fragment) && !ERROR_PAGE.test(fragment)) {
    const html = sanitizeCcelHtml(fragment);
    if (textLength(html) >= THIN_TEXT) return html;
  }

  const page = await fetchText(base, "text/html");
  if (page && !NO_READER.test(page) && !ERROR_PAGE.test(page)) {
    const html = sanitizeCcelHtml(extractContent(page));
    if (textLength(html) >= THIN_TEXT) return html;
  }

  const xml = await fromWorkXml(author, work, section);
  if (xml) return xml;

  // A heading-only section (a chapter the volume splits into parts): the reader
  // shows its sub-sections, so return the heading rather than an error.
  if (fragment && !NO_READER.test(fragment) && !ERROR_PAGE.test(fragment)) {
    const html = sanitizeCcelHtml(fragment);
    if (textLength(html) > 0) return html;
  }
  if (page && !NO_READER.test(page) && !ERROR_PAGE.test(page)) {
    const html = sanitizeCcelHtml(extractContent(page));
    if (textLength(html) > 0) return html;
  }
  return "";
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      "content-type": "application/json; charset=utf-8",
      // A failure must never be cached and replayed as the chapter's text.
      "cache-control": status >= 400 ? "no-store" : "public, max-age=86400",
    },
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

  const html = await readSection(author, work, section);
  if (html) return json({ html, source: `https://${ALLOWED_HOST}/ccel/${author}/${work}/${section}.html` });

  return json(
    {
      error:
        "CCEL returned no readable text for this section (reader page, full page and source all failed).",
      author,
      work,
      section,
    },
    502,
  );
});
