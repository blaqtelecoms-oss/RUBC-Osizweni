import { createClient } from "@supabase/supabase-js";
import { createEntities } from "@/lib/entities";
import { uploadFile, signedUrl } from "@/lib/storage";
import { toAppUser } from "@/lib/supabase-user";

/**
 * Server-side Supabase access for server functions and server routes.
 *
 * The caller's Supabase access token (forwarded by authMiddleware) scopes every
 * read and write to that visitor through Row Level Security. When the service
 * role key is available it also exposes `asServiceRole` for the handful of
 * operations the app performs on behalf of another record (donation receipts,
 * directory sync); those handlers already check who is allowed to do it.
 */

const url = process.env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
const anonKey =
  process.env.SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function makeClient(key, accessToken) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {},
  });
}

export function createServerCompat(accessToken) {
  const user = makeClient(anonKey, accessToken);
  const service = serviceKey ? makeClient(serviceKey) : user;
  const serviceEntities = createEntities(service);

  const Core = {
    // No email provider is wired to Supabase yet; a receipt must never fail the gift.
    SendEmail: async () => ({ ok: true }),
    UploadPublicFile: ({ file }) => uploadFile(service, file, "public"),
    UploadPrivateFile: ({ file }) => uploadFile(service, file, "private"),
    CreateFileSignedUrl: ({ file_uri, expires_in }) => signedUrl(service, file_uri, expires_in),
  };

  const auth = {
    hasToken: () => !!accessToken,
    async me() {
      if (!accessToken) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      const { data, error } = await user.auth.getUser(accessToken);
      if (error || !data?.user) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      const { data: profile, error: profileError } = await service
        .from("profiles")
        .select("*")
        .eq("id", data.user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      return toAppUser(data.user, profile);
    },
  };

  return {
    auth,
    entities: createEntities(user),
    integrations: { Core },
    users: {
      async inviteUser(email) {
        if (!serviceKey) {
          throw new Error("Set SUPABASE_SERVICE_ROLE_KEY to send member invites.");
        }
        const { error } = await service.auth.admin.inviteUserByEmail(email);
        if (error) throw error;
      },
    },
    asServiceRole: { entities: serviceEntities, integrations: { Core } },
  };
}
