import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CalendarRange, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import PageTitle from "@/components/shell/PageTitle";
import EmptyState from "@/components/shell/EmptyState";
import Drawer from "@/components/admin/Drawer";
import { supabaseData } from "@/api/base44Client";
import { fmtDate, fmtTime } from "@/lib/format";

export const Route = createFileRoute("/admin/events")({
  head: () => ({ meta: [{ title: "Events calendar — Rise-Up Bible Church" }] }),
  component: AdminEvents
});

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

const toDateInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const toTimeInput = (iso) => {
  if (!iso) return "09:00";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "09:00";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function occursOn(event, date) {
  const start = new Date(event.starts_at);
  if (Number.isNaN(start.getTime())) return false;
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const first = new Date(start);
  first.setHours(0, 0, 0, 0);
  if (event.recurrence === "weekly") return day >= first && day.getDay() === first.getDay();
  return day.getTime() === first.getTime();
}

function AdminEvents() {
  const [events, setEvents] = useState([]);
  const [state, setState] = useState("loading");
  const [error, setError] = useState(null);
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    location: "",
    date: toDateInput(new Date().toISOString()),
    time: "09:00",
    recurrence: "none"
  });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError(null);
    try {
      const result = await supabaseData.entities.Event.list({ sort: "starts_at", limit: 300 });
      setEvents(result.items || []);
      setState("ready");
    } catch (err) {
      setError(err?.message || "Could not load the calendar.");
      setState("error");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const cells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const list = [];
    for (let i = 0; i < firstWeekday; i += 1) list.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) list.push(new Date(year, month, d));
    return list;
  }, [cursor]);

  const openCreate = (date) => {
    setEditingId(null);
    setForm({
      title: "",
      description: "",
      location: "",
      date: date ? toDateInput(date.toISOString()) : toDateInput(new Date().toISOString()),
      time: "09:00",
      recurrence: "none"
    });
    setOpen(true);
  };

  const openEdit = (event) => {
    setEditingId(event.id);
    setForm({
      title: event.title || "",
      description: event.description || "",
      location: event.location || "",
      date: toDateInput(event.starts_at),
      time: toTimeInput(event.starts_at),
      recurrence: event.recurrence || "none"
    });
    setOpen(true);
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.date) {
      toast("Add a title and date.");
      return;
    }
    setBusy(true);
    const startsAt = new Date(`${form.date}T${form.time || "09:00"}:00`);
    const endsAt = new Date(startsAt.getTime() + 90 * 60000);
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      location: form.location.trim(),
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      recurrence: form.recurrence
    };
    try {
      if (editingId) {
        await supabaseData.entities.Event.update(editingId, payload);
        toast("Event updated", { description: "The member calendar is already in sync." });
      } else {
        await supabaseData.entities.Event.create(payload);
        toast("Event added", { description: "Synced to the member app." });
      }
      setOpen(false);
      load();
    } catch {
      toast("The event couldn’t be saved.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (event) => {
    if (!window.confirm(`Delete “${event.title}”?`)) return;
    try {
      await supabaseData.entities.Event.delete(event.id);
      toast("Event deleted");
      load();
    } catch {
      toast("Couldn’t delete that event.");
    }
  };

  return (
    <div>
      <PageTitle
        eyebrow="Church office"
        title="Events calendar"
        subtitle="Changes sync to the member app"
        actions={
        <button
          type="button"
          onClick={() => openCreate(null)}
          className="pill-btn !border-gold !text-gold">
          
            <Plus className="h-4 w-4" aria-hidden="true" /> New event
          </button>
        } />
      

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
        <div className="glass p-4">
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              className="icon-btn h-9 w-9"
              aria-label="Previous month">
              
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="font-serifd text-[19px] font-bold text-[hsl(var(--foreground))]">
              {cursor.toLocaleDateString("en-ZA", { month: "long", year: "numeric" })}
            </p>
            <button
              type="button"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              className="icon-btn h-9 w-9"
              aria-label="Next month">
              
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1">
            {WEEKDAYS.map((d, i) =>
            <span
              key={`${d}-${i}`}
              className="text-center text-[9.5px] font-semibold uppercase tracking-[0.1em] text-mu">
              
                {d}
              </span>
            )}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((date, index) => {
              if (!date) return <span key={`empty-${index}`} />;
              const dayEvents = events.filter((event) => occursOn(event, date));
              const isToday = toDateInput(date.toISOString()) === toDateInput(new Date().toISOString());
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  onClick={() => openCreate(date)}
                  className={`relative flex h-[52px] flex-col items-center justify-center rounded-[12px] border text-[11.5px] transition-colors text-[hsl(var(--foreground))] ${
                  isToday ?
                  "border-gold bg-[rgba(224,173,85,0.14)] text-gold" :
                  "border-transparent hover:border-[var(--ln)]"}`
                  }
                  aria-label={`${date.getDate()} — add an event`}>
                  
                  {date.getDate()}
                  {dayEvents.length > 0 ?
                  <span className="mt-0.5 flex gap-0.5">
                      {dayEvents.slice(0, 3).map((event) =>
                    <span key={event.id} className="h-1 w-1 rounded-full bg-gold" />
                    )}
                    </span> :
                  null}
                </button>);

            })}
          </div>
        </div>

        <div className="mt-4 lg:mt-0">
          <h2 className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-mu">
            All events
          </h2>
          {state === "loading" ?
          <div className="space-y-2.5">
              {[0, 1, 2].map((i) =>
            <div key={i} className="h-[64px] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" />
            )}
            </div> :
          state === "error" ?
          <EmptyState
            icon={CalendarRange}
            title="The calendar didn’t load"
            hint={error}
            action={
            <button type="button" className="pill-btn mt-2" onClick={load}>
                  Try again
                </button>
            } /> :

          events.length === 0 ?
          <EmptyState
            icon={CalendarRange}
            title="No events yet"
            hint="Create the first gathering — it appears in the member app straight away." /> :


          <div className="space-y-2.5">
              {events.map((event) =>
            <div key={event.id} className="glass-row">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-semibold text-[hsl(var(--foreground))]">{event.title}</p>
                    <p className="truncate text-[11px] text-mu">
                      {fmtDate(event.starts_at)} · {fmtTime(event.starts_at)}
                      {event.recurrence === "weekly" ? " · weekly" : ""}
                    </p>
                  </div>
                  <button
                type="button"
                onClick={() => openEdit(event)}
                className="icon-btn h-9 w-9"
                aria-label={`Edit ${event.title}`}>
                
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                type="button"
                onClick={() => remove(event)}
                className="icon-btn h-9 w-9"
                aria-label={`Delete ${event.title}`}>
                
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
            )}
            </div>
          }
        </div>
      </div>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit event" : "New event"}>
        
        <form onSubmit={save} className="space-y-3">
          <div>
            <label htmlFor="event-title" className="mb-1.5 block text-[11px] text-mu">
              Title
            </label>
            <input
              id="event-title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="ph-input"
              required />
            
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="event-date" className="mb-1.5 block text-[11px] text-mu">
                Date
              </label>
              <input
                id="event-date"
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="ph-input"
                required />
              
            </div>
            <div>
              <label htmlFor="event-time" className="mb-1.5 block text-[11px] text-mu">
                Time
              </label>
              <input
                id="event-time"
                type="time"
                value={form.time}
                onChange={(e) => setForm({ ...form, time: e.target.value })}
                className="ph-input" />
              
            </div>
          </div>
          <div>
            <label htmlFor="event-location" className="mb-1.5 block text-[11px] text-mu">
              Location
            </label>
            <input
              id="event-location"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              placeholder="Main Sanctuary"
              className="ph-input" />
            
          </div>
          <div>
            <label htmlFor="event-description" className="mb-1.5 block text-[11px] text-mu">
              Description
            </label>
            <textarea
              id="event-description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={3}
              className="ph-input resize-y" />
            
          </div>
          <div>
            <label htmlFor="event-recurrence" className="mb-1.5 block text-[11px] text-mu">
              Recurrence
            </label>
            <select
              id="event-recurrence"
              value={form.recurrence}
              onChange={(e) => setForm({ ...form, recurrence: e.target.value })}
              className="ph-input">
              
              <option value="none">One-off</option>
              <option value="weekly">Every week</option>
            </select>
          </div>
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? "Saving…" : editingId ? "Save event" : "Add to calendar"}
          </button>
          <p className="text-[10.5px] leading-relaxed text-mu">
            Members see this event immediately and can set a reminder 1 hour or 1 day before.
          </p>
        </form>
      </Drawer>
    </div>);

}