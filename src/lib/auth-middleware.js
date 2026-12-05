import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseStatus } from "@tanstack/react-start/server";
import { supabase } from "@/lib/supabase";
import { createServerSupabase } from "@/lib/supabase.server";
import { toAppUser } from "@/lib/supabase-user";

// The lazy context avoids creating Supabase clients for handlers that do not use them.
const bearerToken = (request) => {
  const header = request?.headers?.get("Authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
};

const withGetSupabase = (next, request = getRequest()) => {
  const token = bearerToken(request);
  let clients;
  return next({ context: { getSupabase: () => (clients ??= createServerSupabase(token)) } });
};

// Applied to every server function by src/start.js: forwards the visitor's
// Supabase access token so RLS scopes its database requests to that visitor.
export const authMiddleware = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    if (typeof window === "undefined") return next();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  })
  .server(({ next }) => withGetSupabase(next));

// Applied to every request by src/start.js, so a server route handler
// (`server.handlers`) receives the same request-scoped Supabase clients.
export const supabaseRequestMiddleware = createMiddleware({ type: "request" }).server(({ next, request }) =>
  withGetSupabase(next, request),
);

// Only an auth rejection means "not signed in"; outages propagate as themselves.
const currentUser = async (context) => {
  const { accessToken, client } = context.getSupabase();
  if (!accessToken) return null;

  const { data, error } = await client.auth.getUser(accessToken);
  if (error) {
    if (error.status === 401 || error.status === 403) return null;
    throw error;
  }
  if (!data?.user) return null;

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("*")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  return toAppUser(data.user, profile);
};

// Neither middleware authenticates anyone. Add this to a server function that
// needs a signed-in caller; it rejects anonymous callers and sets `context.user`:
//   createServerFn().middleware([requireUser]).handler(({ context }) => context.user.id)
export const requireUser = createMiddleware({ type: "function" }).server(async ({ next, context }) => {
  const user = await currentUser(context);
  if (!user) {
    setResponseStatus(401);
    throw Object.assign(new Error("Unauthorized"), { status: 401, code: "UNAUTHORIZED" });
  }
  return next({ context: { user } });
});

// The same for a server route: `server: { middleware: [requireUserRoute], handlers }`
// answers anonymous callers with 401 and sets `context.user`. Only on
// src/routes/api/* files: a route's middleware also runs for every route under it.
export const requireUserRoute = createMiddleware({ type: "request" }).server(async ({ next, context }) => {
  const user = await currentUser(context);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return next({ context: { user } });
});
