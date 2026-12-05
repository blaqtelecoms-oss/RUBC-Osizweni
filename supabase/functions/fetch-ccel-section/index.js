/* global Deno */
// Supabase Edge Function: fetch-ccel-section
//
// CCEL sends no CORS headers, so the browser cannot read a section directly.
// This function fetches one public section from CCEL, strips scripts, styles,
// navigation chrome and every attribute except safe links, and returns the
// clean HTML fragment as JSON.
//
// Deployed with verify_jwt = false: the upstream content is public, and the
// function only ever talks to www.ccel.org.

const ALLOWED_HOST = "www.ccel.org";
const SLUG = /^(?!.*\.\.)[A-Za-z0-9._-]{1,120}$/;
const MAX_BYTES = 2 * 1024 * 1024;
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

  let upstream;
  try {
    upstream = await fetch(target, {
      headers: { accept: "text/html", "user-agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    return json({ error: "CCEL could not be reached." }, 502);
  }

  if (!upstream.ok) {
    return json({ error: `CCEL responded ${upstream.status}.` }, 502);
  }

  const size = Number(upstream.headers.get("content-length") || 0);
  if (size > MAX_BYTES) return json({ error: "That section is too large." }, 413);

  const raw = await upstream.text();
  if (/error\s*-\s*christian classics ethereal library/i.test(raw)) {
    return json({ error: "That section could not be found on CCEL." }, 404);
  }

  const html = sanitizeCcelHtml(raw);
  if (!html) return json({ error: "That section came back empty." }, 502);

  return json({ html, source: target });
});
