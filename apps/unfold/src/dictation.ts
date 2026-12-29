import { gatewayFailure, cleanText } from './ask/service.ts';

/**
 * The model that writes down what a person says (ADR 0095): an OpenAI-compatible address with `/audio/transcriptions`,
 * the model there, Unfold's own key named by `keyEnv` when the address wants one, and what the person reads about where
 * their voice goes.
 */
export type DictationSettings = { baseUrl: string; model: string; keyEnv?: string; goesTo?: string; language?: string; timeoutMs: number };
/** What the browser hears about dictation: how long one recording may last and where the voice goes. */
export type DictationOffer = { maxSeconds: number; goesTo: string | null };

/** The bounds of one recording: its bytes, its length in seconds and the characters of text it may become. */
export const dictationLimits = Object.freeze({ bytes: 10 * 1024 * 1024, seconds: 300, characters: 12_000 });

const files: Readonly<Record<string, string>> = Object.freeze({
  'audio/webm': 'speech.webm', 'audio/ogg': 'speech.ogg', 'audio/mp4': 'speech.mp4', 'audio/x-m4a': 'speech.m4a',
  'audio/mpeg': 'speech.mp3', 'audio/wav': 'speech.wav', 'audio/x-wav': 'speech.wav',
});
/** The kinds of recording Unfold takes, as media types without parameters. */
export const dictationTypes: readonly string[] = Object.freeze(Object.keys(files));

/** A recording Unfold could not turn into text: the HTTP status, a code of the error catalogue and a sentence for the person who spoke. */
export class DictationError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.name = 'DictationError'; this.status = status; this.code = code; }
}

/** The media type of a `Content-Type` header when Unfold takes such a recording, else undefined. */
export function recordingType(header: string | undefined): string | undefined {
  const type = header?.split(';')[0].trim().toLowerCase();
  return type && Object.hasOwn(files, type) ? type : undefined;
}

const typeInstead = 'Try once more, or type it.';
const reasons: Partial<Record<ReturnType<typeof gatewayFailure>, string>> = {
  budget_exceeded: 'The budget for writing down speech is used up. An administrator can raise it; type it for now.',
  spend_limit_reached: 'The budget for writing down speech is used up. An administrator can raise it; type it for now.',
  rate_limited: 'The model that writes down speech is busy. Wait a minute and try again, or type it.',
  key_rejected: 'The model that writes down speech refused Unfold’s key. An administrator has to look at it; type it for now.',
  model_unavailable: 'The model that writes down speech is not there. An administrator has to look at it; type it for now.',
};

/**
 * Turns a recording into text with the configured model. Unfold keeps neither the recording nor the text: the browser
 * shows the text to the person, who sends it or not.
 */
export class Dictation {
  private readonly settings: DictationSettings;
  private readonly secrets: readonly string[];
  private readonly fetch: typeof fetch;

  constructor(settings: DictationSettings, options: { secrets?: readonly string[]; fetch?: typeof fetch } = {}) {
    this.settings = settings;
    this.secrets = options.secrets ?? [];
    this.fetch = options.fetch ?? fetch;
  }

  get offer(): DictationOffer { return { maxSeconds: dictationLimits.seconds, goesTo: this.settings.goesTo ?? null }; }

  /** The words in `recording`, whose media type is one of {@link dictationTypes}. Throws a {@link DictationError} when there are none. */
  async write(recording: Buffer, type: string): Promise<string> {
    if (!recording.length) throw this.silence();
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(recording)], { type }), files[type]);
    form.set('model', this.settings.model);
    form.set('response_format', 'json');
    if (this.settings.language) form.set('language', this.settings.language);
    const answer = await this.ask(form);
    const text = cleanText(answer, dictationLimits.characters, this.secrets);
    if (!text) throw this.silence();
    return text;
  }

  private async ask(form: FormData): Promise<string> {
    const key = this.settings.keyEnv ? process.env[this.settings.keyEnv] : undefined;
    let response: Response;
    let body: string;
    try {
      response = await this.fetch(`${this.settings.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
        method: 'POST', headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: form, redirect: 'error', signal: AbortSignal.timeout(this.settings.timeoutMs),
      });
      body = await response.text();
    } catch (error) {
      if ((error as Error)?.name === 'TimeoutError') throw this.failed(504, 'dictation_timeout', `Writing down what you said took too long. ${typeInstead}`, 'timeout');
      throw this.failed(502, 'dictation_failed', `The model that writes down speech did not answer. ${typeInstead}`, 'unreachable');
    }
    if (!response.ok) {
      const failure = gatewayFailure(response.status, body);
      throw this.failed(502, 'dictation_failed', reasons[failure] ?? `The model that writes down speech could not read this recording. ${typeInstead}`, `${response.status} ${failure}`);
    }
    let text: unknown;
    try { text = (JSON.parse(body) as { text?: unknown } | null)?.text; } catch { text = undefined; }
    if (typeof text !== 'string') throw this.failed(502, 'dictation_failed', `The model that writes down speech gave an answer Unfold cannot read. ${typeInstead}`, 'answer');
    return text;
  }

  private failed(status: number, code: string, message: string, reason: string): DictationError {
    console.error(JSON.stringify({ level: 'warn', event: 'dictation.failed', model: this.settings.model, reason }));
    return new DictationError(status, code, message);
  }

  private silence(): DictationError { return new DictationError(422, 'dictation_silent', `Unfold heard no words. Check that the right microphone is on. ${typeInstead}`); }
}
