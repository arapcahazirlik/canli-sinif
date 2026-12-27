import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { createLimiter, createSigner, readCookies, safeEqual } from './auth.js';
import { createFiles, detectType } from './files.js';
import { isNotFound, TEACHER, TOKEN_TTL_SECONDS } from './media.js';

const DAY = 24 * 60 * 60 * 1000;
const CHAT_HISTORY = 200;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };

const cleanText = (value, max) => (typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim().slice(0, max)
  : '');

export function createApp({ config, store, media, webDir }) {
  const app = express();
  const signer = createSigner(config);
  const files = createFiles(config.dataDir);
  const loginFailures = createLimiter({ max: 10, windowMs: 5 * 60 * 1000 });
  const codeFailures = createLimiter({ max: 30, windowMs: 60 * 1000 });
  const actions = createLimiter({ max: 10, windowMs: 10 * 1000 });
  const chats = new Map();
  const seats = new Map();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  const mediaOrigins = [config.livekitPublicUrl, config.livekitPublicUrl.replace(/^ws/, 'http')].join(' ');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(self), microphone=(self), display-capture=(self)',
      'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data: blob:",
        "media-src 'self' blob: mediastream:",
        "worker-src 'self' blob:",
        `connect-src 'self' ${mediaOrigins}`,
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'self'",
      ].join('; '),
    });
    next();
  });

  // --- Helpers ---------------------------------------------------------------

  const setCookie = (res, name, payload, maxAge) => res.cookie(name, signer.seal(payload, maxAge), {
    httpOnly: true, sameSite: 'strict', secure: config.secureCookies, maxAge, path: '/', encode: String,
  });
  const isTeacher = (req) => signer.open(readCookies(req).teacher)?.role === TEACHER;
  const studentOf = (req, lessonId) => {
    const session = signer.open(readCookies(req)[`student_${lessonId}`]);
    return session?.lesson === lessonId ? session : null;
  };
  const shareMetadata = (lesson) => {
    const file = lesson.share_file && store.file(lesson.id, lesson.share_file);
    return JSON.stringify({ share: file ? { file, page: lesson.share_page } : null });
  };
  const requireLive = (lesson) => lesson.status === 'live' || fail(409, 'Ders henüz başlamadı.');
  /** LiveKit answers "not found" when the student has just left or the room has closed. */
  const ignoreMissing = async (promise) => {
    try {
      await promise;
      return true;
    } catch (error) {
      if (!isNotFound(error)) throw error;
      return false;
    }
  };

  const teacherOnly = (req, res, next) => next(isTeacher(req) ? undefined : new HttpError(401, 'Önce giriş yap.'));

  /** One browser may hold both cookies, so the teacher's page says which role it acts in. */
  const member = (req, res, next) => {
    if (isTeacher(req) && (req.get('X-Role') === TEACHER || req.query.role === TEACHER)) {
      req.member = { identity: TEACHER, name: 'Öğretmen' };
      return next();
    }
    const student = studentOf(req, req.lesson.id);
    if (!student) return next(new HttpError(401, 'Önce derse giriş yap.'));
    if (store.isRemoved(req.lesson.id, student.identity)) return next(new HttpError(403, 'Bu dersten çıkarıldın.'));
    req.member = student;
    return next();
  };
  const throttled = (req, res, next) => {
    const key = `${req.lesson.id}:${req.member.identity}`;
    if (actions.blocked(key)) return next(new HttpError(429, 'Çok hızlı gidiyorsun, birkaç saniye bekle.'));
    actions.hit(key);
    return next();
  };

  /** Seats are held from the moment a token is issued until that token expires. */
  async function takeSeat(lessonId, identity) {
    const connected = new Set(await media.participants(lessonId));
    const held = seats.get(lessonId) ?? new Map();
    seats.set(lessonId, held);
    const now = Date.now();
    for (const [id, until] of held) if (until <= now) held.delete(id);
    const taken = new Set([...connected, ...held.keys()]);
    taken.delete(TEACHER);
    if (!taken.has(identity) && taken.size >= config.maxStudents) fail(409, 'Ders dolu. Biri çıkınca tekrar dene.');
    held.set(identity, now + TOKEN_TTL_SECONDS * 1000);
  }

  async function closeLesson(lesson) {
    store.setStatus(lesson.id, 'ended');
    seats.delete(lesson.id);
    chats.delete(lesson.id);
    await ignoreMissing(media.closeRoom(lesson.id));
  }

  // --- LiveKit webhook -------------------------------------------------------

  app.post('/api/webhook', express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
    let event;
    try {
      event = await media.readWebhook(req.body.toString('utf8'), req.get('Authorization'));
    } catch {
      return res.sendStatus(401);
    }
    const lesson = store.lesson(event.room?.name ?? '');
    if (lesson && event.event === 'participant_joined' && store.isRemoved(lesson.id, event.participant.identity)) {
      await ignoreMissing(media.remove(lesson.id, event.participant.identity));
    }
    if (lesson?.status === 'live' && event.event === 'room_finished' && !(await media.roomExists(lesson.id))) {
      await closeLesson(lesson);
    }
    return res.sendStatus(200);
  });

  app.use(express.json({ limit: '20kb' }));

  // --- Teacher's session -----------------------------------------------------

  app.get('/api/me', (req, res) => res.json({ teacher: isTeacher(req) }));
  app.post('/api/login', (req, res) => {
    if (loginFailures.blocked(req.ip)) fail(429, 'Çok fazla hatalı deneme. 5 dakika sonra tekrar dene.');
    if (!safeEqual(req.body?.password ?? '', config.teacherPassword)) {
      loginFailures.hit(req.ip);
      fail(401, 'Şifre yanlış.');
    }
    setCookie(res, 'teacher', { role: TEACHER }, 30 * DAY);
    res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => res.clearCookie('teacher', { path: '/' }).json({ ok: true }));

  // --- Lessons ---------------------------------------------------------------

  app.param('id', (req, res, next, id) => {
    req.lesson = store.lesson(id);
    next(req.lesson ? undefined : new HttpError(404, 'Ders bulunamadı.'));
  });

  app.get('/api/lessons', teacherOnly, (req, res) => res.json(store.lessons().map((l) => ({
    id: l.id, title: l.title, startsAt: l.starts_at, code: l.code, status: l.status,
  }))));
  app.post('/api/lessons', teacherOnly, (req, res) => {
    const title = cleanText(req.body?.title, 120) || fail(400, 'Ders adını yaz.');
    const starts = new Date(req.body?.startsAt || NaN);
    if (Number.isNaN(starts.getTime())) fail(400, 'Ders saatini seç.');
    const id = randomBytes(8).toString('hex');
    store.addLesson({ id, title, startsAt: starts.toISOString(), code: cleanText(req.body?.code, 40) });
    res.status(201).json({ id });
  });
  app.delete('/api/lessons/:id', teacherOnly, async (req, res) => {
    await closeLesson(req.lesson);
    store.deleteLesson(req.lesson.id);
    await files.removeAll(req.lesson.id);
    res.json({ ok: true });
  });

  app.get('/api/lessons/:id', (req, res) => {
    const student = studentOf(req, req.lesson.id);
    res.json({
      title: req.lesson.title,
      startsAt: req.lesson.starts_at,
      status: req.lesson.status,
      needsCode: Boolean(req.lesson.code),
      name: student?.name ?? null,
      removed: Boolean(student && store.isRemoved(req.lesson.id, student.identity)),
    });
  });

  app.post('/api/lessons/:id/start', teacherOnly, async (req, res) => {
    await media.ensureRoom(req.lesson.id, shareMetadata(req.lesson));
    store.setStatus(req.lesson.id, 'live');
    res.json({ ok: true });
  });
  app.post('/api/lessons/:id/end', teacherOnly, async (req, res) => {
    await closeLesson(req.lesson);
    res.json({ ok: true });
  });

  // --- Entering --------------------------------------------------------------

  app.post('/api/lessons/:id/enter', (req, res) => {
    const { lesson } = req;
    const existing = studentOf(req, lesson.id);
    if (existing && store.isRemoved(lesson.id, existing.identity)) fail(403, 'Bu dersten çıkarıldın.');
    const name = cleanText(req.body?.name, 40);
    if (name.length < 2) fail(400, 'Adını yaz.');
    if (lesson.code) {
      const key = `${lesson.id}:${req.ip}`;
      if (codeFailures.blocked(key)) fail(429, 'Çok fazla hatalı deneme. Bir dakika sonra tekrar dene.');
      if (!safeEqual(cleanText(req.body?.code, 40), lesson.code)) {
        codeFailures.hit(key);
        fail(403, 'Giriş kodu yanlış.');
      }
    }
    const identity = existing?.identity ?? `s-${randomUUID()}`;
    setCookie(res, `student_${lesson.id}`, { lesson: lesson.id, identity, name }, 30 * DAY);
    res.json({ name });
  });

  app.post('/api/lessons/:id/token', member, async (req, res) => {
    requireLive(req.lesson);
    const { identity, name } = req.member;
    if (identity === TEACHER) await media.ensureRoom(req.lesson.id, shareMetadata(req.lesson));
    else await takeSeat(req.lesson.id, identity);
    res.json({ url: config.livekitPublicUrl, token: await media.token({ room: req.lesson.id, identity, name }) });
  });

  // --- Inside the lesson -----------------------------------------------------

  app.get('/api/lessons/:id/chat', member, (req, res) => res.json(chats.get(req.lesson.id) ?? []));
  app.post('/api/lessons/:id/chat', member, throttled, async (req, res) => {
    requireLive(req.lesson);
    const text = cleanText(req.body?.text, 500) || fail(400, 'Mesaj boş.');
    const message = { id: randomUUID(), from: req.member.identity, name: req.member.name, text };
    const history = chats.get(req.lesson.id) ?? [];
    chats.set(req.lesson.id, [...history, message].slice(-CHAT_HISTORY));
    await media.send(req.lesson.id, message);
    res.status(201).json(message);
  });
  app.post('/api/lessons/:id/hand', member, throttled, async (req, res) => {
    requireLive(req.lesson);
    await media.setHand(req.lesson.id, req.member.identity, req.body?.up === true);
    res.json({ ok: true });
  });

  const student = '/api/lessons/:id/students/:identity';
  const gone = (found) => found || fail(404, 'Öğrenci dersten ayrılmış.');
  const notTeacher = (req, res, next) => next(req.params.identity === TEACHER ? new HttpError(400, 'Geçersiz öğrenci.') : undefined);
  app.post(`${student}/mic`, teacherOnly, notTeacher, async (req, res) => {
    gone(await ignoreMissing(media.setMic(req.lesson.id, req.params.identity, req.body?.on === true)));
    res.json({ ok: true });
  });
  app.post(`${student}/hand-down`, teacherOnly, notTeacher, async (req, res) => {
    gone(await ignoreMissing(media.setHand(req.lesson.id, req.params.identity, false)));
    res.json({ ok: true });
  });
  app.post(`${student}/remove`, teacherOnly, notTeacher, async (req, res) => {
    store.removeStudent(req.lesson.id, req.params.identity);
    seats.get(req.lesson.id)?.delete(req.params.identity);
    await ignoreMissing(media.remove(req.lesson.id, req.params.identity));
    res.json({ ok: true });
  });

  // --- Files -----------------------------------------------------------------

  app.get('/api/lessons/:id/files', teacherOnly, (req, res) => res.json(store.files(req.lesson.id)));
  app.post(
    '/api/lessons/:id/files',
    teacherOnly,
    express.raw({ type: () => true, limit: config.maxFileBytes }),
    async (req, res) => {
      const type = (Buffer.isBuffer(req.body) && detectType(req.body))
        || fail(415, 'Yalnızca PDF, PNG, JPEG veya WebP yüklenebilir.');
      const file = { id: randomUUID(), name: cleanText(req.query.name, 120) || 'Dosya', type };
      await files.save(req.lesson.id, file.id, req.body);
      store.addFile(req.lesson.id, file);
      res.status(201).json(file);
    },
  );
  async function share(lesson, fileId, page) {
    store.setShare(lesson.id, fileId, page);
    if (lesson.status === 'live') await ignoreMissing(media.setMetadata(lesson.id, shareMetadata(store.lesson(lesson.id))));
  }
  app.delete('/api/lessons/:id/files/:file', teacherOnly, async (req, res) => {
    if (req.lesson.share_file === req.params.file) await share(req.lesson, null, 1);
    // Only a known id reaches the file system.
    if (store.file(req.lesson.id, req.params.file)) {
      store.deleteFile(req.lesson.id, req.params.file);
      await files.remove(req.lesson.id, req.params.file);
    }
    res.json({ ok: true });
  });
  app.get('/api/lessons/:id/files/:file', member, (req, res) => {
    const file = store.file(req.lesson.id, req.params.file) || fail(404, 'Dosya bulunamadı.');
    res.set({ 'Cache-Control': 'private, max-age=86400', 'Content-Type': file.type });
    res.sendFile(files.path(req.lesson.id, file.id), { cacheControl: false, dotfiles: 'allow' });
  });
  app.put('/api/lessons/:id/share', teacherOnly, async (req, res) => {
    const { file = null, page = 1 } = req.body ?? {};
    if (file !== null && !(typeof file === 'string' && store.file(req.lesson.id, file))) fail(404, 'Dosya bulunamadı.');
    if (!Number.isInteger(page) || page < 1 || page > 10000) fail(400, 'Geçersiz sayfa.');
    await share(req.lesson, file, page);
    res.json({ ok: true });
  });

  app.use('/api', (req, res, next) => next(new HttpError(404, 'Bulunamadı.')));

  // --- Pages -----------------------------------------------------------------

  if (webDir) {
    const page = (name) => (req, res) => res.sendFile(path.join(webDir, name), { headers: { 'Cache-Control': 'no-cache' } });
    app.get('/ders/:lesson', page('ders.html'));
    app.get('/sinif/:lesson', page('sinif.html'));
    app.use('/assets', express.static(path.join(webDir, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(webDir));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (res.headersSent) return res.destroy();
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Dosya 50 MB sınırını aşıyor.' });
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (!(error instanceof HttpError)) console.error(error);
    return res.status(status).json({
      error: error instanceof HttpError ? error.message : 'Bir sorun oldu, tekrar dene.',
    });
  });

  return app;
}
