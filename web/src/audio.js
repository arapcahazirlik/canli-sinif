import { RoomEvent, Track } from 'livekit-client';
import { h } from './ui.js';

/** Plays everyone else's sound. Elements are tracked here because LiveKit may detach them before telling us. */
export function playRemoteAudio(room) {
  const root = h('div', { hidden: true });
  const elements = new Map();
  room
    .on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach();
      elements.set(track.sid, element);
      root.append(element);
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach();
      elements.get(track.sid)?.remove();
      elements.delete(track.sid);
    });
  return root;
}
