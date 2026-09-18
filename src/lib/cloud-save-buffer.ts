type BufferedOperation = {
  id: string; kind: string; baseRevision: number; revision: number;
  nodeId?: string; edgeId?: string; nodePatch?: object; edgePatch?: object;
  nodePositions?: Array<{ nodeId: string; position: { x: number; y: number } }>;
};

export const CLOUD_SAVE_DEBOUNCE_MS = 2000;
export const CLOUD_SAVE_MAX_WAIT_MS = 5000;
const deferredKinds = new Set(["move_nodes", "update_node", "update_edge", "update_title"]);

/** Only adjacent compatible operations combine. Never cross a structural edit. */
export function combineCloudOperations<T extends BufferedOperation>(previous: T, next: T): T | null {
  if (previous.kind !== next.kind) return null;
  const merged = { ...next, id: previous.id, baseRevision: previous.baseRevision };
  if (next.kind === "move_nodes") {
    const positions = new Map((previous.nodePositions ?? []).map((move) => [move.nodeId, move]));
    for (const move of next.nodePositions ?? []) positions.set(move.nodeId, move);
    return { ...merged, nodePositions: [...positions.values()] };
  }
  if (next.kind === "update_node" && previous.nodeId === next.nodeId) return { ...merged, nodePatch: { ...previous.nodePatch, ...next.nodePatch } };
  if (next.kind === "update_edge" && previous.edgeId === next.edgeId) return { ...merged, edgePatch: { ...previous.edgePatch, ...next.edgePatch } };
  return next.kind === "update_title" ? merged : null;
}

/** Serial writes, bounded buffering, and an idle promise covering timers AND requests. */
export function createCloudSaveBuffer<T extends BufferedOperation>(options: {
  send: (operation: T) => Promise<void>;
  onPending: (pending: boolean) => void;
  onError: (error: unknown) => void;
}) {
  let buffer: T[] = [];
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let chain = Promise.resolve();
  let inFlight = 0;
  let failed = false;
  const waiters = new Set<() => void>();
  const pending = () => buffer.length > 0 || inFlight > 0;
  const clearTimers = () => { clearTimeout(debounce); clearTimeout(deadline); debounce = undefined; deadline = undefined; };
  const settle = () => {
    if (pending()) return;
    options.onPending(false);
    for (const resolve of waiters) resolve();
    waiters.clear();
  };
  const whenIdle = () => pending() ? new Promise<void>((resolve) => waiters.add(resolve)) : Promise.resolve();
  const flush = () => {
    clearTimers();
    const batch = buffer;
    buffer = [];
    if (!batch.length) return whenIdle();
    inFlight++;
    chain = chain.then(async () => {
      for (const operation of batch) {
        if (failed) break;
        await options.send(operation);
      }
    }).catch((error: unknown) => {
      failed = true;
      buffer = [];
      clearTimers();
      options.onError(error);
    }).finally(() => { inFlight--; settle(); });
    return whenIdle();
  };
  return {
    pending, whenIdle, flush,
    enqueue(operation: T) {
      if (failed) return;
      options.onPending(true);
      const tail = buffer.at(-1);
      const combined = tail && combineCloudOperations(tail, operation);
      if (combined) buffer[buffer.length - 1] = combined;
      else buffer.push(operation);
      if (!deferredKinds.has(operation.kind)) { void flush(); return; }
      clearTimeout(debounce);
      debounce = setTimeout(() => { void flush(); }, CLOUD_SAVE_DEBOUNCE_MS);
      deadline ??= setTimeout(() => { void flush(); }, CLOUD_SAVE_MAX_WAIT_MS);
    },
  };
}
