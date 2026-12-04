// AI chat client for the AI Suggester: Vercel AI Gateway when AI_GATEWAY_API_KEY is set, else OpenRouter.
// Both speak the same OpenAI-compatible /chat/completions, so only the address, key and models differ.
//
// Server-side only — OPENROUTER_API_KEY never reaches the browser. We call the
// plain HTTP /chat/completions endpoint with `fetch` (no SDK dependency).
//
// Model chain: the primary is the PAID meta-llama/llama-3.3-70b-instruct (fast, non-reasoning, good
// at structured JSON; a full trip costs well under a rupee). On a 429 / 402 / timeout / outage we fall
// back through free models on other providers before giving up. OPENROUTER_MODEL, when set, goes first.
// Structured output is prompt-based JSON, parsed defensively by the callers.
// Callers pass a per-model timeoutMs and an overall deadline so the chain never outlives the route.

const GATEWAY = () => !!process.env.AI_GATEWAY_API_KEY;
const base = () => (GATEWAY() ? 'https://ai-gateway.vercel.sh/v1' : process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1');
const apiKey = () => process.env.AI_GATEWAY_API_KEY || process.env.OPENROUTER_API_KEY;
const PROVIDER = () => (GATEWAY() ? 'AI Gateway' : 'OpenRouter');

// AI Gateway (billed to the Vercel team): fast, cheap Claude first, then other providers' models.
const GATEWAY_CHAIN = ['anthropic/claude-haiku-5.5', 'meta/llama-3.3-70b', 'google/gemini-2.5-flash-lite'];

// Paid primary, then free fallbacks (free variants rotate in and out of OpenRouter's catalogue).
const MODEL_CHAIN = [
  'meta-llama/llama-3.3-70b-instruct',
  'qwen/qwen3-next-80b-a3b-instruct:free',
  'nousresearch/hermes-3-llama-3.1-405b:free',
];

function modelChain(): string[] {
  const primary = (GATEWAY() ? process.env.AI_GATEWAY_MODEL : process.env.OPENROUTER_MODEL)?.trim();
  const list = GATEWAY() ? GATEWAY_CHAIN : MODEL_CHAIN;
  const chain = primary ? [primary, ...list] : [...list];
  return Array.from(new Set(chain)); // dedupe, preserve order
}

export function aiModel(): string {
  return modelChain()[0]!;
}

export function aiEnabled(): boolean {
  return !!apiKey();
}

const NO_KEY_MSG =
  'Neither AI_GATEWAY_API_KEY nor OPENROUTER_API_KEY is set. Add it in Vercel (Project → Settings → Environment Variables) and, for local dev, in apps/web/.env.local. Get a key at https://openrouter.ai/keys.';

export function aiKeyError(): string {
  return NO_KEY_MSG;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Errors flagged retryable cause chat() to try the next model in the chain.
class RetryableError extends Error {
  readonly retryable = true;
}

interface ChatOpts {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  /** Per-model request timeout. */
  timeoutMs?: number;
  /** Epoch ms after which no further model is tried and requests are cut short. */
  deadline?: number;
  /** Aborts the request (agent cancelled the build). */
  signal?: AbortSignal;
}

// Alert the platform once per instance per 6 hours when credit runs out (the AI then
// quietly falls back to typed-order trips for everyone).
let lastCreditAlert = 0;
async function alertCreditOut() {
  if (Date.now() - lastCreditAlert < 6 * 3_600_000) return;
  lastCreditAlert = Date.now();
  try {
    const { notifyPlatform } = await import('@/lib/email/notify');
    await notifyPlatform(`AI trip planner: ${PROVIDER()} credit has run out`, `${PROVIDER()} answered 402 (insufficient credit). AI trip builds now fall back to the typed city order without AI choices. Top up the ${PROVIDER()} balance (Vercel > AI Gateway, or openrouter.ai) to restore the AI planner.`);
  } catch { /* never break the build */ }
}

/**
 * One-shot chat completion with automatic model fallback. Returns the
 * assistant's text content. Throws a clean, user-facing Error only after every
 * model in the chain has failed (or on a non-retryable error like a bad key).
 */
export async function chat(opts: ChatOpts): Promise<string> {
  const key = apiKey();
  if (!key) throw new Error(NO_KEY_MSG);

  const models = modelChain();
  let lastErr: Error | null = null;
  for (let i = 0; i < models.length; i++) {
    if (opts.deadline && opts.deadline - Date.now() < 2_000) break;   // no time left for another model
    opts.signal?.throwIfAborted();
    try {
      return await callModel(models[i]!, key, opts);
    } catch (e: any) {
      lastErr = e;
      if (!(e instanceof RetryableError)) throw e; // e.g. bad key — stop immediately
      console.error(`[ai] ${models[i]} failed: ${e.message} — trying next model`);
      if (i < models.length - 1) await sleep(800); // brief gap to dodge the per-minute window
    }
  }

  const m = lastErr?.message ?? '';
  if (/402/.test(m)) { void alertCreditOut(); throw new Error('AI credit has run out.'); }
  if (/429|rate.?limit/i.test(m)) throw new Error('The AI models are busy right now (rate limited). Please wait a minute and try again.');
  throw lastErr ?? new Error('AI request failed. Please try again.');
}

function requestSignal(opts: ChatOpts): AbortSignal {
  const left = opts.deadline ? opts.deadline - Date.now() : Infinity;
  const t = AbortSignal.timeout(Math.max(1_000, Math.min(opts.timeoutMs ?? 45_000, left)));
  return opts.signal ? AbortSignal.any([t, opts.signal]) : t;
}

/** Health check: is the key accepted and how much credit is left. Never returns the key. */
export async function probeOpenRouter(): Promise<{ reachable: boolean; status: number; ms: number; detail: string }> {
  const key = apiKey();
  if (!key) return { reachable: false, status: 0, ms: 0, detail: 'no AI key is set' };
  const t0 = Date.now();
  try {
    if (GATEWAY()) {
      const res = await fetch(`${base()}/credits`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5_000), cache: 'no-store' });
      const j: any = await res.json().catch(() => null);
      const detail = !res.ok ? `AI Gateway HTTP ${res.status}` : j?.balance !== undefined ? `AI Gateway, credit left: $${Number(j.balance).toFixed(2)}` : 'AI Gateway, key accepted';
      return { reachable: res.ok, status: res.status, ms: Date.now() - t0, detail };
    }
    const res = await fetch(`${base()}/key`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5_000), cache: 'no-store' });
    const j: any = await res.json().catch(() => null);
    const left = j?.data?.limit_remaining;
    const detail = !res.ok ? `HTTP ${res.status}` : typeof left === 'number' ? `credit left: ${left.toFixed(2)}` : `usage: ${Number(j?.data?.usage ?? 0).toFixed(2)}`;
    return { reachable: res.ok, status: res.status, ms: Date.now() - t0, detail };
  } catch (e: any) {
    return { reachable: false, status: 0, ms: Date.now() - t0, detail: e?.name === 'TimeoutError' ? 'timed out' : `could not reach ${PROVIDER()}` };
  }
}

