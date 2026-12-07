import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './auth/auth.js';
import { loadUser } from './auth/session.js';
import { errorMiddleware, ah } from './http/errors.js';
import { bomsRouter } from './boms/routes.js';
import { sourcingRouter } from './sourcing/routes.js';
import { reviewsRouter } from './sourcing/review-routes.js';
import { sharingRouter } from './sharing/routes.js';
import { purchasingRouter } from './boms/purchasing-routes.js';
import { importRouter } from './boms/import-routes.js';
import { reviewRouter } from './review/routes.js';
import { aiRouter } from './ai/routes.js';
import { cartRouter } from './cart/routes.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  next();
});

// Better Auth handles its own body parsing, so mount it before express.json().
app.all('/api/auth/{*splat}', toNodeHandler(auth));

app.use('/api', express.json({ limit: '640kb' }));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/me', ah(async (req, res) => {
  const user = await loadUser(req);
  res.json({ user: user && { id: user.id, name: user.name, email: user.email } });
}));

app.use('/api/boms', bomsRouter);
app.use('/api/boms', purchasingRouter);
app.use('/api/boms', importRouter);
app.use('/api/boms', reviewRouter);
app.use('/api/cart', cartRouter);
app.use('/api', aiRouter);
app.use('/api', sourcingRouter);
app.use('/api', reviewsRouter);
app.use('/api', sharingRouter);

app.use('/api', (_req, res) => res.status(404).json({ code: 'not_found', message: 'Unknown API route.' }));

// Clean page routes -> HTML shells. Shells hold no private data.
const page = (file) => (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file));
app.get('/', page('index.html'));
app.get('/sign-in', page('sign-in.html'));
app.get('/marketplace', page('marketplace.html'));
app.get('/p/:token', page('project.html'));
app.get('/app', page('app.html'));
app.get('/app/parts', page('app.html'));
app.get('/app/cart', page('cart.html'));
app.get('/app/boms/:bomId', page('bom.html'));

app.use(express.static(PUBLIC_DIR, { index: false, maxAge: 0 }));
app.use((_req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html')));
app.use(errorMiddleware);

export default app;
