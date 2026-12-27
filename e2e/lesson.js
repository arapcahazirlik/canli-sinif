/**
 * Full lesson in real browsers against a real LiveKit server.
 * Needs `livekit-server` (LIVEKIT_BIN), Playwright and a finished `npm run build`.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const work = mkdtempSync(path.join(tmpdir(), 'canli-sinif-e2e-'));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const PORT = 3100;
const LK = 7980;
const KEY = 'testkey';
const SECRET = 'test-secret-test-secret-test-secret-123';
const base = `http://localhost:${PORT}`;
const children = [];
const run = (cmd, args, env) => {
  const child = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.log = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { child.log += d; });
  children.push(child);
  return child;
};
const ready = async (url) => {
  for (let i = 0; i < 50; i += 1) {
    if (await fetch(url).then(() => true, () => false)) return;
    await new Promise((r) => { setTimeout(r, 200); });
  }
  throw new Error(`Açılmadı: ${url}`);
};
const step = (text) => console.log(`✓ ${text}`);

writeFileSync(path.join(work, 'lk.yaml'), `
port: ${LK}
bind_addresses: [127.0.0.1]
rtc: { tcp_port: 7981, udp_port: 7982, node_ip: 127.0.0.1, enable_loopback_candidate: true, use_external_ip: false }
room: { auto_create: false }
keys: { ${KEY}: ${SECRET} }
webhook: { api_key: ${KEY}, urls: ['${base}/api/webhook'] }
`);
const lk = run(process.env.LIVEKIT_BIN || 'livekit-server', ['--config', path.join(work, 'lk.yaml')]);
const app = run(process.execPath, ['server/index.js'], {
  PORT, PUBLIC_URL: base, DATA_DIR: path.join(work, 'data'), TEACHER_PASSWORD: 'cok-gizli-sifre', SESSION_SECRET: 'x',
  LIVEKIT_API_KEY: KEY, LIVEKIT_API_SECRET: SECRET, LIVEKIT_URL: `http://127.0.0.1:${LK}`, LIVEKIT_PUBLIC_URL: `ws://127.0.0.1:${LK}`,
});
let browser;
const pages = [];
const errors = [];
const failures = [];
try {
  await Promise.all([ready(`${base}/api/me`), ready(`http://127.0.0.1:${LK}`)]);
  browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'],
  });
  const open = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('dialog', (d) => d.accept());
    page.on('response', async (r) => { if (r.status() >= 400) failures.push(`${r.request().method()} ${r.url()} ${r.status()} ${await r.text().catch(() => '')}`); });
    // LiveKit rejects its own pending publish when permission is withdrawn; nothing is broken by it.
    page.on('pageerror', (e) => { if (e.message !== 'Cancelled publication by calling unpublish') errors.push(e.message); });
    page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()); });
    pages.push(page);
    return page;
  };
  const shot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const playing = (page, selector) => page.waitForFunction((s) => {
    const v = document.querySelector(s);
    return v && v.checkVisibility({ visibilityProperty: true }) && v.videoWidth > 0 && v.currentTime > 0.3;
  }, selector, { timeout: 20000 });
  const inked = (page) => page.waitForFunction(() => {
    const c = document.querySelector('.stage canvas');
    return c && !c.hidden && c.width > 400;
  });
  const ink = (page) => page.evaluate(() => document.querySelector('.stage canvas').toDataURL().length);

  const maker = await open();
  await maker.setContent('<h1>Birinci sayfa: ğüşıöç</h1><div style="break-before:page"><h1>İkinci</h1><p>Uzun bir metin, birinci sayfadan farklı.</p></div><div style="break-before:page">Üç</div>');
  // Passed as bytes: Chromium cannot open non-ASCII paths under the POSIX locale.
  const pdf = { name: 'ünite 1.pdf', mimeType: 'application/pdf', buffer: await maker.pdf({ format: 'A4', landscape: true }) };

  const t = await open();
  await t.goto(base);
  await shot(t, '1-giris');
  await t.getByLabel('Öğretmen şifresi').fill('cok-gizli-sifre');
  await t.getByRole('button', { name: 'Giriş yap' }).click();
  await t.getByLabel('Ders adı').fill('9. sınıf fizik: Kuvvet');
  await t.getByLabel('Giriş kodu').fill('elma');
  await t.getByRole('button', { name: 'Dersi oluştur' }).click();
  await t.getByText('Kod: elma').waitFor();
  await shot(t, '2-panel');
  const room = (await t.getByRole('link', { name: 'Sınıfa gir' }).getAttribute('href')).split('/').pop();
  step('öğretmen ders açtı');

  const enter = async (name, options) => {
    const page = await open(options);
    await page.goto(`${base}/ders/${room}`);
    await page.getByLabel('Adın soyadın').fill(name);
    await page.getByLabel('Giriş kodu').fill('elma');
    await page.getByRole('button', { name: 'Derse gir' }).click();
    return page;
  };
  const a = await enter('Ayşe Yılmaz');
  await a.getByText('Ders henüz başlamadı').waitFor();
  await shot(a, '3-bekleme');
  await t.getByRole('link', { name: 'Sınıfa gir' }).click();
  await t.getByRole('button', { name: 'Dersi başlat' }).click();
  await playing(t, '.camera');
  await playing(a, '.camera');
  await a.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.3);
  assert.equal(await a.locator('.camera.corner').count(), 0);
  step('bekleyen öğrenci derse kendiliğinden girdi, görüntü ve ses geliyor');

  await t.getByRole('tab', { name: 'Dosyalar' }).click();
  await t.locator('input[type=file]').setInputFiles(pdf);
  await t.getByRole('button', { name: 'Göster' }).click();
  await inked(a);
  const first = await ink(a);
  await t.getByRole('button', { name: 'Sonraki sayfa' }).click();
  await a.waitForFunction((n) => document.querySelector('.stage canvas').toDataURL().length !== n, first);
  await t.getByText('2 / 3').waitFor();
  assert.equal(await a.locator('.camera.corner').count(), 1);
  step('dosya ve sayfa öğrencide açıldı');

  await a.getByPlaceholder('Mesaj yaz').fill('Merhaba hocam <b>x</b>');
  await a.keyboard.press('Enter');
  await t.getByRole('tab', { name: /Sohbet/ }).click();
  await t.getByText('Merhaba hocam <b>x</b>').waitFor();
  const b = await enter('Mehmet Kaya', devices['iPhone 13'] && { ...devices['Pixel 7'] });
  await inked(b);
  await b.waitForTimeout(500);
  await b.getByRole('button', { name: 'Sohbet' }).click();
  await b.getByText('Merhaba hocam').waitFor();
  await playing(b, '.camera');
  await shot(b, '4-telefon');
  step('geç gelen öğrenci açık sayfayı ve eski sohbeti gördü (telefon boyutu)');

  await a.getByRole('button', { name: 'El kaldır' }).click();
  await a.getByRole('button', { name: 'Elini indir' }).waitFor();
  await t.getByRole('tab', { name: /✋ 1/ }).click();
  const row = t.locator('.people li', { hasText: 'Ayşe' });
  await shot(t, '5-ogretmen');
  await row.getByRole('button', { name: 'Söz ver' }).click();
  await a.getByRole('button', { name: 'Mikrofonu aç' }).click();
  await b.waitForFunction(() => document.querySelectorAll('audio').length === 2);
  await row.getByRole('button', { name: 'Sözü al' }).click();
  await b.waitForFunction(() => document.querySelectorAll('audio').length === 1);
  await a.getByRole('button', { name: 'Mikrofonu' }).waitFor({ state: 'hidden' });
  step('el kaldırma, söz verme ve sözü geri alma çalıştı');

  // A headless browser has no screen to capture, so the picker returns a drawn picture.
  await t.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const c = document.createElement('canvas');
      c.width = 1920; c.height = 1080;
      const x = c.getContext('2d');
      let n = 0;
      setInterval(() => { x.fillStyle = '#fff'; x.fillRect(0, 0, 1920, 1080); x.fillStyle = '#123'; x.font = '90px sans-serif'; x.fillText(`Ekran ${n += 1}`, 200, 300); }, 60);
      return c.captureStream(15);
    };
  });
  await t.getByRole('button', { name: 'Ekranı paylaş' }).click();
  await playing(a, '.screen');
  await playing(a, '.camera.corner');
  await shot(a, '6-ogrenci-ekran');
  await t.getByRole('button', { name: 'Ekran paylaşımını durdur' }).click();
  await a.waitForFunction(() => document.querySelector('.stage').dataset.mode === 'file');
  step('ekran paylaşımı öğrenciye ulaştı, durunca dosya geri geldi');

  await t.getByRole('button', { name: 'Kamerayı kapat' }).click();
  await a.locator('.camera').waitFor({ state: 'hidden' });
  await t.reload();
  await t.getByRole('button', { name: 'Derse dön' }).click();
  await t.getByText('2 / 3').waitFor();
  await playing(a, '.camera');
  step('öğretmen sayfayı yeniledi, ders kaldığı yerden sürdü');

  await t.locator('.people li', { hasText: 'Mehmet' }).getByRole('button', { name: 'Çıkar' }).click();
  await b.getByRole('heading', { name: 'Dersten çıkarıldın' }).waitFor();
  await b.reload();
  await b.getByRole('heading', { name: 'Dersten çıkarıldın' }).waitFor();
  step('çıkarılan öğrenci geri giremedi');

  await a.reload();
  await playing(a, '.camera');
  await t.getByRole('button', { name: 'Dersi bitir' }).click();
  await t.getByRole('heading', { name: 'Ders bitti' }).waitFor();
  await a.getByRole('heading', { name: 'Ders bitti' }).waitFor();
  step('ders herkes için bitti');

  const denied = await open();
  await denied.context().addCookies(await t.context().cookies());
  await denied.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); };
  });
  await denied.goto(`${base}/sinif/${room}`);
  await denied.getByRole('button', { name: 'Dersi başlat' }).click();
  await denied.getByText('Kamera açılamadı.').waitFor();
  await denied.getByRole('button', { name: 'Kamerayı aç' }).waitFor();
  step('kamera izni verilmezse açıklama çıkıyor, ders açık kalıyor');

  assert.deepEqual(errors, []);
  assert.ok(!/Error/.test(app.log), app.log);
  console.log('Hepsi geçti.');
} catch (error) {
  console.error(error, '\nYanıtlar:', failures, '\nSayfa hataları:', errors, '\nSunucu:', app.log.slice(-3000), '\nLiveKit:', lk.log.slice(-1500));
  if (shots) await Promise.all(pages.map((p, i) => p.screenshot({ path: path.join(shots, `hata-${i}.png`) }).catch(() => {})));
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const child of children) child.kill();
  rmSync(work, { recursive: true, force: true });
}
