import { setTimeout } from 'node:timers/promises';
import { cleanText, gatewayFailure } from '../ask/service.ts';
import { budgetHolder, gatewayError, type BudgetOwner } from '../gateway-errors.ts';
import { replyObject } from '../run-health/judge.ts';
import type { AppConfig } from '../types.ts';

/** What one model call is given to read: text, a picture or a PDF. */
export type ModelPart = { text: string } | { picture: { mediaType: string; content: Buffer } } | { pdf: { name: string; content: Buffer } };
/** One question to the model that has to come back as JSON of `schema`. `room` is the most tokens a normal answer to it takes, where the asker can tell. */
export type StructuredQuestion = { name: string; system: string; parts: ModelPart[]; schema: Record<string, unknown>; room?: number; signal?: AbortSignal; onText?: (soFar: string) => void; onWait?: (waiting: ModelWait | null) => void };
/** Why a question waits before it is asked again, and until when. */
export type ModelWait = { code: string; until: string };
/** What a call used, as the gateway counted it. */
export type ModelUse = { inputTokens: number; outputTokens: number };
/** The JSON the model answered with, unchecked beyond being one object, and what it used. */
export type StructuredAnswer = { value: Record<string, unknown>; use: ModelUse };

/** A model call that gave nothing Unfold may use. `code` is short and safe to log; the message is for the person who asked. */
export class ModelError extends Error {
  readonly code: string;
  readonly use: ModelUse;
  readonly status: number;
  readonly retryAfter: number;
  constructor(code: string, message: string, use: ModelUse = { inputTokens: 0, outputTokens: 0 }, status = 0, retryAfter = 0) { super(message); this.name = 'ModelError'; this.code = code; this.use = use; this.status = status; this.retryAfter = retryAfter; }
}

const spentText = (whose: string) => `${whose} at the model gateway is used up for now. What is already read and written stays. Go on later today or tomorrow, or ask an administrator to raise it.`;
const limitOf: Record<Exclude<BudgetOwner, null>, string> = {
  key: 'The spending limit of Unfold’s own key', team: 'The spending limit of the team that Unfold’s key belongs to', user: 'The spending limit of the person that Unfold’s key belongs to', end_user: 'The spending limit for one end user',
  organization: 'The spending limit of the organization', project: 'The spending limit of the project', tag: 'The spending limit of a tag', model_group: 'The spending limit of this group of models', provider: 'The spending limit for this model provider',
};
const spentBy = (status: number, body: string) => {
  const { budgetOwner } = gatewayError(status, body);
  const name = budgetHolder(body);
  return spentText(budgetOwner === null ? 'A spending limit' : name ? `The spending limit of the ${budgetOwner} “${name}”` : limitOf[budgetOwner]);
};

