import { setTimeout } from 'node:timers/promises';
import { cleanText, gatewayFailure } from '../ask/service.ts';
import { replyObject } from '../run-health/judge.ts';
import type { AppConfig } from '../types.ts';

/** What one model call is given to read: text, a picture or a PDF. */
export type ModelPart = { text: string } | { picture: { mediaType: string; content: Buffer } } | { pdf: { name: string; content: Buffer } };
/** One question to the model that has to come back as JSON of `schema`. */
export type StructuredQuestion = { name: string; system: string; parts: ModelPart[]; schema: Record<string, unknown>; signal?: AbortSignal; onText?: (soFar: string) => void };
/** What a call used, as the gateway counted it. */
export type ModelUse = { inputTokens: number; outputTokens: number };
/** The JSON the model answered with, unchecked beyond being one object, and what it used. */
export type StructuredAnswer = { value: Record<string, unknown>; use: ModelUse };

/** A model call that gave nothing Unfold may use. `code` is short and safe to log; the message is for the person who asked. */
export class ModelError extends Error {
  readonly code: string;
  readonly use: ModelUse;
  constructor(code: string, message: string, use: ModelUse = { inputTokens: 0, outputTokens: 0 }) { super(message); this.name = 'ModelError'; this.code = code; this.use = use; }
}

const reasons: Record<string, string> = {
  no_key: 'The key of the model is not set on the server. An administrator must set it.',
  key_rejected: 'The model gateway refused Unfold’s key. An administrator must check it.',
  budget_exceeded: 'The budget of Unfold’s key at the model gateway is used up. An administrator can raise it; what is already written stays.',
  spend_limit_reached: 'The spending limit at the model gateway is used up. An administrator can raise it; what is already written stays.',
  model_unavailable: 'The model gateway does not offer the model that is set for this. An administrator must check the setting.',
  too_long: 'This is more than the model can read at once. Leave out files that do not matter, or set a model that reads more.',
  rate_limited: 'The model is busy right now. Try again in a minute.',
  filtered: 'The model withheld its answer under its content rules.',
  timeout: 'The model took too long, so Unfold stopped waiting. Try again.',
  provider_error: 'The model failed to answer. Try again in a minute.',
  refused: 'The model gateway refused what Unfold asked, so trying again does not help. An administrator must check the setting of this model; the reason is in the log of Unfold.',
  unreachable: 'The model could not be reached. Try again in a minute; if it keeps failing, an administrator must check the address.',
  bad_reply: 'The model answered with something Unfold cannot use, twice. Try again, or set a stronger model.',
  file_refused: 'The model does not take this kind of file.',
  cut_off: 'The model ran out of room before it was done. Try again, or raise the output limit in the settings.',
};
const failure = (code: string, use?: ModelUse) => new ModelError(code, reasons[code] ?? reasons.provider_error, use);
const refusesSchema = /response_format|json_schema|structured output|schema/i;
const refusesFiles = /\bfile\b|pdf|document|content type|content\[|image_url|unsupported|multimodal|vision/i;

/** How long Unfold waits before it asks again after a failure that passes by itself. */
export const retryWaits: readonly number[] = [2_000, 8_000];
const passing: Record<string, number> = { rate_limited: 2, provider_error: 2, unreachable: 2, timeout: 1 };
const wordsInARow = 6;

/** Why the gateway refused, for the log. A reason that repeats the material is left out, since the log is no place for what a client said. */
export function loggedReason(body: string, question: Pick<StructuredQuestion, 'parts'>, secrets: readonly string[]): string {
  let said = body;
  try { const { error, message } = JSON.parse(body); said = String(error?.message ?? message ?? (typeof error === 'string' ? error : body)); } catch {}
  const words = cleanText(said, 500, secrets).split(/\s+/).filter(Boolean);
  const material = question.parts.map(part => 'text' in part ? part.text : '').join(' ').split(/\s+/).join(' ');
  const repeats = words.some((_, start) => start + wordsInARow <= words.length && material.includes(words.slice(start, start + wordsInARow).join(' '))) || words.some(word => word.length >= 60);
  return repeats ? 'The reason repeats the material, so it is not logged.' : words.join(' ');
}

type Reply = { text: string; finish: string | null; use: ModelUse };

const tokens = (usage: any): ModelUse => ({ inputTokens: Number(usage?.prompt_tokens) || 0, outputTokens: Number(usage?.completion_tokens) || 0 });

async function streamed(response: Response, refused: (status: number, body: string, use: ModelUse) => ModelError, onText?: (soFar: string) => void): Promise<Reply> {
  const reply: Reply = { text: '', finish: null, use: { inputTokens: 0, outputTokens: 0 } };
  const take = (line: string) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let event: any;
    try { event = JSON.parse(data); } catch { return; }
    if (event.error) throw refused(Number(event.error.code) || 500, data, reply.use);
    if (event.usage) reply.use = tokens(event.usage);
    const choice = event.choices?.[0];
    if (typeof choice?.finish_reason === 'string') reply.finish = choice.finish_reason;
    if (typeof choice?.delta?.content === 'string' && choice.delta.content) { reply.text += choice.delta.content; onText?.(reply.text); }
  };
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of response.body!) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(take);
  }
  take(rest);
  return reply;
}

/**
 * Asks one model on an OpenAI-compatible `/chat/completions` endpoint for JSON of a given shape, with Unfold's own key,
 * whose budget the gateway holds. The answer is streamed, so a long one does not run into a proxy's time limit. An
 * endpoint that refuses a JSON schema gets the shape in words, one that refuses a picture or a PDF fails with
 * `file_refused`, and a reply that is not JSON is asked for once more. A busy or unreachable model is asked again after a few seconds, at most twice. Every caller checks the values itself: the model's words are data.
 */
