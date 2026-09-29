export function syncErrorMessage(error: string): string {
  if (error.includes("studio_edges_session_id_to_node_id_fkey")) {
    return "The cloud database rejected an arrow target. It may need the update that supports arrows pointing to flows, or the target may be missing.";
  }
  return "Your latest changes could not be saved to the cloud.";
}
