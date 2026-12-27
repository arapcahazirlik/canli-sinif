import path from 'node:path';

const required = ['TEACHER_PASSWORD', 'SESSION_SECRET', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'];

export function loadConfig(env = process.env) {
  const missing = required.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Eksik ayar: ${missing.join(', ')}`);
  if (env.TEACHER_PASSWORD.length < 10) throw new Error('TEACHER_PASSWORD en az 10 karakter olmalı');
  const publicUrl = (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return {
    port: Number(env.PORT || 3000),
    host: env.HOST || '127.0.0.1',
    dataDir: path.resolve(env.DATA_DIR || 'data'),
    publicUrl,
    secureCookies: publicUrl.startsWith('https:'),
    teacherPassword: env.TEACHER_PASSWORD,
    sessionSecret: env.SESSION_SECRET,
    // The address browsers use, and the address this server uses.
    livekitPublicUrl: env.LIVEKIT_PUBLIC_URL || publicUrl.replace(/^http/, 'ws'),
    livekitUrl: env.LIVEKIT_URL || 'http://127.0.0.1:7880',
    livekitKey: env.LIVEKIT_API_KEY,
    livekitSecret: env.LIVEKIT_API_SECRET,
    maxStudents: Number(env.MAX_STUDENTS || 100),
    maxFileBytes: 50 * 1024 * 1024,
  };
}
