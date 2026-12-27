import path from 'node:path';
import { mkdir, rm, writeFile } from 'node:fs/promises';

const ascii = (buffer, start, end) => buffer.toString('latin1', start, end);

/** The type comes from the content; the browser's claim is ignored. */
export function detectType(buffer) {
  if (ascii(buffer, 0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(buffer, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(buffer, 0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function createFiles(dataDir) {
  const dir = (lessonId) => path.join(dataDir, 'files', lessonId);
  const at = (lessonId, id) => path.join(dir(lessonId), id);
  return {
    path: at,
    async save(lessonId, id, buffer) {
      await mkdir(dir(lessonId), { recursive: true });
      await writeFile(at(lessonId, id), buffer);
    },
    remove: (lessonId, id) => rm(at(lessonId, id), { force: true }),
    removeAll: (lessonId) => rm(dir(lessonId), { recursive: true, force: true }),
  };
}
