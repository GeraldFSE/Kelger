export type RealtimeSubscribeResponse =
  | { ok: true; channel: string; presence: { members: Array<{ presenceId: string; type?: string }> } }
  | { ok: false; channel: string; error: { message?: string } };

type RealtimeChannelClient = {
  subscribe: (channel: string) => Promise<RealtimeSubscribeResponse>;
  unsubscribe: (channel: string) => void;
  disconnect: () => void;
};

type LeaseState = { references: number; channels: Map<string, number> };

const states = new WeakMap<object, LeaseState>();

/** InsForge event metadata prefixes subscribed channel names with `realtime:`. */
export function isRealtimeChannelMessage(expectedChannel: string, messageChannel?: string | null) {
  if (!messageChannel) return true;
  const normalized = messageChannel.startsWith("realtime:") ? messageChannel.slice("realtime:".length) : messageChannel;
  return normalized === expectedChannel;
}

/** Ref-count a shared SDK socket and channel across independently mounted panels. */
export function acquireRealtimeChannel(client: RealtimeChannelClient, channel: string) {
  let state = states.get(client);
  if (!state) {
    state = { references: 0, channels: new Map() };
    states.set(client, state);
  }

  state.references += 1;
  state.channels.set(channel, (state.channels.get(channel) ?? 0) + 1);
  let released = false;

  return {
    subscribe: () => client.subscribe(channel),
    release: () => {
      if (released) return;
      released = true;

      const channelReferences = (state!.channels.get(channel) ?? 1) - 1;
      if (channelReferences > 0) state!.channels.set(channel, channelReferences);
      else {
        state!.channels.delete(channel);
        client.unsubscribe(channel);
      }

      state!.references -= 1;
      if (state!.references === 0) {
        states.delete(client);
        client.disconnect();
      }
    },
  };
}
