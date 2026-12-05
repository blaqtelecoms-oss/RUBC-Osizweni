import { createFileRoute } from "@tanstack/react-router";

// Server route: a same-origin proxy for Project Gutenberg's plain-text files.
// Gutenberg's file hosts send no CORS headers, so the browser cannot fetch a
// book's text directly. Only Gutenberg hosts are allowed — this must never
// become an open proxy. The text is cached at the edge for a day.
const ALLOWED_HOST = /(^|\.)gutenberg\.org$/i;
const MAX_BYTES = 20 * 1024 * 1024;
const USER_AGENT = "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)";

export const Route = createFileRoute("/api/book-text")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const target = new URL(request.url).searchParams.get("url");
        if (!target) return new Response("A book url is required.", { status: 400 });

        let source;
        try {
          source = new URL(target);
        } catch {
          return new Response("That book url is not valid.", { status: 400 });
        }
        if (source.protocol !== "https:" || !ALLOWED_HOST.test(source.hostname)) {
          return new Response("Only Project Gutenberg book files can be fetched.", { status: 403 });
        }

        let upstream;
        try {
          upstream = await fetch(source.toString(), {
            headers: {
              accept: "text/plain, text/html;q=0.9, */*;q=0.5",
              "user-agent": USER_AGENT,
            },
            redirect: "follow",
            signal: AbortSignal.timeout(30000),
          });
        } catch {
          return new Response("The book could not be reached.", { status: 502 });
        }
        if (!upstream.ok) {
          return new Response(`The book responded ${upstream.status}.`, { status: 502 });
        }
        const size = Number(upstream.headers.get("content-length") || 0);
        if (size > MAX_BYTES) return new Response("That book is too large.", { status: 413 });

        return new Response(upstream.body, {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=86400",
          },
        });
      },
    },
  },
});