async function callModel(model: string, key: string, opts: ChatOpts): Promise<string> {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: opts.system },
      { role: 'user', content: opts.user },
    ],
    max_tokens: opts.maxTokens ?? 8000,
    temperature: opts.temperature ?? 0.3,
  };
  // Only send a reasoning effort if explicitly asked (reasoning-native models only).
  const effort = process.env.OPENROUTER_REASONING_EFFORT;
  if (effort) body.reasoning = { effort };

  let res: Response;
  try {
    res = await fetch(`${base()}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        // Optional attribution headers shown on the OpenRouter dashboard.
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL ?? 'https://globalguidesdmc.com',
        'X-Title': process.env.OPENROUTER_SITE_NAME ?? 'Global Guides DMC',
      },
      body: JSON.stringify(body),
      signal: requestSignal(opts),
      cache: 'no-store',
    });
  } catch (e: any) {
    if (opts.signal?.aborted) throw e;   // cancelled by the agent: stop the chain
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new RetryableError('the model took too long to respond');
    throw new RetryableError(`could not reach ${PROVIDER()}`);
  }

  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    console.error(`[openrouter] ${model} HTTP ${res.status}:`, raw.slice(0, 400));
    if (res.status === 401) throw new Error(`${PROVIDER()} rejected the API key (401). Check ${GATEWAY() ? 'AI_GATEWAY_API_KEY' : 'OPENROUTER_API_KEY'} in Vercel.`);
    if (res.status === 429) throw new RetryableError('rate limit (429)');
    if (res.status === 402) throw new RetryableError('out of credit (402)');   // free fallbacks may still answer
    if (res.status === 404) throw new RetryableError('model unavailable (404)'); // free models rotate — try the next
    if (res.status >= 500) throw new RetryableError(`upstream ${res.status}`);
    let msg = `OpenRouter HTTP ${res.status}`;
    try { const j = JSON.parse(raw); if (j?.error?.message) msg = `OpenRouter: ${j.error.message}`; } catch { /* keep status msg */ }
    throw new Error(msg); // other 4xx — not retryable
  }

  // OpenRouter pads slow/non-streaming bodies with SSE keep-alive comment lines
  // (": OPENROUTER PROCESSING") that break a plain .json(). Read text, try a
  // direct parse, then slice the JSON object out of the padded text.
  const rawText = await res.text().catch(() => '');
  let json: any = null;
  try {
    json = JSON.parse(rawText);
  } catch {
    const s = rawText.indexOf('{');
    const e = rawText.lastIndexOf('}');
    if (s !== -1 && e > s) { try { json = JSON.parse(rawText.slice(s, e + 1)); } catch { /* unparseable */ } }
  }
  if (!json || typeof json !== 'object') {
    console.error('[openrouter] %s unparseable body (len %d): %s', model, rawText.length, rawText.slice(0, 300));
    throw new RetryableError('unreadable response');
  }

  // HTTP 200 with an error in the body (provider outage / unsupported param /
  // free-tier limit). Rate/availability errors are retryable; surface the rest.
  if (json.error) {
    const m = String(json.error?.message ?? JSON.stringify(json.error));
    console.error('[openrouter] %s 200-with-error: %s', model, m.slice(0, 300));
    if (/rate|limit|quota|busy|unavailable|capacity|temporar/i.test(m)) throw new RetryableError(m.slice(0, 120));
    throw new Error(`OpenRouter: ${m.slice(0, 200)}`);
  }

  const choice = json.choices?.[0];
  const message = choice?.message;
  // Pull the answer from wherever the model put it: content first, then a
  // `reasoning` string, then reasoning_details[].text — reasoning models vary.
  let content = typeof message?.content === 'string' ? message.content : '';
  if (!content.trim() && typeof message?.reasoning === 'string') content = message.reasoning;
  if (!content.trim() && Array.isArray(message?.reasoning_details)) {
    content = message.reasoning_details.map((r: any) => (typeof r?.text === 'string' ? r.text : '')).join('\n');
  }
  if (!content.trim()) {
    console.error('[openrouter] %s empty completion. finish_reason=%s', model, choice?.finish_reason);
    throw new RetryableError('empty response');
  }
  return content;
}
