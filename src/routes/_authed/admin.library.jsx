import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, Check, Eye, EyeOff, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import PageTitle from "@/components/shell/PageTitle";
import EmptyState from "@/components/shell/EmptyState";
import Drawer from "@/components/admin/Drawer";
import { base44 } from "@/api/base44Client";

export const Route = createFileRoute("/_authed/admin/library")({
  head: () => ({ meta: [{ title: "Library admin — Rise-Up Bible Church" }] }),
  component: AdminLibrary
});

const CATEGORIES = ["Books", "Commentaries", "Devotionals"];
const BLANK = {
  title: "",
  author: "",
  category: "Books",
  description: "",
  file_url: "",
  cover_url: "",
  published: true
};

function AdminLibrary() {
  const [items, setItems] = useState([]);
  const [state, setState] = useState("loading");
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [editingId, setEditingId] = useState(null);
  const [uploading, setUploading] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError(null);
    try {
      const result = await base44.entities.LibraryItem.list({ sort: "-created_date", limit: 200 });
      setItems(result.items || []);
      setState("ready");
    } catch (err) {
      setError(err?.message || "Could not load the library.");
      setState("error");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const uploadFile = async (file, field, label) => {
    if (!file) return;
    setUploading(label);
    try {
      const { file_url } = await base44.integrations.Core.UploadPublicFile({ file });
      setForm((current) => ({ ...current, [field]: file_url }));
      toast(`${label} uploaded`);
    } catch {
      toast(`The ${label.toLowerCase()} couldn’t be uploaded.`);
    } finally {
      setUploading("");
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast("Add a title first.");
      return;
    }
    setBusy(true);
    const payload = {
      ...form,
      title: form.title.trim(),
      author: form.author.trim(),
      category: form.category.trim() || "Books"
    };
    try {
      if (editingId) {
        await base44.entities.LibraryItem.update(editingId, payload);
        toast("Book updated");
      } else {
        await base44.entities.LibraryItem.create(payload);
        toast(payload.published ? "Published to the member library" : "Saved as a draft");
      }
      setOpen(false);
      setForm(BLANK);
      setEditingId(null);
      load();
    } catch {
      toast("The book couldn’t be saved.");
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async (item) => {
    try {
      await base44.entities.LibraryItem.update(item.id, { published: !item.published });
      toast(item.published ? "Unpublished" : "Published to the member library", {
        description: item.title
      });
      load();
    } catch {
      toast("Couldn’t change that visibility.");
    }
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete “${item.title}”?`)) return;
    try {
      await base44.entities.LibraryItem.delete(item.id);
      toast("Book deleted");
      load();
    } catch {
      toast("Couldn’t delete that book.");
    }
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setForm({
      title: item.title || "",
      author: item.author || "",
      category: item.category || "Books",
      description: item.description || "",
      file_url: item.file_url || "",
      cover_url: item.cover_url || "",
      published: item.published !== false
    });
    setOpen(true);
  };

  return (
    <div>
      <PageTitle
        eyebrow="Church office"
        title="Library"
        subtitle="Uploads appear in the members’ library"
        actions={
        <button
          type="button"
          onClick={() => {
            setForm(BLANK);
            setEditingId(null);
            setOpen(true);
          }}
          className="pill-btn !border-gold !text-gold">
          
            <Plus className="h-4 w-4" aria-hidden="true" /> Add book
          </button>
        } />
      

      {state === "loading" ?
      <div className="space-y-2.5">
          {[0, 1, 2].map((i) =>
        <div key={i} className="h-[72px] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" />
        )}
        </div> :
      state === "error" ?
      <EmptyState
        icon={BookOpen}
        title="The library didn’t load"
        hint={error}
        action={
        <button type="button" className="pill-btn mt-2" onClick={load}>
              Try again
            </button>
        } /> :

      items.length === 0 ?
      <EmptyState
        icon={BookOpen}
        title="No books yet"
        hint="Upload the first book, commentary or devotional for the church family."
        action={
        <button type="button" className="pill-btn mt-2" onClick={() => setOpen(true)}>
              Add book
            </button>
        } /> :


      <div className="space-y-2.5">
          {items.map((item) =>
        <div key={item.id} className="glass-row">
              <span className="h-12 w-9 flex-none overflow-hidden rounded-[8px] bg-gradient-to-br from-[#e0ad55] to-[#5e3210]">
                {item.cover_url ?
            <img src={item.cover_url} alt="" className="h-full w-full object-cover" /> :
            null}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-semibold text-[hsl(var(--foreground))]">{item.title}</p>
                <p className="truncate text-[11px] text-mu">
                  {item.author || "No author"} · {item.category || "Book"}
                </p>
              </div>
              <span className={`tag ${item.published ? "" : "!bg-[rgba(25,21,16,0.07)] !text-mu"}`}>
                {item.published ? "Published" : "Draft"}
              </span>
              <button
            type="button"
            onClick={() => startEdit(item)}
            className="icon-btn h-9 w-9"
            aria-label={`Edit ${item.title}`}>
            
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
            type="button"
            onClick={() => togglePublish(item)}
            className="icon-btn h-9 w-9"
            aria-label={item.published ? `Unpublish ${item.title}` : `Publish ${item.title}`}>
            
                {item.published ?
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> :

            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            }
              </button>
              <button
            type="button"
            onClick={() => remove(item)}
            className="icon-btn h-9 w-9"
            aria-label={`Delete ${item.title}`}>
            
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
        )}
        </div>
      }

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit book" : "Add a book"}>
        
        <form onSubmit={save} className="space-y-3">
          <div>
            <label htmlFor="lib-title" className="mb-1.5 block text-[11px] text-mu">
              Title
            </label>
            <input
              id="lib-title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="ph-input"
              required />
            
          </div>
          <div>
            <label htmlFor="lib-author" className="mb-1.5 block text-[11px] text-mu">
              Author
            </label>
            <input
              id="lib-author"
              value={form.author}
              onChange={(e) => setForm({ ...form, author: e.target.value })}
              className="ph-input" />
            
          </div>
          <div>
            <label htmlFor="lib-category" className="mb-1.5 block text-[11px] text-mu">
              Category
            </label>
            <input
              id="lib-category"
              list="lib-categories"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="ph-input" />
            
            <datalist id="lib-categories">
              {CATEGORIES.map((c) =>
              <option key={c} value={c} />
              )}
            </datalist>
          </div>
          <div>
            <label htmlFor="lib-description" className="mb-1.5 block text-[11px] text-mu">
              Description
            </label>
            <textarea
              id="lib-description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={3}
              className="ph-input resize-y" />
            
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] text-mu">
              Book file (PDF, EPUB or DOCX)
            </span>
            <label className="pill-btn w-full cursor-pointer">
              <Upload className="h-4 w-4" aria-hidden="true" />
              {uploading === "Book file" ? "Uploading…" : form.file_url ? "Replace file" : "Upload a file"}
              <input
                type="file"
                accept=".pdf,.epub,.docx,.doc"
                className="hidden"
                onChange={(e) => uploadFile(e.target.files?.[0], "file_url", "Book file")} />
              
            </label>
            {form.file_url ?
            <p className="mt-1 truncate text-[10.5px] text-mu">{form.file_url}</p> :
            null}
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] text-mu">Cover image (optional)</span>
            <label className="pill-btn w-full cursor-pointer">
              <Upload className="h-4 w-4" aria-hidden="true" />
              {uploading === "Cover image" ? "Uploading…" : form.cover_url ? "Replace cover" : "Upload a cover"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => uploadFile(e.target.files?.[0], "cover_url", "Cover image")} />
              
            </label>
          </div>

          <label className="flex items-center gap-3 rounded-[16px] border border-[var(--ln)] px-3 py-2.5">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(e) => setForm({ ...form, published: e.target.checked })}
              className="h-4 w-4 accent-[#e0ad55]" />
            
            <span className="text-[12px] text-[hsl(var(--foreground))]">Publish to the member library</span>
          </label>

          <button type="submit" disabled={busy || !!uploading} className="btn-primary">
            {busy ? "Saving…" : form.published ? "Publish book" : "Save draft"}
          </button>
          <p className="text-[10.5px] leading-relaxed text-mu">
            Files are stored publicly so members can open them from the library.
          </p>
        </form>
      </Drawer>
    </div>);

}