/** Error with an HTTP status and the API error body { code, message, fields? }. */
export class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const unauthorized = (msg = 'Sign in to continue.') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (msg = 'You have view-only access to this BOM.') => new HttpError(403, 'forbidden', msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, 'not_found', msg);
export const conflict = (code, msg, fields) => new HttpError(409, code, msg, fields);
export const invalid = (msg, fields) => new HttpError(422, 'invalid_input', msg, fields);

/** Wrap an async route handler so rejections reach the error middleware. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorMiddleware(err, req, res, _next) {
  if (err instanceof HttpError) {
    const body = { code: err.code, message: err.message };
    if (err.fields) body.fields = err.fields;
    return res.status(err.status).json(body);
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(422).json({ code: 'invalid_json', message: 'Request body is not valid JSON.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ code: 'too_large', message: 'Request body is too large.' });
  }
  // MySQL constraint errors that slipped past app validation
  if (err?.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ code: 'duplicate', message: 'That item already exists.' });
  }
  if (err?.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
    return res.status(422).json({ code: 'invalid_input', message: 'A value is out of the allowed range.' });
  }
  console.error('[error]', req.method, req.originalUrl, err);
  res.status(500).json({ code: 'server_error', message: 'Something went wrong on the server. Try again.' });
}
