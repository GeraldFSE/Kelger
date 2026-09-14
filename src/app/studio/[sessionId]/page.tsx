import { AuthGate } from "@/components/auth/auth-gate";
import { CloudStudio } from "@/components/studio/cloud-studio";

type SessionPageProps = {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ access?: string }>;
};

export default async function SessionPage({ params, searchParams }: SessionPageProps) {
  const { sessionId } = await params;
  const { access } = await searchParams;

  return <AuthGate><CloudStudio key={sessionId} sessionId={sessionId} sharedAccess={access === "shared"} /></AuthGate>;
}
