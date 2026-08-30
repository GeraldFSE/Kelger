"use client";

import Link from "next/link";

import { SystemState } from "@/components/system-state";
import { Button } from "@/components/ui/button";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <SystemState
      code="500"
      label="Unexpected error"
      title="This page needs a refresh."
      message="Something interrupted the page. Try again, or return to the studio if the problem continues."
      actions={
        <>
          <Button type="button" variant="dark" size="sm" onClick={() => reset()}>Try again</Button>
          <Button asChild variant="secondary" size="sm"><Link href="/studio">Open studio</Link></Button>
        </>
      }
    />
  );
}
