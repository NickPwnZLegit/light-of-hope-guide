import { get, head, list, put } from '@vercel/blob';
import { timingSafeEqual } from 'node:crypto';

const PREFIX = 'submissions/';
const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain']);

function send(res, status, body) {
  return res.status(status).json(body);
}

function parseBody(req) {
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return req.body || {};
}

function validId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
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

function validHttpsUrl(value, max = 500) {
  if (typeof value !== 'string' || value.length > max) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

async function readJson(pathname) {
  try {
    const result = await get(pathname, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return JSON.parse(await new Response(result.stream).text());
  } catch {
    return null;
  }
}

async function allSubmissionRecords() {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: PREFIX, limit: 1000, cursor });
    blobs.push(...(page.blobs || []));
    cursor = page.cursor;
  } while (cursor);
  return blobs.filter(blob => blob.pathname.endsWith('/record.json'));
}

async function verifyUploadedFiles(id, files) {
  if (!Array.isArray(files) || files.length > MAX_FILES) return false;
  for (const file of files) {
    const pathname = String(file?.pathname || '');
    if (!pathname.startsWith(PREFIX + id + '/files/')) return false;
    if (!/^submissions\/[0-9a-f-]{36}\/files\/[a-zA-Z0-9._-]{1,160}$/i.test(pathname)) return false;
    const metadata = await head(pathname);
    if (!metadata || metadata.size < 1 || metadata.size > MAX_FILE_BYTES) return false;
    if (!ALLOWED_TYPES.has(metadata.contentType)) return false;
    if (Number(file.size) !== metadata.size || String(file.contentType) !== metadata.contentType) return false;
    file.pathname = pathname;
    file.size = metadata.size;
    file.contentType = metadata.contentType;
    file.name = String(file.name || 'supporting-file').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 100);
  }
  return true;
}