const reasons: Record<string, string> = {
  no_key: 'The key of the model is not set on the server. An administrator must set it.',
  key_rejected: 'The model gateway refused Unfold’s key. An administrator must check it.',
  budget_exceeded: spentText('The spending limit of Unfold’s own key'),
  spend_limit_reached: spentText('A spending limit'),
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
const failure = (code: string, use?: ModelUse, status?: number, retryAfter?: number) => new ModelError(code, reasons[code] ?? reasons.provider_error, use, status, retryAfter);
const refusesSchema = /response_format|json_schema|structured output|schema/i;
const refusesFiles = /\bfile\b|pdf|document|content type|content\[|image_url|unsupported|multimodal|vision/i;

/** How long Unfold waits before it asks again after a failure that passes by itself. */
export const retryWaits: readonly number[] = [2_000, 8_000, 20_000, 40_000, 60_000];
const passing: Record<string, number> = { provider_error: 5, unreachable: 5, timeout: 1 };
const passingWithFile = 2;
const refusedOnFile = [400, 404, 415, 422];
const brokeOnFile = [500, 501];
const turnsBeforeGivingUp: Record<string, number> = { budget_exceeded: 2, spend_limit_reached: 2, rate_limited: 3 };
const longestRest = 65_000;
const wordsInARow = 6;

/** The most tokens an answer to each kind of question gets at first. A gateway sets money aside for all of them while it answers, so a short answer must not hold the room of a long one. A kind that is not here gets all the room there is. */
export const roomAtFirst: Readonly<Record<string, number>> = { facts: 16_000, lines: 16_000, quotes: 16_000, prototype: 16_000, placing: 16_000, pages: 16_000, merging: 16_000, holding: 16_000, keeping: 16_000, splitting: 16_000, joining: 16_000, spelling: 16_000, mending: 16_000, proofreading: 16_000, choosing: 16_000, heard: 16_000, revision: 16_000, wish: 16_000, stories: 24_000 };

const retryAfterOf = (header: string | null): number => {
  if (!header) return 0;
  const milliseconds = /^\d+(\.\d+)?$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
};

/** The questions that list the points of a whole piece at once. They keep the model's own sampling, because it finds more that way than with a cooler one that writes better. */
const asTheModelDoes = new Set(['facts', 'quotes']);
/** The questions about language that leave no room for another way to say it. */
const steady = new Set(['proofreading', 'choosing']);
/** How freely such a question is answered at most. */
const steadyTemperature = 0.2;

/** Why the gateway refused, for the log. A reason that repeats the material is left out, since the log is no place for what a client said. */
export function loggedReason(body: string, question: Pick<StructuredQuestion, 'parts'>, secrets: readonly string[]): string {
  let said = body;
  try { const { error, message } = JSON.parse(body); said = String(error?.message ?? message ?? (typeof error === 'string' ? error : body)); } catch {}
  const words = cleanText(said, 500, secrets).split(/\s+/).filter(Boolean).map(word => word.length >= 60 ? '[left out]' : word);
  const material = question.parts.map(part => 'text' in part ? part.text : '').join(' ').split(/\s+/).join(' ');
  const repeats = words.some((_, start) => start + wordsInARow <= words.length && material.includes(words.slice(start, start + wordsInARow).join(' ')));
  return repeats ? 'The reason repeats the material, so it is not logged.' : words.join(' ');
}

type Way = { schema: boolean; room: number };
type Reply = { text: string; finish: string | null; use: ModelUse; thought: boolean; repeats: boolean };

const repeatTail = 60;
const repeatLength = 1200;
const repeatTimes = 8;
const checkEvery = 400;
const roundLengths = [4000, 8000];
const fewestOtherWords = 0.1;

/** Whether a text ends in the same words over and over, at least eight times and 1,200 characters long. */
export function repeatsItself(text: string): boolean {
  if (text.length < repeatLength) return false;
  const before = text.lastIndexOf(text.slice(-repeatTail), text.length - repeatTail - 1);
  const period = text.length - repeatTail - before;
  const length = Math.max(repeatLength, period * repeatTimes);
  if (before < 0 || length > text.length) return false;
  const end = text.slice(-length);
  return end.slice(period) === end.slice(0, -period);
}

/** Whether a text goes round with small changes: in its last thousands of characters fewer than one word in ten is another one. Lists as models write them stay above two in ten. */
export function goesRound(text: string): boolean {
  return roundLengths.some(length => {
    if (text.length < length) return false;
    const words = text.slice(-length).toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
    return new Set(words).size < words.length * fewestOtherWords;
  });
}

const tokens = (usage: any): ModelUse => ({ inputTokens: Number(usage?.prompt_tokens) || 0, outputTokens: Number(usage?.completion_tokens) || 0 });

async function streamed(response: Response, refused: (status: number, body: string, use: ModelUse) => ModelError, onText?: (soFar: string) => void): Promise<Reply> {
  const reply: Reply = { text: '', finish: null, use: { inputTokens: 0, outputTokens: 0 }, thought: false, repeats: false };
  const written = { text: { all: '', checked: 0 }, thinking: { all: '', checked: 0 } };
  const add = (part: { all: string; checked: number }, more: string) => {
    part.all += more;
    if (part.all.length - part.checked < checkEvery) return;
    part.checked = part.all.length;
    reply.repeats ||= repeatsItself(part.all) || goesRound(part.all);
  };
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
    if (typeof choice?.delta?.content === 'string' && choice.delta.content) { reply.text += choice.delta.content; add(written.text, choice.delta.content); onText?.(reply.text); }
    const thinking = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
    if (typeof thinking === 'string' && thinking) { reply.thought = true; add(written.thinking, thinking); }
  };
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of response.body!) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(take);
    if (reply.repeats) return reply;
  }
  take(rest);
  return reply;
}

/**
 * Asks one model on an OpenAI-compatible `/chat/completions` endpoint for JSON of a given shape, with Unfold's own key,
 * whose budget the gateway holds. The answer is streamed, so a long one does not run into a proxy's time limit. An
 * endpoint that refuses a JSON schema gets the shape in words, one that refuses a question with a picture or a
 * PDF fails with `file_refused`, whatever words it uses, unless it names money, the key, load or length, and a reply that is not JSON is asked for once more. A failing or unreachable model is asked again up to five times in a little over two minutes, and twice when it breaks with 500 or 501 on a question with a file, so that a file it cannot take is known soon. A gateway sets aside what every running answer could cost, so a refusal for money waits for another question to end and counts only when none is out. A model that takes no more questions at once is treated the same, and when none is out Unfold waits as long as `retry-after` says, about a minute at most. An answer that runs out of room is asked for once more: with twice the room when the question says what it needs, and with all of it when it does not or when the model thinks before it answers, because thinking takes room nobody can tell. An answer that keeps repeating itself is broken off and asked for once more. Every caller checks the values itself: the model's words are data.
 */
