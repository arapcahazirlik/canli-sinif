import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const digest = (value) => createHash('sha256').update(String(value)).digest();
export const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

/** Signed, expiring cookie values. Changing the password or the secret invalidates all of them. */
export function createSigner({ sessionSecret, teacherPassword }) {
  const key = createHmac('sha256', sessionSecret).update(teacherPassword).digest();
  const sign = (body) => createHmac('sha256', key).update(body).digest('base64url');
  return {
    seal(payload, maxAgeMs) {
      const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + maxAgeMs })).toString('base64url');
      return `${body}.${sign(body)}`;
    },
    open(value) {
      const [body, mac] = String(value || '').split('.');
      if (!body || !mac || !safeEqual(mac, sign(body))) return null;
      try {
        const payload = JSON.parse(Buffer.from(body, 'base64url'));
        return payload.exp > Date.now() ? payload : null;
      } catch {
        return null;
      }
    },
  };
}

export function readCookies(req) {
  const cookies = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) cookies[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return cookies;
}

/** Counts hits per key in a fixed window. */
export function createLimiter({ max, windowMs }) {
  const hits = new Map();
  const current = (key) => {
    const entry = hits.get(key);
    if (entry && entry.until > Date.now()) return entry;
    hits.delete(key);
    return null;
  };
  setInterval(() => {
    for (const key of hits.keys()) current(key);
  }, windowMs).unref();
  return {
    blocked: (key) => (current(key)?.count ?? 0) >= max,
    hit(key) {
      const entry = current(key) ?? { count: 0, until: Date.now() + windowMs };
      entry.count += 1;
      hits.set(key, entry);
    },
  };
}
