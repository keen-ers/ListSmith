// Cloudflare Workers AI, on each person's OWN Cloudflare account. Nothing AI runs on the site
// owner's account: you paste your Cloudflare Account ID and an API token in Settings, and the AI
// features (photo scene recognition, the AI vibe box) switch on. Cloudflare's free plan gives every
// account 10,000 Neurons a day; past that, requests fail until 00:00 UTC (no charge on the free plan).
//
// Cloudflare's API doesn't accept requests straight from web pages, so calls pass through
// functions/api/ai.ts, which forwards them with your token and keeps nothing.
import { load, store } from './persist';

const ACCOUNT = 'listsmith.cf.account';
const TOKEN = 'listsmith.cf.token';
export const AI_VIBEBOX = 'listsmith.ai.vibebox'; // true = the vibe box uses AI; false = word matching

export const cfAccount = () => load<string>(ACCOUNT, '');
export const cfToken = () => load<string>(TOKEN, '');
export const hasAI = () => !!(cfAccount() && cfToken());
export function setCloudflare(account: string, token: string) {
  store(ACCOUNT, account.trim() || undefined); store(TOKEN, token.trim() || undefined);
  window.dispatchEvent(new Event('listsmith-ai'));
}

export class AIError extends Error {}

/** Runs one Workers AI model on your account and returns its `result`. */
export async function aiRun<T = any>(model: string, input: unknown, timeoutMs = 20000): Promise<T> {
  if (!hasAI()) throw new AIError('Add your Cloudflare account in Settings to use AI features.');
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`/api/ai?model=${encodeURIComponent(model)}`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'X-CF-Account': cfAccount(), Authorization: `Bearer ${cfToken()}` },
      body: JSON.stringify(input),
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d?.success) {
      const msg = d?.errors?.[0]?.message ?? d?.error ?? `HTTP ${r.status}`;
      if (r.status === 404 && !d) throw new AIError('The AI relay isn’t on this server (it only runs on the deployed site).');
      if (/daily free allocation|neurons|limit/i.test(msg)) throw new AIError('Your Cloudflare AI free allowance for today is used up. It resets at 00:00 UTC.');
      if (r.status === 401 || r.status === 403 || /auth/i.test(msg)) throw new AIError('Cloudflare didn’t accept the Account ID or API token. Check them in Settings.');
      throw new AIError(`Cloudflare AI: ${msg}`);
    }
    return d.result as T;
  } catch (e: any) {
    if (e instanceof AIError) throw e;
    throw new AIError(e?.name === 'AbortError' ? 'Cloudflare AI took too long to answer.' : `Couldn't reach Cloudflare AI: ${e?.message ?? e}`);
  } finally { clearTimeout(t); }
}

/** A tiny test call for the Settings "Test" button. */
export const testAI = () => aiRun(TEXT_MODELS[1], { messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 5 });

// Gemma 4 26B (a small mixture-of-experts model, cheap per call) first; Llama 3.2 3B if it isn't available.
export const TEXT_MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-3.2-3b-instruct'];
export const IMAGE_MODEL = '@cf/microsoft/resnet-50';
