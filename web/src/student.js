import { DisconnectReason, Room, RoomEvent, Track } from 'livekit-client';
import { createApi } from './api.js';
import { playRemoteAudio } from './audio.js';
import { createChat } from './chat.js';
import { createStage, readShare } from './stage.js';
import { action, card, formatDate, h, show, toast } from './ui.js';

const api = createApi();
const id = location.pathname.split('/').pop();
const lessonPath = `/lessons/${id}`;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const message = (title, text, button) => show(card(h('h1', {}, title), h('p', {}, text), button));
const removed = () => message('Dersten çıkarıldın', 'Öğretmen seni bu dersten çıkardı.');

function enter(lesson) {
  const name = h('input', { id: 'name', required: true, minLength: 2, maxLength: 40, autocomplete: 'name', value: lesson.name ?? '' });
  const code = lesson.needsCode && h('input', { id: 'code', required: true, autocomplete: 'off' });
  const error = h('p', { className: 'error', role: 'alert' });
  show(card(
    h('h1', {}, lesson.title),
    h('p', { className: 'muted' }, formatDate(lesson.startsAt)),
    h('form', {
      async onsubmit(event) {
        event.preventDefault();
        try {
          await api('POST', `${lessonPath}/enter`, { name: name.value, code: code ? code.value : '' });
          await join();
        } catch (e) { error.textContent = e.message; }
      },
    },
    h('label', { htmlFor: 'name' }, 'Adın soyadın'), name,
    code && [h('label', { htmlFor: 'code' }, 'Giriş kodu'), code],
    error, h('button', { className: 'primary wide' }, 'Derse gir')),
  ));
  name.focus();
}

/** Keeps the student on a waiting screen until the lesson opens or a seat frees up. */
async function join() {
  let shown = '';
  const waiting = (title, text) => {
    if (shown !== text) message(title, text);
    shown = text;
  };
  for (;;) {
    let delay = 4000;
    try {
      const lesson = await api('GET', lessonPath);
      document.title = lesson.title;
      if (lesson.removed) { removed(); return; }
      if (!lesson.name) { enter(lesson); return; }
      if (lesson.status === 'live') {
        await classroom(lesson, await api('POST', `${lessonPath}/token`));
        return;
      }
      if (lesson.status === 'ended') waiting('Ders bitti', 'Öğretmen dersi yeniden başlatırsa buradan otomatik girersin.');
      else waiting(lesson.title, `Ders henüz başlamadı. Başlangıç: ${formatDate(lesson.startsAt)}. Bu sayfa açık kalsın, ders başlayınca otomatik girersin.`);
    } catch (error) {
      if (error.status === 404) { message('Ders bulunamadı', 'Bağlantıyı öğretmeninden tekrar iste.'); return; }
      if (error.status === 409) delay = 8000;
      waiting('Bekleniyor', error.status === undefined ? 'Derse bağlanılamadı, tekrar deneniyor…' : error.message);
      if (error.status === undefined) console.error(error);
    }
    // Spread out, so a full class does not ask at the same instant.
    await wait(delay + Math.random() * 2000);
  }
}

