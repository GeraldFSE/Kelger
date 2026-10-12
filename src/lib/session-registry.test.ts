import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readLocalModelSettings, writeLocalModelSettings } from "@/lib/session-registry";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

const settings = { timeUnit: "month" as const, initialTime: 0, finalTime: 6, timeStep: 0.0625 };
const key = "utc2704:session-settings:t";

describe("device copy of a project's time bounds", () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("stores and reads the time bounds, keeping other fields saved under the legacy key", () => {
    expect(readLocalModelSettings("t")).toBeNull();
    storage.setItem(key, JSON.stringify({ privacy: "shared" }));
    writeLocalModelSettings("t", settings);
    expect(readLocalModelSettings("t")).toEqual(settings);
    expect(JSON.parse(storage.getItem(key)!)).toEqual({ privacy: "shared", model: settings });
  });

  it("ignores corrupt or invalid stored settings", () => {
    storage.setItem(key, "{oops");
    expect(readLocalModelSettings("t")).toBeNull();
    storage.setItem(key, JSON.stringify({ model: { ...settings, timeStep: 0 } }));
    expect(readLocalModelSettings("t")).toBeNull();
  });

  it("keeps working when storage refuses writes", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => { throw new Error("full"); } } });
    expect(() => writeLocalModelSettings("t", settings)).not.toThrow();
  });
});

describe("without a browser (server rendering)", () => {
  it("reads and writes nothing", () => {
    expect(readLocalModelSettings("t")).toBeNull();
    expect(() => writeLocalModelSettings("t", settings)).not.toThrow();
  });
});
