import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseStatus } from "@tanstack/react-start/server";
import { supabase } from "@/lib/supabase";
import { createServerCompat } from "@/lib/supabase.server";

// Both middlewares hand handlers the same lazy `context.getBase44()`: a
// function, not the client, because it reads the caller's Supabase token from
// the request. A handler that never touches the database must still answer
// without one.
const bearerToken = (request) => {
  const header = request?.headers?.get("Authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
};

const withGetBase44 = (next, request = getRequest()) => {
  const token = bearerToken(request);
  let client;
  return next({ context: { getBase44: () => (client ??= createServerCompat(token)) } });
};

// Applied to every server function by src/start.js: forwards the visitor's
// Supabase access token so `context.getBase44()` acts as them (RLS applies).
export const authMiddleware = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    if (typeof window === "undefined") return next();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  })
  .server(({ next }) => withGetBase44(next));

// Applied to every request by src/start.js, so a server route handler
// (`server.handlers`) receives the same `context.getBase44()` as a server function.
export const base44RequestMiddleware = createMiddleware({ type: "request" }).server(({ next, request }) =>
  withGetBase44(next, request),
);

// Only an auth rejection means "not signed in"; outages propagate as themselves.
const currentUser = (context) =>
  context
    .getBase44()
    .auth.me()
    .catch((error) => {
      if (error?.status === 401 || error?.status === 403) return null;
      throw error;
    });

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
