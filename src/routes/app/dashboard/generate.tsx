import { createFileRoute } from "@tanstack/react-router";
import GeneratePage from "@/app/app/dashboard/generate/page";

export const Route = createFileRoute("/app/dashboard/generate")({
  component: GeneratePage,
});
