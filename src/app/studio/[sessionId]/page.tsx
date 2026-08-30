import { AuthGate } from "@/components/auth/auth-gate";
import { StudioSession } from "@/components/studio/studio-session";

type SessionPageProps = {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ access?: string }>;
};

export default async function SessionPage({ params, searchParams }: SessionPageProps) {
  const { sessionId } = await params;
  const { access } = await searchParams;

  return <AuthGate><StudioSession key={`${sessionId}-${access === "shared" ? "shared" : "private"}`} sessionId={sessionId} sharedAccess={access === "shared"} /></AuthGate>;
}
