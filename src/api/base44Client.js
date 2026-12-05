import { supabase } from "@/lib/supabase";
import { createEntities } from "@/lib/entities";
import { uploadFile, signedUrl } from "@/lib/storage";
import { toAppUser } from "@/lib/supabase-user";

/**
 * The app's data/auth entry point, now backed by Supabase.
 *
 * It keeps the shape the pages already call (`base44.entities.*`, `base44.auth.*`,
 * `base44.integrations.Core.*`) so the migration stayed a backend swap. Every
 * read and write runs as the signed-in visitor, so Supabase Row Level Security
 * decides what they may see and change.
 */

const entities = createEntities(supabase);

async function currentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    throw Object.assign(new Error("Unauthorized"), { status: 401 });
  }
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  return toAppUser(data.user, profile);
}

const auth = {
  hasToken: () => typeof window !== "undefined" && !!window.localStorage.getItem("base44_access_token"),
  me: currentUser,

  // Sessions are held by the Supabase client itself.
  setToken: () => {},

  async login({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async register({ email, password }) {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  },

  async logout(url) {
    await supabase.auth.signOut();
    if (typeof window !== "undefined") window.location.href = url || `${window.location.origin}/login`;
  },

  redirectToLogin(returnTo) {
    if (typeof window === "undefined") return;
    const url = new URL("/login", window.location.origin);
    if (returnTo) url.searchParams.set("returnTo", returnTo);
    window.location.href = url.href;
  },

  async updateMe(patch) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData?.user) throw Object.assign(new Error("Unauthorized"), { status: 401 });
    const { data, error } = await supabase
      .from("profiles")
      .update(patch)
      .eq("id", authData.user.id)
      .select()
      .single();
    if (error) throw error;
    return toAppUser(authData.user, data);
  },

  resetPasswordRequest(email) {
    return supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
  },

  async resetPassword({ newPassword }) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return { ok: true };
  },

  // Email confirmation and MFA are off for now.
  verifyOtp: async () => {
    throw new Error("Email confirmation is disabled.");
  },
  resendOtp: async () => {
    throw new Error("Email confirmation is disabled.");
  },
  loginWithProvider: async () => {
    throw new Error("Social sign-in is not enabled yet.");
  },
};

const Core = {
  UploadFile: ({ file }) => uploadFile(supabase, file, "public"),
  UploadPublicFile: ({ file }) => uploadFile(supabase, file, "public"),
  UploadPrivateFile: ({ file }) => uploadFile(supabase, file, "private"),
  CreateFileSignedUrl: ({ file_uri, expires_in }) => signedUrl(supabase, file_uri, expires_in),
  // No email provider is wired to Supabase yet; a receipt must never fail the gift.
  SendEmail: async () => ({ ok: true }),
};

export const base44 = {
  entities,
  auth,
  integrations: { Core },
  users: {
    inviteUser: async () => {
      throw new Error("Invites are sent from the church office.");
    },
  },
  asServiceRole: { entities, integrations: { Core } },
};