async function classroom(lesson, { url, token }) {
  const room = new Room({ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true });
  const stage = createStage({
    fileUrl: (file) => `/api${lessonPath}/files/${file}`,
    emptyText: 'Öğretmenin görüntüsü bekleniyor…',
  });
  const unread = h('span', { className: 'badge', hidden: true });
  const layout = h('div', { className: 'room student' });
  const chat = createChat({
    api, lessonPath, onMessage: () => { if (!layout.classList.contains('side-open')) unread.hidden = false; },
  });
  const audio = playRemoteAudio(room);
  const banner = h('p', { className: 'banner', hidden: true }, 'Bağlantı koptu, yeniden bağlanılıyor…');

  let handUp = false;
  const hand = h('button', {
    onclick: action(async () => {
      await api('POST', `${lessonPath}/hand`, { up: !handUp });
    }),
  });
  const mic = h('button', {
    className: 'primary',
    onclick: action(async () => {
      try {
        await room.localParticipant.setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled);
      } catch (error) {
        console.error(error);
        throw new Error('Mikrofon açılamadı. Tarayıcıdan mikrofon izni ver.');
      }
      controls();
    }),
  });
  const sound = h('button', { className: 'primary', hidden: true, onclick: () => room.startAudio() }, 'Sesi aç');
  function controls() {
    const { localParticipant: me } = room;
    handUp = Boolean(me.attributes.hand);
    hand.textContent = handUp ? 'Elini indir' : 'El kaldır';
    hand.classList.toggle('active', handUp);
    const allowed = Boolean(me.permissions?.canPublish);
    mic.hidden = !allowed;
    mic.textContent = me.isMicrophoneEnabled ? 'Mikrofonu kapat' : 'Mikrofonu aç';
    sound.hidden = room.canPlaybackAudio;
  }

  // LiveKit announces a removed track just before dropping it, so look once it has finished.
  const tracks = () => setTimeout(renderTracks);
  function renderTracks() {
    const teacher = room.getParticipantByIdentity('teacher');
    const track = (source) => {
      const pub = teacher?.getTrackPublication(source);
      return pub && !pub.isMuted ? pub.track ?? null : null;
    };
    stage.setCamera(track(Track.Source.Camera));
    stage.setScreen(track(Track.Source.ScreenShare));
    stage.setEmptyText(teacher ? 'Öğretmenin kamerası kapalı.' : 'Öğretmenin bağlanması bekleniyor…');
  }

  let leaving = false;
  const leave = h('button', { className: 'quiet', onclick: () => { leaving = true; room.disconnect(); } }, 'Dersten ayrıl');

  room
    .on(RoomEvent.TrackSubscribed, tracks)
    .on(RoomEvent.TrackUnsubscribed, tracks)
    .on(RoomEvent.TrackUnpublished, tracks)
    .on(RoomEvent.TrackMuted, tracks)
    .on(RoomEvent.TrackUnmuted, tracks)
    .on(RoomEvent.ParticipantConnected, tracks)
    .on(RoomEvent.ParticipantDisconnected, tracks)
    .on(RoomEvent.RoomMetadataChanged, (metadata) => stage.setShare(readShare(metadata)))
    .on(RoomEvent.DataReceived, (payload, from, kind, topic) => chat.receive(payload, topic))
    .on(RoomEvent.ParticipantAttributesChanged, (changed, who) => { if (who === room.localParticipant) controls(); })
    .on(RoomEvent.ParticipantPermissionsChanged, (previous, who) => {
      if (who !== room.localParticipant) return;
      const allowed = who.permissions?.canPublish;
      if (allowed && !previous?.canPublish) toast('Öğretmen sana söz verdi. Konuşmak için mikrofonunu aç.');
      if (!allowed && previous?.canPublish) {
        who.setMicrophoneEnabled(false).catch(() => {});
        toast('Mikrofonun kapatıldı.');
      }
      controls();
    })
    .on(RoomEvent.LocalTrackPublished, controls)
    .on(RoomEvent.LocalTrackUnpublished, controls)
    .on(RoomEvent.AudioPlaybackStatusChanged, controls)
    .on(RoomEvent.Reconnecting, () => { banner.hidden = false; })
    .on(RoomEvent.Reconnected, () => {
      banner.hidden = true;
      stage.setShare(readShare(room.metadata));
      tracks();
      chat.load().catch(() => {});
    });

  await room.connect(url, token);
  room.on(RoomEvent.Disconnected, (reason) => {
    if (leaving) message('Dersten ayrıldın', lesson.title, h('button', { className: 'primary', onclick: join }, 'Derse geri dön'));
    else if (reason === DisconnectReason.PARTICIPANT_REMOVED) removed();
    else if (reason === DisconnectReason.DUPLICATE_IDENTITY) message('Ders başka bir sekmede açık', 'Bu sekmeyi kapatabilirsin.', h('button', { onclick: join }, 'Burada devam et'));
    else join();
  });

  layout.append(
    h('header', { className: 'topbar' }, h('strong', {}, lesson.title), leave),
    banner,
    h('div', { className: 'room-body' },
      h('div', { className: 'stage-wrap' }, stage.root),
      h('aside', { className: 'side' }, h('h2', {}, 'Sohbet'), chat.root)),
    h('footer', { className: 'controls' }, hand, mic, sound,
      h('button', {
        className: 'side-toggle',
        onclick() { layout.classList.toggle('side-open'); unread.hidden = true; },
      }, 'Sohbet', unread),
      document.fullscreenEnabled && h('button', { onclick: () => (document.fullscreenElement ? document.exitFullscreen() : stage.root.requestFullscreen()) }, 'Tam ekran')),
    audio,
  );
  show(layout);
  controls();
  tracks();
  stage.setShare(readShare(room.metadata));
  chat.load().catch((error) => toast(error.message));
}

join();