export class StructuredModel {
  readonly model: string;
  private readonly settings: NonNullable<AppConfig['refiner']>;
  private readonly key: () => string | undefined;
  private readonly fetch: typeof fetch;
  private readonly waits: readonly number[];
  private thinks: boolean;
  private asking = 0;
  private answered = 0;
  private noMoreAt = -1;
  private restsUntil = 0;
  private readonly short = new Set<symbol>();
  private readonly waitingForRoom = new Set<() => void>();

  constructor(settings: NonNullable<AppConfig['refiner']>, options: { key?: () => string | undefined; fetch?: typeof fetch; waits?: readonly number[] } = {}) {
    this.settings = settings; this.model = settings.model; this.thinks = Boolean(settings.effort);
    this.key = options.key ?? (() => process.env[settings.keyEnv]);
    this.fetch = options.fetch ?? fetch; this.waits = options.waits ?? retryWaits;
  }

  async ask(question: StructuredQuestion): Promise<StructuredAnswer> {
    const spent: ModelUse = { inputTokens: 0, outputTokens: 0 };
    const way = { schema: true, room: Math.min(this.thinks ? Infinity : question.room ?? Infinity, roomAtFirst[question.name] ?? Infinity, this.settings.outputTokens) };
    let widened = false;
    for (let attempt = 1; ; attempt += 1) {
      const reply = await this.patiently(question, way, spent);
      spent.inputTokens += reply.use.inputTokens; spent.outputTokens += reply.use.outputTokens;
      this.thinks ||= reply.thought || (reply.finish === 'length' && reply.text.length < way.room);
      if (reply.repeats) {
        console.error(JSON.stringify({ level: 'warn', event: 'refiner.repeats_itself', model: this.model, question: question.name, attempt }));
        if (attempt === 2) throw failure('bad_reply', spent);
        continue;
      }
      const value = replyObject(reply.text);
      if (value && typeof value === 'object' && !Array.isArray(value)) return { value: value as Record<string, unknown>, use: spent };
      const wider = question.room && !this.thinks ? Math.min(way.room * 2, this.settings.outputTokens) : this.settings.outputTokens;
      if (reply.finish === 'length' && way.room < wider && !(widened && question.room && !this.thinks)) { way.room = wider; widened = true; attempt -= 1; continue; }
      if (reply.finish === 'length') throw failure('cut_off', spent);
      if (reply.finish === 'content_filter') throw failure('filtered', spent);
      if (attempt === 2) throw failure('bad_reply', spent);
    }
  }

  private async patiently(question: StructuredQuestion, way: Way, spent: ModelUse): Promise<Reply> {
    const turn = Symbol(question.name);
    try { return await this.inTurn(turn, question, way, spent); }
    finally { if (this.short.delete(turn) && !this.short.size) this.noMoreAt = -1; }
  }

  private async inTurn(turn: symbol, question: StructuredQuestion, way: Way, spent: ModelUse): Promise<Reply> {
    let refusals = 0;
    let seen = this.answered;
    for (let failed = 0; ; failed += 1) {
      try { return await this.send(question, way); }
      catch (error) {
        if (!(error instanceof ModelError)) throw error;
        spent.inputTokens += error.use.inputTokens; spent.outputTokens += error.use.outputTokens;
        if (error.code in turnsBeforeGivingUp) {
          this.short.add(turn);
          if (this.answered !== seen) { refusals = 0; seen = this.answered; }
          const others = this.asking > 0;
          if (!others) refusals += 1;
          if (refusals >= turnsBeforeGivingUp[error.code]) this.noMoreAt = this.answered;
          if (this.noMoreAt !== this.answered) {
            console.error(JSON.stringify({ level: 'warn', event: error.code === 'rate_limited' ? 'refiner.waits_for_turn' : 'refiner.waits_for_budget', model: this.model, question: question.name, code: error.code, asking: this.asking }));
            if (others) await this.oneDone(question.signal);
            else this.restsUntil = Date.now() + (error.code === 'rate_limited' ? Math.min(error.retryAfter || (this.waits[refusals - 1] ?? 0), longestRest) : this.waits[1] ?? 0);
            await this.pause(Math.max(others ? this.waits[0] ?? 0 : 0, this.answered === seen ? this.restsUntil - Date.now() : 0), error.code, question, spent);
            failed -= 1;
            continue;
          }
        }
        const maybeFile = error.code === 'provider_error' && brokeOnFile.includes(error.status) && question.parts.some(part => !('text' in part));
        const times = Math.min(passing[error.code] ?? 0, maybeFile ? passingWithFile : Infinity, this.waits.length);
        if (maybeFile && failed >= times) throw new ModelError('file_refused', reasons.file_refused, { ...spent });
        if (failed >= times) throw new ModelError(error.code, error.message, { ...spent });
        console.error(JSON.stringify({ level: 'warn', event: 'refiner.asked_again', model: this.model, question: question.name, code: error.code, attempt: failed + 2 }));
        await this.pause(Math.max(this.waits[failed], Math.min(error.retryAfter, longestRest)), error.code, question, spent);
      }
    }
  }

