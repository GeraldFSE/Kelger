import { createBrowserClient } from "@insforge/sdk/ssr";

let browserClient: ReturnType<typeof createBrowserClient> | null = null;

export function resetInsForgeBrowserClient() {
  browserClient?.realtime.disconnect();
  browserClient = null;
}

export function getInsForgeBrowserClient() {
  if (!process.env.NEXT_PUBLIC_INSFORGE_URL || !process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY) return null;
  browserClient ??= createBrowserClient();
  return browserClient;
}
