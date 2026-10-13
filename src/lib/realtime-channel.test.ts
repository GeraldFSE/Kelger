import { describe, expect, it, vi } from "vitest";
import { acquireRealtimeChannel, isRealtimeChannelMessage } from "./realtime-channel";

describe("InsForge realtime channel metadata", () => {
  it("accepts InsForge's realtime-prefixed channel and the plain channel form", () => {
    expect(isRealtimeChannelMessage("studio:project-a", "realtime:studio:project-a")).toBe(true);
    expect(isRealtimeChannelMessage("studio:project-a", "studio:project-a")).toBe(true);
    expect(isRealtimeChannelMessage("studio:project-a", undefined)).toBe(true);
  });

  it("rejects events delivered for a different project channel", () => {
    expect(isRealtimeChannelMessage("studio:project-a", "realtime:studio:project-b")).toBe(false);
  });
});

function createClient() {
  return {
    subscribe: vi.fn(async (channel: string) => ({ ok: true as const, channel, presence: { members: [] } })),
    unsubscribe: vi.fn(),
    disconnect: vi.fn(),
  };
}

describe("shared realtime channel leases", () => {
  it("keeps a shared channel and socket alive until the final consumer releases it", async () => {
    const client = createClient();
    const editor = acquireRealtimeChannel(client, "studio:project-a");
    const projectWatcher = acquireRealtimeChannel(client, "studio:project-a");
    const assistanceWatcher = acquireRealtimeChannel(client, "kelger:assistance");

    await editor.subscribe();
    await projectWatcher.subscribe();
    editor.release();
    expect(client.unsubscribe).not.toHaveBeenCalled();
    expect(client.disconnect).not.toHaveBeenCalled();

    projectWatcher.release();
    expect(client.unsubscribe).toHaveBeenCalledOnce();
    expect(client.unsubscribe).toHaveBeenCalledWith("studio:project-a");
    expect(client.disconnect).not.toHaveBeenCalled();

    assistanceWatcher.release();
    expect(client.unsubscribe).toHaveBeenCalledTimes(2);
    expect(client.disconnect).toHaveBeenCalledOnce();
  });

  it("makes release idempotent and allows independent project channels", () => {
    const client = createClient();
    const groupA = acquireRealtimeChannel(client, "studio:group-a");
    const groupB = acquireRealtimeChannel(client, "studio:group-b");

    groupA.release();
    groupA.release();
    expect(client.unsubscribe).toHaveBeenCalledOnce();
    expect(client.unsubscribe).toHaveBeenCalledWith("studio:group-a");
    expect(client.disconnect).not.toHaveBeenCalled();

    groupB.release();
    expect(client.disconnect).toHaveBeenCalledOnce();
  });

  it("keeps five two-person project groups isolated while sharing one socket", async () => {
    const client = createClient();
    const groups = Array.from({ length: 5 }, (_, index) => [
      acquireRealtimeChannel(client, `studio:group-${index + 1}`),
      acquireRealtimeChannel(client, `studio:group-${index + 1}`),
    ] as const);

    await Promise.all(groups.flatMap((group) => group.map((lease) => lease.subscribe())));
    expect(client.subscribe).toHaveBeenCalledTimes(10);

    for (const group of groups) {
      group[0].release();
      expect(client.unsubscribe).not.toHaveBeenCalledWith(expect.stringMatching(/^studio:/));
    }
    expect(client.disconnect).not.toHaveBeenCalled();

    for (const group of groups) group[1].release();
    expect(client.unsubscribe).toHaveBeenCalledTimes(5);
    expect(client.disconnect).toHaveBeenCalledOnce();
  });
});
