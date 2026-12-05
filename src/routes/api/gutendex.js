import { createFileRoute } from "@tanstack/react-router";

// Server route: a same-origin proxy for the Gutendex catalogue.
// Gutendex does not send CORS headers for every client, so the browser asks the
// app instead. Only its catalogue and single-book endpoints are proxied.
const API = "https://gutendex.com/books/";
const ALLOWED_PARAMS = ["topic", "search", "page"];
const USER_AGENT = "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)";

export const Route = createFileRoute("/api/gutendex")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const incoming = new URL(request.url);
        const id = incoming.searchParams.get("id");

        let target;
        if (id) {
          if (!/^\d+$/.test(id)) return new Response("That book id is not valid.", { status: 400 });
          target = new URL(`${API}${id}/`);
        } else {
          target = new URL(API);
          for (const key of ALLOWED_PARAMS) {
            const value = incoming.searchParams.get(key);
            if (value) target.searchParams.set(key, value);
          }
        }

        let upstream;
        try {
          upstream = await fetch(target.toString(), {
            headers: { accept: "application/json", "user-agent": USER_AGENT },
            redirect: "follow",
            signal: AbortSignal.timeout(45000),
          });
        } catch {
          return new Response("The classics catalogue could not be reached.", { status: 502 });
        }
        if (!upstream.ok) {
          return new Response(`The classics catalogue responded ${upstream.status}.`, { status: 502 });
        }

        return new Response(upstream.body, {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
