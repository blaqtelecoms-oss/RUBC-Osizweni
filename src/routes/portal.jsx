import { createFileRoute } from "@tanstack/react-router";
import { PortalPage } from "@/pages/PortalPage";

export const Route = createFileRoute("/portal")({
  head: () => ({
    meta: [
      { title: "Choose a portal — Rise-Up Bible Church" },
      { name: "description", content: "Enter the members portal or the church office." },
    ],
  }),
  component: PortalPage,
});