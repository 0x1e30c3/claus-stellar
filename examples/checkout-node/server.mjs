import http from 'node:http';
import { Claus, constructEvent } from '../../packages/js/dist/index.js';

const claus = new Claus({
  apiKey: process.env.CLAUS_API_KEY,
  baseUrl: process.env.CLAUS_BASE_URL,
});
const webhookSecret = process.env.CLAUS_WEBHOOK_SECRET;

function readRaw(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { data += c; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/create-checkout') {
      const body = JSON.parse(await readRaw(req) || '{}');
      const checkout = await claus.createCheckout(
        { amount: body.amount ?? '25.00', reference: body.reference ?? 'order_demo' },
        { idempotencyKey: body.idempotencyKey ?? `demo-${body.reference ?? 'order_demo'}` },
      );
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(checkout));
      return;
    }

    if (req.method === 'POST' && req.url === '/webhook') {
      const raw = await readRaw(req);
      const event = await constructEvent(webhookSecret, raw, req.headers['claus-signature']);
      if (event.type === 'checkout.paid') {
        const checkout = await claus.getCheckout(event.data.id); // source of truth
        console.log('paid', checkout.id, checkout.amount);
      }
      res.writeHead(200).end('ok');
      return;
    }

    res.writeHead(404).end('not found');
  } catch (e) {
    console.error(e);
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(3001, () => console.log('listening on http://localhost:3001'));
