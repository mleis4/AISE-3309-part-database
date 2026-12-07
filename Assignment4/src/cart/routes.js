import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah } from '../http/errors.js';
import { str, int } from '../http/validate.js';
import * as svc from './service.js';

// The cart owner is always the signed-in user's A3 customer email (req.user),
// never a value from the request.
export const cartRouter = Router();
cartRouter.use(requireUser);

const qty = (body) => int(body, 'quantity', { min: 1, max: svc.MAX_QTY, label: 'Quantity' });
const key = (params) => ({
  distributor: str(params, 'distributor', { max: 60, label: 'Distributor' }),
  sku: str(params, 'sku', { max: 60, label: 'Distributor part number' }),
});

cartRouter.get('/', ah(async (req, res) => {
  res.json(await svc.getCart(req.user.customerEmail));
}));

cartRouter.get('/count', ah(async (req, res) => {
  res.json({ lineCount: await svc.countLines(req.user.customerEmail) });
}));

cartRouter.delete('/', ah(async (req, res) => {
  res.json(await svc.emptyCart(req.user.customerEmail));
}));

cartRouter.post('/lines', ah(async (req, res) => {
  const { distributor, sku } = key(req.body);
  const quantity = qty(req.body);
  res.status(201).json(await svc.addLine(req.user.customerEmail, distributor, sku, quantity));
}));

cartRouter.patch('/lines/:distributor/:sku', ah(async (req, res) => {
  const { distributor, sku } = key(req.params);
  res.json(await svc.setQuantity(req.user.customerEmail, distributor, sku, qty(req.body)));
}));

cartRouter.delete('/lines/:distributor/:sku', ah(async (req, res) => {
  const { distributor, sku } = key(req.params);
  res.json(await svc.removeLine(req.user.customerEmail, distributor, sku));
}));
