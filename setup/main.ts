import { addSyncMethod } from "@slidev/client";
import { defineAppSetup } from "@slidev/types";

/**
 * Slidev syncs the presenter and audience windows over BroadcastChannel.
 * Safari (17.6, checked) does not deliver BroadcastChannel messages between
 * windows of a file:// page, so the offline build's presenter view would not
 * move the audience window. Storage events do cross those windows: mirror
 * the non-persisted channels through localStorage. Persisted channels already
 * use localStorage, and duplicate updates in other browsers are idempotent.
 */
export default defineAppSetup(() => {
  if (location.protocol !== "file:") return;
  addSyncMethod({
    enabled: true,
    init(channelKey, onUpdate, _state, persist) {
      if (persist) return undefined;
      const key = `oxifoc-sync:${channelKey}`;
      window.addEventListener("storage", (event) => {
        if (event.key === key && event.newValue) onUpdate(JSON.parse(event.newValue).state);
      });
      return (state, updating) => {
        if (!updating) localStorage.setItem(key, JSON.stringify({ nonce: Math.random(), state }));
      };
    },
  });
});
