import { createFileRoute } from "@tanstack/react-router";
import RecordStudio from "@/components/notes/RecordStudio";

export const Route = createFileRoute("/_authed/notes/record")({
  head: () => ({ meta: [{ title: "Record a voice note — Rise-Up Bible Church" }] }),
  component: RecordNote,
});

function RecordNote() {
  return <RecordStudio />;
}