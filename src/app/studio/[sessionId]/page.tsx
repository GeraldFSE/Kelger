import { AuthGate } from "@/components/auth/auth-gate";
import { CloudStudio } from "@/components/studio/cloud-studio";

type SessionPageProps = {
  params: Promise<{ sessionId: string }>;
};

export default async function SessionPage({ params }: SessionPageProps) {
  const { sessionId } = await params;

  return <AuthGate><CloudStudio key={sessionId} sessionId={sessionId} /></AuthGate>;
}
