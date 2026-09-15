import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@insforge/sdk/ssr";
export async function requireStudioAdmin() {
  if (!process.env.NEXT_PUBLIC_INSFORGE_URL) redirect("/studio");
  const client = createServerClient({ cookies: await cookies() });
  const { data, error } = await client.auth.getCurrentUser();
  if (error || !data.user) redirect("/sign-in");
  const result = await client.database.rpc("studio_identity");
  if (result.error || result.data?.is_admin !== true) redirect("/studio");
}
