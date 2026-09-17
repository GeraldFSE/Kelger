import { AuthGate } from "@/components/auth/auth-gate";
import { StudioEntry } from "@/components/studio/studio-entry";

export const metadata = {
  title: "Projects | Kelger",
  description: "Manage personal Systems Thinking projects, work offline, and share models by link.",
};

export default function StudioPage() {
  return <AuthGate><StudioEntry /></AuthGate>;
}
