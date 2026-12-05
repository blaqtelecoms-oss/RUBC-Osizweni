import { createFileRoute } from "@tanstack/react-router";

// A server route: a raw HTTP endpoint that lives next to the pages. Handlers get
// request-scoped Supabase clients through context.getSupabase() when they need
// the database. Never define routes under /api/apps or /api/app-logs; those are
// reserved for the hosting platform.
export const Route = createFileRoute("/api/time")({
  server: {
    handlers: {
      GET: async () => Response.json({ now: new Date().toISOString() }, { headers: { "cache-control": "no-store" } }),
    },
  },
});
