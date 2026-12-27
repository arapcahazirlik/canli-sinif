import { createApi } from './api.js';
import { action, card, formatDate, h, show, toast } from './ui.js';

const api = createApi('teacher');

function login() {
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true, id: 'password' });
  const error = h('p', { className: 'error', role: 'alert' });
  show(card(
    h('h1', {}, 'Canlı Sınıf'),
    h('p', { className: 'muted' }, 'Burası öğretmen girişi. Öğrenciysen öğretmeninin gönderdiği ders bağlantısını aç.'),
    h('form', {
      async onsubmit(event) {
        event.preventDefault();
        try {
          await api('POST', '/login', { password: password.value });
          await lessons();
        } catch (e) { error.textContent = e.message; }
      },
    }, h('label', { htmlFor: 'password' }, 'Öğretmen şifresi'), password, error, h('button', { className: 'primary wide' }, 'Giriş yap')),
  ));
  password.focus();
}

const pad = (n) => String(n).padStart(2, '0');
function nextHour() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

const statusText = { waiting: 'Başlamadı', live: 'Canlı', ended: 'Bitti' };

function row(lesson) {
  const link = `${location.origin}/ders/${lesson.id}`;
  return h('li', { className: 'lesson' },
    h('div', { className: 'lesson-info' },
      h('h3', {}, lesson.title),
      h('p', { className: 'muted' }, formatDate(lesson.startsAt), lesson.code && ` · Kod: ${lesson.code}`),
      h('span', { className: `status ${lesson.status}` }, statusText[lesson.status])),
    h('div', { className: 'lesson-actions' },
      h('a', { className: 'button primary', href: `/sinif/${lesson.id}` }, 'Sınıfa gir'),
      h('button', {
        onclick: action(async () => {
          try {
            await navigator.clipboard.writeText(link);
            toast('Bağlantı kopyalandı. Öğrencilerine gönderebilirsin.');
          } catch { window.prompt('Öğrenci bağlantısı', link); }
        }),
      }, 'Öğrenci bağlantısını kopyala'),
      h('button', {
        className: 'quiet',
        onclick: action(async () => {
          if (!window.confirm(`"${lesson.title}" dersi ve dosyaları kalıcı olarak silinsin mi?`)) return;
          await api('DELETE', `/lessons/${lesson.id}`);
          await lessons();
        }),
      }, 'Sil')));
}

async function lessons() {
  const all = await api('GET', '/lessons');
  const title = h('input', { id: 'title', required: true, maxLength: 120, placeholder: '9. sınıf fizik: Kuvvet' });
  const startsAt = h('input', { id: 'starts', type: 'datetime-local', required: true, value: nextHour() });
  const code = h('input', { id: 'code', maxLength: 40, autocomplete: 'off' });
  const error = h('p', { className: 'error', role: 'alert' });
  show(
    h('header', { className: 'topbar' }, h('strong', {}, 'Canlı Sınıf'),
      h('button', { className: 'quiet', onclick: action(async () => { await api('POST', '/logout'); login(); }) }, 'Çıkış yap')),
    h('main', { className: 'panel' },
      h('section', { className: 'card' }, h('h2', {}, 'Yeni ders'),
        h('form', {
          async onsubmit(event) {
            event.preventDefault();
            try {
              await api('POST', '/lessons', {
                title: title.value, startsAt: new Date(startsAt.value).toISOString(), code: code.value,
              });
              await lessons();
            } catch (e) { error.textContent = e.message; }
          },
        },
        h('label', { htmlFor: 'title' }, 'Ders adı'), title,
        h('label', { htmlFor: 'starts' }, 'Tarih ve saat'), startsAt,
        h('label', { htmlFor: 'code' }, 'Giriş kodu (isteğe bağlı)'), code,
        h('p', { className: 'hint' }, 'Kod koyarsan yalnızca kodu bilenler girebilir.'),
        error, h('button', { className: 'primary wide' }, 'Dersi oluştur'))),
      h('section', {}, h('h2', {}, 'Derslerim'),
        all.length ? h('ul', { className: 'lessons' }, all.map(row))
          : h('p', { className: 'muted' }, 'Henüz ders yok. İlk dersini oluştur, bağlantısını öğrencilerine gönder.'))),
  );
}

try {
  if ((await api('GET', '/me')).teacher) await lessons();
  else login();
} catch (error) {
  show(card(h('h1', {}, 'Açılamadı'), h('p', {}, error.message), h('button', { onclick: () => location.reload() }, 'Yenile')));
}