function deriveReviewStatus(developer, lightchain) {
  if (developer?.decision === 'reject' || lightchain?.decision === 'reject') return 'rejected';
  if (developer?.decision === 'approve' && lightchain?.decision === 'approve') return 'approved';
  return 'pending';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  try {
    if (req.method === 'POST') {
      if (process.env.PROJECT_SUBMISSIONS_ENABLED !== 'true') {
        return send(res, 503, { error: 'Public project submissions are not open yet.' });
      }
      const body = parseBody(req);
      const {
        id, name, url, description, contact, status, categories,
        network, chainId, contract, transaction, docs, repository, files,
        website // compatibility with any older form payload
      } = body;

      if (!validId(id)) return send(res, 400, { error: 'Invalid submission reference.' });
      if (!String(name || '').trim() || !validHttpsUrl(url || website) || !String(description || '').trim()) {
        return send(res, 400, { error: 'Project name, HTTPS website, and description are required.' });
      }
      if (!Array.isArray(categories) || !categories.length || categories.length > 8) {
        return send(res, 400, { error: 'Select at least one project category.' });
      }
      const expectedChain = network === 'mainnet' ? '9200' : network === 'testnet' ? '8200' : '';
      if (!expectedChain || String(chainId) !== expectedChain) {
        return send(res, 400, { error: 'Only Lightchain Mainnet (9200) or Testnet (8200) submissions are eligible.' });
      }
      if (!/^0x[a-fA-F0-9]{40}$/.test(String(contract || '')) ||
          !/^0x[a-fA-F0-9]{64}$/.test(String(transaction || ''))) {
        return send(res, 400, { error: 'A valid Lightchain contract address and transaction hash are required.' });
      }
      if (!await verifyUploadedFiles(id, files || [])) {
        return send(res, 400, { error: 'One or more supporting files could not be verified in private storage.' });
      }

      const record = {
        id,
        name: String(name).trim().slice(0, 100),
        url: url || website,
        description: String(description).trim().slice(0, 1500),
        contact: String(contact || '').trim().slice(0, 200),
        status: String(status || 'Not specified').slice(0, 40),
        categories: categories.map(value => String(value).trim().slice(0, 50)),
        network,
        chainId: String(chainId),
        contract: String(contract),
        transaction: String(transaction),
        docs: validHttpsUrl(docs) ? docs : '',
        repository: validHttpsUrl(repository) ? repository : '',
        files: (files || []).map(file => ({
          pathname: file.pathname,
          name: file.name,
          contentType: file.contentType,
          size: file.size
        })),
        submittedAt: new Date().toISOString(),
        reviewStatus: 'pending'
      };

      // Blob's default no-overwrite behavior prevents a reused UUID from replacing a record.
      await put(PREFIX + id + '/record.json', JSON.stringify(record), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'application/json'
      });

      return send(res, 201, {
        id,
        status: 'pending',
        message: 'Your project has been securely submitted for review. It is not approved or published.'
      });
    }

    if (req.method === 'GET') {
      const role = String(req.query?.role || '');
      if (!['developer', 'lightchain'].includes(role)) return send(res, 400, { error: 'Reviewer role is required.' });
      const envName = role === 'developer' ? 'GUIDE_DEVELOPER_REVIEW_TOKEN' : 'LIGHTCHAIN_REVIEW_TOKEN';
      if (!process.env[envName] || process.env[envName].length < 32) {
        return send(res, 503, { error: role === 'lightchain'
          ? 'The Lightchain reviewer role is not configured yet. It will be enabled after Lightchain appoints an authorized reviewer.'
          : 'The Guide developer reviewer is not configured.' });
      }
      if (!authorized(req, role)) return send(res, 401, { error: 'Reviewer access token is invalid.' });

      const blobs = await allSubmissionRecords();
      const records = [];
      for (const blob of blobs) {
        const record = await readJson(blob.pathname);
        if (!record || !validId(record.id)) continue;
        const [developer, lightchain] = await Promise.all([
          readJson(PREFIX + record.id + '/reviews/developer.json'),
          readJson(PREFIX + record.id + '/reviews/lightchain.json')
        ]);
        const approvals = { developer, lightchain };
        records.push({
          ...record,
          approvals,
          reviewStatus: deriveReviewStatus(developer, lightchain)
        });
      }
      records.sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
      return send(res, 200, { submissions: records });
    }

    if (req.method === 'PATCH') {
      const body = parseBody(req);
      const { id, role, decision, note } = body;
      if (!['developer', 'lightchain'].includes(role)) return send(res, 400, { error: 'Reviewer role is required.' });
      const envName = role === 'developer' ? 'GUIDE_DEVELOPER_REVIEW_TOKEN' : 'LIGHTCHAIN_REVIEW_TOKEN';
      if (!process.env[envName] || process.env[envName].length < 32) {
        return send(res, 503, { error: role === 'lightchain'
          ? 'The Lightchain reviewer role is not configured yet.'
          : 'The Guide developer reviewer is not configured.' });
      }
      if (!authorized(req, role)) return send(res, 401, { error: 'Reviewer access token is invalid.' });
      if (!validId(id) || !['approve', 'reject'].includes(decision)) {
        return send(res, 400, { error: 'Invalid review decision.' });
      }

      const record = await readJson(PREFIX + id + '/record.json');
      if (!record) return send(res, 404, { error: 'Submission not found.' });

      const pathname = PREFIX + id + '/reviews/' + role + '.json';
      const review = {
        role,
        decision,
        note: String(note || '').trim().slice(0, 1000),
        reviewedAt: new Date().toISOString()
      };

      // Immutable review path: a second decision for the same role cannot overwrite the first.
      await put(pathname, JSON.stringify(review), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'application/json'
      });

      return send(res, 201, { review, message: 'Review decision recorded.' });
    }

    return send(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    const message = String(error?.message || '');
    if (/already exists|precondition|conflict/i.test(message)) {
      return send(res, 409, { error: 'This record already exists or a reviewer decision has already been recorded.' });
    }
    console.error('submission API error', error);
    return send(res, 500, { error: 'Unable to process the submission request.' });
  }
}
