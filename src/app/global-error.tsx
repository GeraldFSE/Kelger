"use client";

import Link from "next/link";

import { SystemState } from "@/components/system-state";
import { Button } from "@/components/ui/button";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <SystemState
          code="500"
          label="Application error"
          title="Kelger needs a restart."
          message="The application could not render this page. Try again, or return home."
          actions={
            <>
              <Button type="button" variant="dark" size="sm" onClick={() => reset()}>Try again</Button>
              <Button asChild variant="secondary" size="sm"><Link href="/">Back home</Link></Button>
            </>
          }
        />
      </body>
    </html>
  );
}
