type RevisionedOperation = { id: string; kind: string; baseRevision: number; revision: number };

/** Retry only server-confirmed revision conflicts, keeping operation identity. */
export async function saveCloudOperation<T extends RevisionedOperation>(
  operation: T,
  acknowledgedRevision: number,
  send: (operation: T) => Promise<number>,
  readRevision: () => Promise<number>,
  pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<{ revision: number; reconcile: boolean }> {
  let baseRevision = operation.kind === "import_snapshot" ? operation.baseRevision : acknowledgedRevision;
  let reconcile = baseRevision !== operation.baseRevision;
  for (let attempt = 0; ; attempt++) {
    try {
      const revision = await send({ ...operation, baseRevision, revision: baseRevision + 1 });
      return { revision, reconcile: reconcile || revision !== operation.revision };
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("REVISION_CONFLICT") || operation.kind === "import_snapshot" || attempt >= 3) throw error;
      await pause(100 * 2 ** attempt);
      baseRevision = await readRevision();
      reconcile = true;
    }
  }
}
