import { SystemState } from "@/components/system-state";

export default function ServerErrorPage() {
  return (
    <SystemState
      code="500"
      label="Unexpected error"
      title="Something went wrong."
      message="Kelger could not finish loading this page. Try again, or return to the studio."
    />
  );
}