export class StructuredModel {
  readonly model: string;
  private readonly settings: NonNullable<AppConfig['refiner']>;
  private readonly key: () => string | undefined;
  private readonly fetch: typeof fetch;
  private readonly waits: readonly number[];

  constructor(settings: NonNullable<AppConfig['refiner']>, options: { key?: () => string | undefined; fetch?: typeof fetch; waits?: readonly number[] } = {}) {
    this.settings = settings; this.model = settings.model;
    this.key = options.key ?? (() => process.env[settings.keyEnv]);
    this.fetch = options.fetch ?? fetch; this.waits = options.waits ?? retryWaits;
  }

  async ask(question: StructuredQuestion): Promise<StructuredAnswer> {
    const spent: ModelUse = { inputTokens: 0, outputTokens: 0 };
    const way = { schema: true };
    for (let attempt = 1; ; attempt += 1) {
      const reply = await this.patiently(question, way, spent);
      spent.inputTokens += reply.use.inputTokens; spent.outputTokens += reply.use.outputTokens;
      const value = replyObject(reply.text);
      if (value && typeof value === 'object' && !Array.isArray(value)) return { value: value as Record<string, unknown>, use: spent };
      if (reply.finish === 'length') throw failure('cut_off', spent);
      if (reply.finish === 'content_filter') throw failure('filtered', spent);
      if (attempt === 2) throw failure('bad_reply', spent);
    }
  }

  private async patiently(question: StructuredQuestion, way: { schema: boolean }, spent: ModelUse): Promise<Reply> {
    for (let failed = 0; ; failed += 1) {
      try { return await this.send(question, way); }
      catch (error) {
        if (!(error instanceof ModelError)) throw error;
        spent.inputTokens += error.use.inputTokens; spent.outputTokens += error.use.outputTokens;
        if (failed >= Math.min(passing[error.code] ?? 0, this.waits.length)) throw new ModelError(error.code, error.message, { ...spent });
        console.error(JSON.stringify({ level: 'warn', event: 'refiner.asked_again', model: this.model, question: question.name, code: error.code, attempt: failed + 2 }));
        try { await setTimeout(this.waits[failed], undefined, { signal: question.signal }); }
        catch { throw new ModelError('stopped', 'You stopped this.', { ...spent }); }
      }
    }
  }

  private async send(question: StructuredQuestion, way: { schema: boolean }): Promise<Reply> {
    for (;;) {
      const response = await this.post(question, way);
      if (response.ok) {
        try {
          if (response.headers.get('content-type')?.includes('text/event-stream')) return await streamed(response, (status, body, use) => this.refused(question, status, body, use), question.onText);
          const data = await response.json() as any;
          const choice = data?.choices?.[0];
          return { text: typeof choice?.message?.content === 'string' ? choice.message.content : '', finish: choice?.finish_reason ?? null, use: tokens(data?.usage) };
        } catch (error) { throw error instanceof ModelError ? error : this.lost(error, question.signal); }
      }
      const body = await response.text().catch(() => '');
      if (response.status === 400 && way.schema && refusesSchema.test(body)) { way.schema = false; continue; }
      if ([400, 404, 415, 422, 500, 501].includes(response.status) && question.parts.some(part => !('text' in part)) && refusesFiles.test(body)) throw this.refused(question, response.status, body, undefined, 'file_refused');
      throw this.refused(question, response.status, body);
    }
  }

  private refused(question: StructuredQuestion, status: number, body: string, use?: ModelUse, known?: string): ModelError {
    const read = gatewayFailure(status, body);
    const code = known ?? (read === 'provider_error' && status >= 400 && status < 500 ? 'refused' : read);
    console.error(JSON.stringify({ level: 'error', event: 'refiner.refused', model: this.model, question: question.name, status, code, reason: loggedReason(body, question, [this.key() ?? '']) }));
    return failure(code, use);
  }

  private lost(error: unknown, signal?: AbortSignal): Error {
    if (signal?.aborted) return new ModelError('stopped', 'You stopped this.');
    const name = (error as Error)?.name;
    return failure(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'unreachable');
  }

  private async post({ name, system, parts, schema, signal }: StructuredQuestion, way: { schema: boolean }): Promise<Response> {
    const key = this.key();
    if (!key || (process.env.LITELLM_MASTER_KEY && key === process.env.LITELLM_MASTER_KEY)) throw failure('no_key');
    const content = parts.map((part): Record<string, unknown> => 'text' in part ? { type: 'text', text: part.text }
      : 'picture' in part ? { type: 'image_url', image_url: { url: `data:${part.picture.mediaType};base64,${part.picture.content.toString('base64')}` } }
      : { type: 'file', file: { filename: part.pdf.name, file_data: `data:application/pdf;base64,${part.pdf.content.toString('base64')}` } });
    const shape = way.schema ? '' : `\n\nAnswer with one JSON object and nothing else. It must match this JSON schema:\n${JSON.stringify(schema)}`;
    const limit = AbortSignal.timeout(this.settings.timeoutSeconds * 1000);
    try {
      return await this.fetch(`${this.settings.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, signal: signal ? AbortSignal.any([signal, limit]) : limit,
        body: JSON.stringify({
          model: this.model, max_tokens: this.settings.outputTokens, stream: true, stream_options: { include_usage: true },
          ...(this.settings.effort ? { reasoning_effort: this.settings.effort } : {}),
          messages: [{ role: 'system', content: system + shape }, { role: 'user', content }],
          ...(way.schema ? { response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } } } : {}),
        }),
      });
    } catch (error) { throw this.lost(error, signal); }
  }
}
