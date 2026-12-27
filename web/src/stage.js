import { h } from './ui.js';

let pdfjs;
async function loadPdfjs() {
  if (!pdfjs) {
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.min.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    pdfjs = lib;
  }
  return pdfjs;
}

/** The big picture: screen if shared, else the open file, else the camera. The camera then moves to the corner. */
export function createStage({ fileUrl, emptyText, onDocument = () => {} }) {
  const empty = h('p', { className: 'stage-empty' }, emptyText);
  const video = () => h('video', { autoplay: true, playsInline: true, muted: true });
  const camera = video();
  const screen = video();
  const canvas = h('canvas');
  const image = h('img', { alt: '' });
  const note = h('p', { className: 'stage-note' });
  const main = h('div', { className: 'stage-main' }, canvas, image, note, screen);
  camera.className = 'camera';
  screen.className = 'screen';
  const root = h('div', { className: 'stage' }, main, camera, empty);

  const attached = { camera: null, screen: null };
  let share = null;
  let opened = null; // { id, pdf }
  let task = null;
  let turn = 0;

  function layout() {
    const mode = attached.screen ? 'screen' : (share && 'file') || (attached.camera && 'camera') || 'empty';
    root.dataset.mode = mode;
    camera.hidden = !attached.camera;
    camera.classList.toggle('corner', mode === 'screen' || mode === 'file');
  }

  function setTrack(kind, node, track) {
    if (attached[kind] === track) return;
    attached[kind]?.detach(node);
    attached[kind] = track;
    track?.attach(node);
    layout();
  }

  async function draw() {
    turn += 1;
    const mine = turn;
    const stale = () => mine !== turn;
    task?.cancel();
    const current = share;
    if (!current) return;
    note.textContent = '';
    const isPdf = current.file.type === 'application/pdf';
    canvas.hidden = !isPdf;
    image.hidden = isPdf;
    try {
      if (!isPdf) {
        if (image.dataset.id !== current.file.id) {
          image.dataset.id = current.file.id;
          image.src = fileUrl(current.file.id);
          image.alt = current.file.name;
        }
        onDocument({ pages: 1 });
        return;
      }
      if (opened?.id !== current.file.id) {
        note.textContent = 'Dosya açılıyor…';
        const lib = await loadPdfjs();
        if (stale()) return;
        opened?.pdf.loadingTask.destroy();
        opened = null;
        const pdf = await lib.getDocument({
          url: fileUrl(current.file.id),
          cMapUrl: '/pdfjs/cmaps/',
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          wasmUrl: '/pdfjs/wasm/',
          iccUrl: '/pdfjs/iccs/',
          disableAutoFetch: true,
          disableStream: true,
        }).promise;
        if (stale()) { pdf.loadingTask.destroy(); return; }
        opened = { id: current.file.id, pdf };
      }
      onDocument({ pages: opened.pdf.numPages });
      const page = await opened.pdf.getPage(Math.min(current.page, opened.pdf.numPages));
      if (stale()) return;
      const natural = page.getViewport({ scale: 1 });
      const fit = Math.min(main.clientWidth / natural.width, main.clientHeight / natural.height);
      if (!(fit > 0)) return;
      const viewport = page.getViewport({ scale: fit * Math.min(window.devicePixelRatio || 1, 2) });
      // Drawn off screen, so the page never flashes blank.
      const buffer = h('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
      task = page.render({ canvas: buffer, viewport });
      await task.promise;
      if (stale()) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.style.width = `${natural.width * fit}px`;
      canvas.style.height = `${natural.height * fit}px`;
      canvas.getContext('2d').drawImage(buffer, 0, 0);
      note.textContent = '';
    } catch (error) {
      if (stale() || error?.name === 'RenderingCancelledException') return;
      console.error(error);
      canvas.hidden = true;
      note.textContent = 'Dosya açılamadı.';
    }
  }

  let resizeTimer;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(draw, 150);
  }).observe(main);
  layout();

  return {
    root,
    setCamera: (track) => setTrack('camera', camera, track),
    setScreen: (track) => setTrack('screen', screen, track),
    setShare(next) {
      share = next;
      layout();
      draw();
    },
    setEmptyText(text) { empty.textContent = text; },
  };
}

export function readShare(metadata) {
  try {
    return JSON.parse(metadata || '{}').share ?? null;
  } catch {
    return null;
  }
}
