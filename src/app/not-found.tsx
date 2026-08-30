import { SystemState } from "@/components/system-state";

export default function NotFound() {
  return (
    <SystemState
      code="404"
      label="Page not found"
      title="This page is not here."
      message="The address may be out of date, or the project link may be incomplete."
    />
  );
}
