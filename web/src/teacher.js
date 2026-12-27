import { DisconnectReason, Room, RoomEvent, Track, VideoPresets } from 'livekit-client';
import { createApi } from './api.js';
import { playRemoteAudio } from './audio.js';
import { createChat } from './chat.js';
import { createStage, readShare } from './stage.js';
import { action, card, formatDate, h, show, toast } from './ui.js';

const api = createApi('teacher');
const id = location.pathname.split('/').pop();
const lessonPath = `/lessons/${id}`;

const back = () => h('a', { className: 'button', href: '/' }, 'Derslerime dön');

function lobby(lesson) {
  const live = lesson.status === 'live';
  show(card(
    h('h1', {}, lesson.title),
    h('p', { className: 'muted' }, formatDate(lesson.startsAt)),
    h('p', {}, live ? 'Dersin devam ediyor.' : 'Başlatınca kameran ve mikrofonun açılır, bekleyen öğrenciler derse girer.'),
    h('button', {
      className: 'primary wide',
      onclick: action(async () => {
        await api('POST', `${lessonPath}/start`);
        await classroom(lesson);
      }),
    }, live ? 'Derse dön' : 'Dersi başlat'),
    back(),
  ));
}

const deviceError = (device, error) => {
  console.error(error);
  const reason = {
    NotAllowedError: 'Tarayıcının adres çubuğundan izin ver.',
    NotFoundError: 'Bilgisayara bağlı bir cihaz bulunamadı.',
    NotReadableError: 'Başka bir program kullanıyor olabilir.',
  }[error?.name] ?? 'Tekrar dene.';
  return `${device} açılamadı. ${reason}`;
};

