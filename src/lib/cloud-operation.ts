/** JSON drops undefined object fields; explicit null means clear an optional field. */
export function cloudOperation<T extends { nodePatch?: object; edgePatch?: object }>(operation: T): T {
  const clearable = (patch: object) => Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value === undefined ? null : value]));
  return { ...operation, ...(operation.nodePatch ? { nodePatch: clearable(operation.nodePatch) } : {}), ...(operation.edgePatch ? { edgePatch: clearable(operation.edgePatch) } : {}) };
}
