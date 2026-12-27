import { DatabaseSync } from 'node:sqlite';

export function createStore(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS lessons (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'live', 'ended')),
      share_file TEXT,
      share_page INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS removed (
      lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      identity TEXT NOT NULL,
      PRIMARY KEY (lesson_id, identity)
    );
  `);
  const q = (sql) => db.prepare(sql);
  const s = {
    list: q('SELECT * FROM lessons ORDER BY starts_at DESC'),
    get: q('SELECT * FROM lessons WHERE id = ?'),
    add: q('INSERT INTO lessons (id, title, starts_at, code) VALUES (?, ?, ?, ?)'),
    del: q('DELETE FROM lessons WHERE id = ?'),
    status: q('UPDATE lessons SET status = ? WHERE id = ?'),
    share: q('UPDATE lessons SET share_file = ?, share_page = ? WHERE id = ?'),
    files: q('SELECT id, name, type FROM files WHERE lesson_id = ? ORDER BY created_at'),
    file: q('SELECT id, name, type FROM files WHERE lesson_id = ? AND id = ?'),
    addFile: q('INSERT INTO files (id, lesson_id, name, type, created_at) VALUES (?, ?, ?, ?, ?)'),
    delFile: q('DELETE FROM files WHERE lesson_id = ? AND id = ?'),
    remove: q('INSERT OR IGNORE INTO removed (lesson_id, identity) VALUES (?, ?)'),
    removed: q('SELECT 1 FROM removed WHERE lesson_id = ? AND identity = ?'),
  };
  return {
    lessons: () => s.list.all(),
    lesson: (id) => s.get.get(id),
    addLesson: ({ id, title, startsAt, code }) => s.add.run(id, title, startsAt, code),
    deleteLesson: (id) => s.del.run(id),
    setStatus: (id, status) => s.status.run(status, id),
    setShare: (id, fileId, page) => s.share.run(fileId, page, id),
    files: (lessonId) => s.files.all(lessonId),
    file: (lessonId, id) => s.file.get(lessonId, id),
    addFile: (lessonId, { id, name, type }) => s.addFile.run(id, lessonId, name, type, Date.now()),
    deleteFile: (lessonId, id) => s.delFile.run(lessonId, id),
    removeStudent: (lessonId, identity) => s.remove.run(lessonId, identity),
    isRemoved: (lessonId, identity) => Boolean(s.removed.get(lessonId, identity)),
    close: () => db.close(),
  };
}
