type Json = Record<string, any>;
type Disposable = { dispose(): void };

/** The longest texts Orca takes. It refuses a call with a longer one, or with a notification without a title. */
export const longest = { noticeTitle: 120, noticeBody: 1_000, tooltip: 256, firstMessage: 4_096 };

/** A text Orca takes: whole when it fits, else its start. */
export const fitted = (text: string, most: number): string => text.length > most ? `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : text;

/** The part of the `orca` object a worker gets that this plugin uses, written out so Unfold's own type check covers the worker without Orca's typings. */
export interface OrcaHost {
  host: { call(method: string, params?: Json): Promise<any>; has(method: string): boolean };
  commands: { register(id: string, handler: () => unknown): Disposable };
  events: { on(event: string, handler: (payload: any) => void | Promise<void>): Disposable };
  hooks: { on(hook: string, handler: (event: any, next: (event?: any) => any) => any): Disposable };
  panels: { handle(name: string, handler: (input: any) => unknown): Disposable; post(event: string, payload?: any): void };
  storage: { get(key: string): Promise<any>; set(key: string, value: any): Promise<void> };
  settings: { get(key: string): Promise<any>; set(key: string, value: any): Promise<void>; onDidChange(listener: (change: { key: string }) => void): Disposable };
  secrets: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> };
  log(message: string): void;
}
