import { handleUpload } from '@vercel/blob/client';
import { head } from '@vercel/blob';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];

function send(res, status, body) {
  return res.status(status).json(body);
}

function validId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (process.env.PROJECT_SUBMISSIONS_ENABLED !== 'true') {
    return send(res, 503, { error: 'Project submission uploads are not open yet.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const result = await handleUpload({
      request: req,
      body,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        let payload;
        try { payload = JSON.parse(clientPayload || '{}'); }
        catch { throw new Error('Invalid upload request.'); }

        const id = String(payload.submissionId || '');
        const contentType = String(payload.contentType || '');
        const size = Number(payload.size);
        const pathPattern = new RegExp('^submissions/' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/files/[a-zA-Z0-9._-]{1,160}$');

        if (!validId(id) || !pathPattern.test(pathname)) throw new Error('Invalid submission upload path.');
        if (!ALLOWED_TYPES.includes(contentType) || !Number.isInteger(size) || size < 1 || size > MAX_FILE_BYTES) {
          throw new Error('File type or size is not allowed.');
        }

        return {
          allowedContentTypes: [contentType],
          maximumSizeInBytes: MAX_FILE_BYTES,
          validUntil: Date.now() + 10 * 60 * 1000,
          addRandomSuffix: true,
          allowOverwrite: false,
          tokenPayload: JSON.stringify({ submissionId: id, contentType, size })
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        let payload;
        try { payload = JSON.parse(tokenPayload || '{}'); }
        catch { throw new Error('Invalid upload token metadata.'); }

        if (!validId(payload.submissionId) ||
            !blob.pathname.startsWith('submissions/' + payload.submissionId + '/files/') ||
            blob.contentType !== payload.contentType) {
          throw new Error('Uploaded file metadata did not match the authorized request.');
        }

        const metadata = await head(blob.pathname);
        if (metadata.contentType !== payload.contentType ||
            metadata.size !== Number(payload.size) ||
            metadata.size < 1 ||
            metadata.size > MAX_FILE_BYTES) {
          throw new Error('Uploaded file size or content type did not match the authorized request.');
        }
      }
    });
    return send(res, 200, result);
  } catch (error) {
    console.error('private Blob upload handler', error);
    return send(res, 400, { error: error?.message || 'Unable to authorize upload.' });
  }
}