  private async pause(milliseconds: number, code: string, { signal, onWait }: StructuredQuestion, spent: ModelUse): Promise<void> {
    onWait?.({ code, until: new Date(Date.now() + milliseconds).toISOString() });
    try { await setTimeout(milliseconds, undefined, { signal }); }
    catch { throw new ModelError('stopped', 'You stopped this.', { ...spent }); }
    finally { onWait?.(null); }
  }

  private oneDone(signal?: AbortSignal): Promise<void> {
    return new Promise(resolve => {
      const go = () => { this.waitingForRoom.delete(go); signal?.removeEventListener('abort', go); resolve(); };
      this.waitingForRoom.add(go);
      signal?.addEventListener('abort', go, { once: true });
      if (signal?.aborted) go();
    });
  }

  private async send(question: StructuredQuestion, way: Way): Promise<Reply> {
    this.asking += 1;
    let turnedAway = false;
    try {
      const reply = await this.sent(question, way);
      this.answered += 1;
      return reply;
    } catch (error) {
      turnedAway = error instanceof ModelError && error.code in turnsBeforeGivingUp;
      throw error;
    } finally {
      this.asking -= 1;
      if (!turnedAway || !this.asking) [...this.waitingForRoom].forEach(go => go());
    }
  }

  private async sent(question: StructuredQuestion, way: Way): Promise<Reply> {
    for (;;) {
      const response = await this.post(question, way);
      if (response.ok) {
        try {
          if (response.headers.get('content-type')?.includes('text/event-stream')) return await streamed(response, (status, body, use) => this.refused(question, status, body, use), question.onText);
          const data = await response.json() as any;
          const choice = data?.choices?.[0];
          return { text: typeof choice?.message?.content === 'string' ? choice.message.content : '', finish: choice?.finish_reason ?? null, use: tokens(data?.usage), thought: Boolean(choice?.message?.reasoning_content ?? choice?.message?.reasoning), repeats: false };
        } catch (error) { throw error instanceof ModelError ? error : this.lost(error, question.signal); }
      }
      const body = await response.text().catch(() => '');
      if (response.status === 400 && way.schema && refusesSchema.test(body)) { way.schema = false; continue; }
      const withFile = question.parts.some(part => !('text' in part)) && gatewayFailure(response.status, body) === 'provider_error';
      if (withFile && (refusedOnFile.includes(response.status) || (brokeOnFile.includes(response.status) && refusesFiles.test(body)))) throw this.refused(question, response.status, body, undefined, 'file_refused');
      throw this.refused(question, response.status, body, undefined, undefined, retryAfterOf(response.headers.get('retry-after')));
    }
  }

  private refused(question: StructuredQuestion, status: number, body: string, use?: ModelUse, known?: string, retryAfter?: number): ModelError {
    const read = gatewayFailure(status, body);
    const code = known ?? (read === 'provider_error' && status >= 400 && status < 500 ? 'refused' : read);
    console.error(JSON.stringify({ level: 'error', event: 'refiner.refused', model: this.model, question: question.name, status, code, reason: loggedReason(body, question, [this.key() ?? '']) }));
    return code === 'budget_exceeded' || code === 'spend_limit_reached' ? new ModelError(code, spentBy(status, body), use, status, retryAfter) : failure(code, use, status, retryAfter);
  }

  private lost(error: unknown, signal?: AbortSignal): Error {
    if (signal?.aborted) return new ModelError('stopped', 'You stopped this.');
    const name = (error as Error)?.name;
    return failure(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'unreachable');
  }

  private async post({ name, system, parts, schema, signal }: StructuredQuestion, way: Way): Promise<Response> {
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
          model: this.model, max_tokens: way.room, stream: true, stream_options: { include_usage: true },
          ...(this.settings.effort ? { reasoning_effort: this.settings.effort } : {}),
          ...(asTheModelDoes.has(name) ? {} : { temperature: this.settings.temperature && steady.has(name) ? Math.min(steadyTemperature, this.settings.temperature) : this.settings.temperature, top_p: this.settings.topP }),
          messages: [{ role: 'system', content: system + shape }, { role: 'user', content }],
          ...(way.schema ? { response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } } } : {}),
        }),
      });
    } catch (error) { throw this.lost(error, signal); }
  }
}