async function classroom(lesson) {
  const { url, token } = await api('POST', `${lessonPath}/token`);
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
    publishDefaults: {
      videoEncoding: { maxBitrate: 1_200_000, maxFramerate: 25 },
      screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 15 },
    },
  });
  await room.connect(url, token);
  const me = room.localParticipant;

  // --- Shared file -----------------------------------------------------------

  let share = readShare(room.metadata);
  let pages = 1;
  const pageText = h('span', { className: 'page-number' });
  const previous = h('button', { 'aria-label': 'Önceki sayfa', onclick: () => turn(-1) }, '‹');
  const next = h('button', { 'aria-label': 'Sonraki sayfa', onclick: () => turn(1) }, '›');
  const pager = h('div', { className: 'pager' }, previous, pageText, next,
    h('button', { onclick: () => setShare(null) }, 'Dosyayı kapat'));
  const stage = createStage({
    fileUrl: (file) => `/api${lessonPath}/files/${file}?role=teacher`,
    emptyText: 'Kameran kapalı.',
    onDocument(info) { pages = info.pages; renderPager(); },
  });
  function renderPager() {
    const screen = me.isScreenShareEnabled;
    pager.hidden = !share || screen;
    if (!share) return;
    pageText.textContent = `${share.page} / ${pages}`;
    previous.disabled = share.page <= 1;
    next.disabled = share.page >= pages;
  }
  // Fast page turns collapse into the latest one, so students never end on an old page.
  let sending = false;
  let dirty = false;
  async function sendShare() {
    dirty = true;
    if (sending) return;
    sending = true;
    try {
      while (dirty) {
        dirty = false;
        await api('PUT', `${lessonPath}/share`, { file: share?.file.id ?? null, page: share?.page ?? 1 });
      }
    } catch (error) {
      toast(`Öğrencilere gönderilemedi: ${error.message}`);
    } finally {
      sending = false;
    }
  }
  function setShare(value) {
    share = value;
    if (value?.file.type !== 'application/pdf') pages = 1;
    stage.setShare(share);
    renderPager();
    renderFiles();
    return sendShare();
  }
  function turn(step) {
    if (!share) return;
    const page = Math.min(Math.max(share.page + step, 1), pages);
    if (page !== share.page) setShare({ ...share, page });
  }
  document.addEventListener('keydown', (event) => {
    if (event.target.closest('input') || pager.hidden) return;
    if (['ArrowRight', 'PageDown'].includes(event.key)) turn(1);
    if (['ArrowLeft', 'PageUp'].includes(event.key)) turn(-1);
  });

  let files = await api('GET', `${lessonPath}/files`);
  const fileList = h('ul', { className: 'people' });
  function renderFiles() {
    fileList.replaceChildren(...files.map((file) => {
      const open = share?.file.id === file.id;
      return h('li', {}, h('span', { className: 'person-name' }, file.name),
        h('button', {
          className: open ? 'active' : '',
          onclick: action(async () => {
            if (open) { await setShare(null); return; }
            if (me.isScreenShareEnabled) await me.setScreenShareEnabled(false);
            await setShare({ file, page: 1 });
          }),
        }, open ? 'Kapat' : 'Göster'),
        h('button', {
          className: 'quiet',
          onclick: action(async () => {
            if (!window.confirm(`"${file.name}" silinsin mi?`)) return;
            if (open) await setShare(null);
            await api('DELETE', `${lessonPath}/files/${file.id}`);
            files = files.filter((f) => f !== file);
            renderFiles();
          }),
        }, 'Sil'));
    }));
  }
  const picker = h('input', {
    type: 'file', accept: '.pdf,.png,.jpg,.jpeg,.webp', hidden: true,
    async onchange() {
      const file = picker.files[0];
      picker.value = '';
      if (!file) return;
      upload.disabled = true;
      upload.textContent = 'Yükleniyor…';
      try {
        if (file.size > 50 * 1024 * 1024) throw new Error('Dosya 50 MB sınırını aşıyor.');
        const saved = await api('POST', `${lessonPath}/files?name=${encodeURIComponent(file.name)}`, file);
        files.push(saved);
        renderFiles();
      } catch (error) {
        toast(error.message);
      } finally {
        upload.disabled = false;
        upload.textContent = 'Dosya yükle';
      }
    },
  });
  const upload = h('button', { className: 'primary wide', onclick: () => picker.click() }, 'Dosya yükle');

  // --- Students --------------------------------------------------------------

  const people = h('ul', { className: 'people' });
  const noPeople = h('p', { className: 'muted' }, 'Henüz öğrenci yok.');
  const studentLink = `${location.origin}/ders/${id}`;
  const copy = h('button', {
    onclick: action(async () => {
      try { await navigator.clipboard.writeText(studentLink); toast('Bağlantı kopyalandı.'); } catch { window.prompt('Öğrenci bağlantısı', studentLink); }
    }),
  }, 'Öğrenci bağlantısını kopyala');
  const peopleTab = h('button', { role: 'tab' });
  function renderPeople() {
    const students = [...room.remoteParticipants.values()]
      .map((p) => ({ p, hand: Number(p.attributes.hand) || 0, mic: Boolean(p.permissions?.canPublish) }))
      .sort((a, b) => (b.mic - a.mic) || ((a.hand || Infinity) - (b.hand || Infinity) || 0)
        || a.p.name.localeCompare(b.p.name, 'tr'));
    const hands = students.filter((s) => s.hand).length;
    peopleTab.replaceChildren(`Öğrenciler (${students.length})`, hands ? h('span', { className: 'badge' }, `✋ ${hands}`) : '');
    noPeople.hidden = students.length > 0;
    people.replaceChildren(...students.map(({ p, hand, mic }) => {
      const path = `${lessonPath}/students/${p.identity}`;
      return h('li', { className: p.isSpeaking ? 'speaking' : '' },
        h('span', { className: 'person-name' }, hand ? '✋ ' : '', p.name),
        h('button', {
          className: mic ? 'active' : '', onclick: action(() => api('POST', `${path}/mic`, { on: !mic })),
        }, mic ? 'Sözü al' : 'Söz ver'),
        hand > 0 && !mic && h('button', { className: 'quiet', onclick: action(() => api('POST', `${path}/hand-down`)) }, 'Eli indir'),
        h('button', {
          className: 'quiet',
          onclick: action(async () => {
            if (window.confirm(`${p.name} dersten çıkarılsın mı? Bu derse geri giremez.`)) await api('POST', `${path}/remove`);
          }),
        }, 'Çıkar'));
    }));
  }
  // At most one redraw per 250 ms, however many students join at once.
  let queued = false;
  const queuePeople = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; renderPeople(); }, 250);
  };

  // --- Side panel ------------------------------------------------------------

  const chatBadge = h('span', { className: 'badge', hidden: true }, 'yeni');
  const chatTab = h('button', { role: 'tab' }, 'Sohbet', chatBadge);
  const filesTab = h('button', { role: 'tab' }, 'Dosyalar');
  let selected;
  const chat = createChat({ api, lessonPath, onMessage: () => { chatBadge.hidden = selected === chatTab; } });
  const tabs = new Map([
    [peopleTab, h('div', { className: 'tab-body' }, copy, noPeople, people)],
    [chatTab, chat.root],
    [filesTab, h('div', { className: 'tab-body' }, upload, picker, h('p', { className: 'hint' }, 'PDF veya resim. Word ve PowerPoint için ekranını paylaş.'), fileList)],
  ]);
  function select(tab) {
    selected = tab;
    if (tab === chatTab) chatBadge.hidden = true;
    for (const [button, body] of tabs) {
      button.setAttribute('aria-selected', String(button === tab));
      body.hidden = button !== tab;
    }
  }
  for (const tab of tabs.keys()) tab.addEventListener('click', () => select(tab));

  // --- Own devices -----------------------------------------------------------

  const toggle = (device, run) => action(async () => {
    try { await run(); } catch (error) { throw new Error(deviceError(device, error)); } finally { devices(); }
  });
  const mic = h('button', { onclick: toggle('Mikrofon', () => me.setMicrophoneEnabled(!me.isMicrophoneEnabled)) });
  const cam = h('button', { onclick: toggle('Kamera', () => me.setCameraEnabled(!me.isCameraEnabled)) });
  const screen = h('button', {
    onclick: action(async () => {
      try {
        await me.setScreenShareEnabled(!me.isScreenShareEnabled, { audio: true, contentHint: 'detail' });
      } catch (error) {
        // Closing the browser's picker is a choice, not a failure.
        if (error?.name !== 'NotAllowedError') throw new Error(deviceError('Ekran paylaşımı', error));
      } finally { devices(); }
    }),
  });
  screen.hidden = !navigator.mediaDevices?.getDisplayMedia;
  function devices() {
    mic.textContent = me.isMicrophoneEnabled ? 'Mikrofonu kapat' : 'Mikrofonu aç';
    cam.textContent = me.isCameraEnabled ? 'Kamerayı kapat' : 'Kamerayı aç';
    screen.textContent = me.isScreenShareEnabled ? 'Ekran paylaşımını durdur' : 'Ekranı paylaş';
    mic.classList.toggle('off', !me.isMicrophoneEnabled);
    cam.classList.toggle('off', !me.isCameraEnabled);
    screen.classList.toggle('active', me.isScreenShareEnabled);
    const track = (source) => {
      const pub = me.getTrackPublication(source);
      return pub && !pub.isMuted ? pub.track ?? null : null;
    };
    stage.setCamera(track(Track.Source.Camera));
    stage.setScreen(track(Track.Source.ScreenShare));
    renderPager();
  }

  // --- Room ------------------------------------------------------------------

  const audio = playRemoteAudio(room);
  const banner = h('p', { className: 'banner', hidden: true }, 'Bağlantı koptu, yeniden bağlanılıyor…');
  const warnBeforeLeaving = (event) => event.preventDefault();
  window.addEventListener('beforeunload', warnBeforeLeaving);
  const end = h('button', {
    className: 'danger',
    onclick: action(async () => {
      if (window.confirm('Ders herkes için bitirilsin mi?')) await api('POST', `${lessonPath}/end`);
    }),
  }, 'Dersi bitir');

  room
    .on(RoomEvent.LocalTrackPublished, devices)
    .on(RoomEvent.LocalTrackUnpublished, devices)
    .on(RoomEvent.TrackMuted, devices)
    .on(RoomEvent.TrackUnmuted, devices)
    .on(RoomEvent.ParticipantConnected, queuePeople)
    .on(RoomEvent.ParticipantDisconnected, queuePeople)
    .on(RoomEvent.ParticipantAttributesChanged, queuePeople)
    .on(RoomEvent.ParticipantPermissionsChanged, queuePeople)
    .on(RoomEvent.ActiveSpeakersChanged, queuePeople)
    .on(RoomEvent.DataReceived, (payload, from, kind, topic) => chat.receive(payload, topic))
    .on(RoomEvent.Reconnecting, () => { banner.hidden = false; })
    .on(RoomEvent.Reconnected, () => { banner.hidden = true; queuePeople(); chat.load().catch(() => {}); })
    .on(RoomEvent.Disconnected, (reason) => {
      window.removeEventListener('beforeunload', warnBeforeLeaving);
      if (reason === DisconnectReason.ROOM_DELETED) show(card(h('h1', {}, 'Ders bitti'), h('p', {}, lesson.title), back()));
      else if (reason === DisconnectReason.DUPLICATE_IDENTITY) show(card(h('h1', {}, 'Ders başka bir sekmede açık'), h('p', {}, 'Bu sekmeyi kapatabilirsin.'), back()));
      else show(card(h('h1', {}, 'Bağlantı koptu'), h('p', {}, 'Ders açık kaldı, öğrencilerin seni bekliyor.'), h('button', { className: 'primary wide', onclick: () => location.reload() }, 'Yeniden bağlan')));
    });

  show(h('div', { className: 'room teacher' },
    h('header', { className: 'topbar' }, h('strong', {}, lesson.title), h('span', { className: 'status live' }, 'Canlı')),
    banner,
    h('div', { className: 'room-body' },
      h('div', { className: 'stage-wrap' }, stage.root, pager),
      h('aside', { className: 'side' }, h('div', { className: 'tabs', role: 'tablist' }, ...tabs.keys()), ...tabs.values())),
    h('footer', { className: 'controls' }, mic, cam, screen, end),
    audio));
  select(peopleTab);
  renderPeople();
  renderFiles();
  stage.setShare(share);
  devices();
  chat.load().catch((error) => toast(error.message));

  const problems = [];
  await me.setCameraEnabled(true).catch((e) => problems.push(deviceError('Kamera', e)));
  await me.setMicrophoneEnabled(true).catch((e) => problems.push(deviceError('Mikrofon', e)));
  devices();
  if (problems.length) toast(problems.join(' '));
}

try {
  if (!(await api('GET', '/me')).teacher) location.replace('/');
  else {
    const lesson = await api('GET', lessonPath);
    document.title = lesson.title;
    lobby(lesson);
  }
} catch (error) {
  show(card(h('h1', {}, 'Açılamadı'), h('p', {}, error.message), back()));
}
