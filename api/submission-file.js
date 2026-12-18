import { get } from '@vercel/blob';
import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';

function send(res, status, body) {
  return res.status(status).json(body);
}

function authorized(req, role) {
  const expected = role === 'developer'
    ? process.env.GUIDE_DEVELOPER_REVIEW_TOKEN
    : process.env.LIGHTCHAIN_REVIEW_TOKEN;
  if (!expected || expected.length < 32) return false;
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readRecord(id) {
  const result = await get('submissions/' + id + '/record.json', { access: 'private', useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return JSON.parse(await new Response(result.stream).text());
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' });

  const role = String(req.query?.role || '');
  if (!['developer', 'lightchain'].includes(role)) return send(res, 400, { error: 'Reviewer role is required.' });
  const envName = role === 'developer' ? 'GUIDE_DEVELOPER_REVIEW_TOKEN' : 'LIGHTCHAIN_REVIEW_TOKEN';
  if (!process.env[envName] || process.env[envName].length < 32) return send(res, 503, { error: 'This reviewer role is not configured.' });
  if (!authorized(req, role)) return send(res, 401, { error: 'Reviewer access denied.' });

  const pathname = String(req.query?.pathname || '');
  const match = pathname.match(/^submissions\/([0-9a-f-]{36})\/files\/[a-zA-Z0-9._-]{1,160}$/i);
  if (!match) return send(res, 400, { error: 'Invalid private file reference.' });

  try {
    const record = await readRecord(match[1]);
    if (!record || !Array.isArray(record.files) || !record.files.some(file => file.pathname === pathname)) {
      return send(res, 404, { error: 'File not found.' });
    }

    const result = await get(pathname, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return send(res, 404, { error: 'File not found.' });

    const name = String(record.files.find(file => file.pathname === pathname)?.name || 'evidence')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', result.blob.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"');
    res.setHeader('Cache-Control', 'private, no-store');
    return Readable.fromWeb(result.stream).pipe(res);
  } catch (error) {
    console.error('private review file fetch failed', error);
    return send(res, 404, { error: 'File not found.' });
  }
}
