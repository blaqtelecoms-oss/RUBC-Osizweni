import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { NotebookPen } from "lucide-react";
import VoiceStudio from "@/components/notes/VoiceStudio";
import TextNoteView from "@/components/notes/TextNoteView";
import EmptyState from "@/components/shell/EmptyState";
import { supabaseData } from "@/api/base44Client";

export const Route = createFileRoute("/_authed/notes/$noteId")({
  component: NoteDetail,
});

function NoteDetail() {
  const { noteId } = Route.useParams();
  const [note, setNote] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    let alive = true;
    supabaseData.entities.Note.get(noteId)
      .then((record) => {
        if (!alive) return;
        setNote(record);
        setState("ready");
      })
      .catch((error) => {
        if (alive) setState(error?.status === 404 ? "missing" : "error");
      });
    return () => {
      alive = false;
    };
  }, [noteId]);

  if (state === "loading") {
    return <div className="glass h-[420px] animate-pulse" aria-label="Loading note" />;
  }

  if (state !== "ready") {
    return (
      <EmptyState
        icon={NotebookPen}
        title={state === "missing" ? "This note isn’t available" : "We couldn’t open this note"}
        hint="It may have been deleted, or it belongs to another member."
      />
    );
  }

  return note.type === "voice" ? <VoiceStudio note={note} /> : <TextNoteView note={note} />;
}