import { supabase } from "@/lib/supabase";
import { createEntities } from "@/lib/entities";
import { uploadFile, signedUrl } from "@/lib/storage";

/**
 * The builder probes this path; the app's data and storage operations use Supabase.
 *
 * Reads and writes use the visitor's Supabase session, so Row Level Security
 * decides what they may see and change.
 */

const entities = createEntities(supabase);

const Core = {
  UploadFile: ({ file }) => uploadFile(supabase, file, "public"),
  UploadPublicFile: ({ file }) => uploadFile(supabase, file, "public"),
  UploadPrivateFile: ({ file }) => uploadFile(supabase, file, "private"),
  CreateFileSignedUrl: ({ file_uri, expires_in }) => signedUrl(supabase, file_uri, expires_in),
};

export const supabaseData = {
  entities,
  integrations: { Core },
};
