// Cloudflare Pages Function: forwards an AI request to the CALLER'S OWN Cloudflare account.
// POST /api/ai?model=<model>  headers: X-CF-Account: <account id>, Authorization: Bearer <their API token>
// Cloudflare's API doesn't allow calls straight from web pages (no CORS), so this relays them.
// It stores nothing and uses no AI on this site's account. Only the models ListSmith needs are allowed,
// so it can't be used as a general proxy.
const MODELS = new Set(['@cf/microsoft/resnet-50', '@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-3.2-3b-instruct']);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const onRequestPost = async ({ request }: { request: Request }) => {
  const origin = request.headers.get('Origin');
  const self = new URL(request.url).origin;
  if (origin && origin !== self && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return json({ error: 'Not allowed' }, 403);
  const model = new URL(request.url).searchParams.get('model') ?? '';
  if (!MODELS.has(model)) return json({ error: 'Model not allowed' }, 400);
  const account = request.headers.get('X-CF-Account') ?? '';
  const auth = request.headers.get('Authorization') ?? '';
  if (!/^[0-9a-f]{32}$/i.test(account) || !/^Bearer \S{20,}$/.test(auth)) return json({ error: 'Missing or malformed Cloudflare Account ID or API token' }, 401);
  const body = await request.text();
  if (body.length > 400_000) return json({ error: 'Request too large' }, 413);
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body,
  });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};
