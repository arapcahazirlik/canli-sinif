import {
  AccessToken, DataPacket_Kind, RoomServiceClient, TrackSource, WebhookReceiver,
} from 'livekit-server-sdk';

export const TEACHER = 'teacher';
export const TOKEN_TTL_SECONDS = 60;

const IDLE_ROOM_SECONDS = 15 * 60;

/** Everything the app needs from LiveKit. Browsers get no authority beyond what is granted here. */
export function createMedia({ livekitUrl, livekitKey, livekitSecret, maxStudents }) {
  const rooms = new RoomServiceClient(livekitUrl, livekitKey, livekitSecret);
  const webhooks = new WebhookReceiver(livekitKey, livekitSecret);

  return {
    async token({ room, identity, name }) {
      const teacher = identity === TEACHER;
      const token = new AccessToken(livekitKey, livekitSecret, { identity, name, ttl: TOKEN_TTL_SECONDS });
      token.addGrant({
        room,
        roomJoin: true,
        canSubscribe: true,
        canPublish: teacher,
        canPublishData: false,
        canUpdateOwnMetadata: false,
        ...(teacher && {
          canPublishSources: [
            TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO,
          ],
        }),
      });
      return token.toJwt();
    },
    async ensureRoom(room, metadata) {
      await rooms.createRoom({
        name: room,
        metadata,
        maxParticipants: maxStudents + 1,
        emptyTimeout: IDLE_ROOM_SECONDS,
        departureTimeout: IDLE_ROOM_SECONDS,
      });
    },
    roomExists: async (room) => (await rooms.listRooms([room])).length > 0,
    closeRoom: (room) => rooms.deleteRoom(room),
    setMetadata: (room, metadata) => rooms.updateRoomMetadata(room, metadata),
    participants: async (room) => (await rooms.listParticipants(room)).map((p) => p.identity),
    setMic: (room, identity, on) => rooms.updateParticipant(room, identity, {
      permission: {
        canSubscribe: true,
        canPublish: on,
        canPublishData: false,
        canPublishSources: on ? [TrackSource.MICROPHONE] : [],
      },
      ...(on && { attributes: { hand: '' } }),
    }),
    setHand: (room, identity, up) => rooms.updateParticipant(room, identity, {
      attributes: { hand: up ? String(Date.now()) : '' },
    }),
    remove: (room, identity) => rooms.removeParticipant(room, identity),
    send: (room, message) => rooms.sendData(
      room, new TextEncoder().encode(JSON.stringify(message)), DataPacket_Kind.RELIABLE, { topic: 'chat' },
    ),
    readWebhook: (body, authorization) => webhooks.receive(body, authorization),
  };
}

/** True when LiveKit answered that the room or participant does not exist. */
export const isNotFound = (error) => error?.status === 404 || error?.code === 'not_found';
