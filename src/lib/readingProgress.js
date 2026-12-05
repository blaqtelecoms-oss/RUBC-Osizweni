/**
 * Reading progress and bookmarks, stored per member in Supabase
 * (public.book_reading_progress). Row Level Security keeps every row to its owner.
 */

export async function currentUserId(supabase) {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id || null;
}

export async function listReadingProgress(supabase) {
  const { data, error } = await supabase
    .from("book_reading_progress")
    .select("*")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function getReadingProgress(supabase, source, bookId) {
  const userId = await currentUserId(supabase);
  if (!userId) return null;
  const { data, error } = await supabase
    .from("book_reading_progress")
    .select("*")
    .eq("user_id", userId)
    .eq("source", source)
    .eq("book_id", String(bookId))
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveReadingProgress(supabase, book, patch = {}) {
  const userId = await currentUserId(supabase);
  if (!userId) throw new Error("Sign in to save your reading.");

  const row = {
    user_id: userId,
    source: book.source,
    book_id: String(book.book_id),
    title: book.title || "Untitled",
    author: book.author || "Unknown Author",
    cover_url: book.cover_url || null,
    read_url: book.read_url || null,
    ...patch,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("book_reading_progress")
    .upsert(row, { onConflict: "user_id,source,book_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Flip the saved state of a book, creating its progress row when it has none. */
export async function toggleBookmark(supabase, book, current) {
  const next = !current;
  await saveReadingProgress(supabase, book, { is_bookmarked: next });
  return next;
}
