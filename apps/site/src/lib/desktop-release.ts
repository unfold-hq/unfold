export const SYSTEMS = ['mac', 'windows', 'linux'] as const;

export type System = (typeof SYSTEMS)[number];

export interface Installer {
  system: System;
  url: string;
  bytes: number;
  sha256: string;
  /** Whether Apple or Microsoft knows who made it, so that the first start gives no warning. */
  signed: boolean;
}

/** Another place that has the app: a store with its address, or a package manager with its command. */
export interface Channel {
  name: string;
  url?: string;
  command?: string;
  system?: System;
  /** Its size and checksum, when the address is a file on our own host. */
  file?: { bytes: number; sha256: string };
}

export interface DesktopRelease {
  version: string;
  date: string;
  files: Installer[];
  channels: Channel[];
}

const DOWNLOAD_ROOT = 'https://github.com/unfold-hq/unfold-client/releases/download/';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function listOf(value: unknown, name: string): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error(`${name} is not a list.`);
  return value;
}

function textOf(value: unknown, name: string, shape: RegExp): string {
  if (typeof value !== 'string' || !shape.test(value))
    throw new Error(`${name} is not what the site expects: ${JSON.stringify(value)}`);
  return value;
}

function addressOf(value: unknown, name: string): URL {
  const url = new URL(textOf(value, name, /^https:\/\/\S+$/));
  if (url.username || url.password) throw new Error(`${name} holds a sign-in.`);
  return url;
}

function systemOf(value: unknown): System {
  const system = SYSTEMS.find((known) => known === value);
  if (!system) throw new Error(`The site has no words for the system "${String(value)}".`);
  return system;
}

function weightOf(file: Record<string, unknown>, name: string): { bytes: number; sha256: string } {
  const bytes = file['bytes'];
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0)
    throw new Error(`The size for ${name} is not a number of bytes.`);
  return { bytes, sha256: textOf(file['sha256'], `The SHA-256 for ${name}`, /^[0-9a-f]{64}$/) };
}

function installerOf(file: Record<string, unknown>): Installer {
  const system = systemOf(file['system']);
  const url = addressOf(file['url'], `The address for ${system}`);
  if (!url.href.startsWith(DOWNLOAD_ROOT))
    throw new Error(`The file for ${system} is not under ${DOWNLOAD_ROOT}: ${url.href}`);
  return {
    system,
    url: url.href,
    ...weightOf(file, system),
    signed: file['signed'] === true,
  };
}

function channelOf(channel: Record<string, unknown>): Channel {
  const name = textOf(channel['name'], 'The name of a channel', /^\S.{0,39}$/);
  const { url, command, system, bytes, sha256 } = channel;
  const known = { name, ...(system !== undefined && { system: systemOf(system) }) };
  if (command !== undefined)
    return {
      ...known,
      command: textOf(command, `The command for ${name}`, /^[\x20-\x7e]{1,200}$/),
    };
  const address = addressOf(url, `The address of ${name}`);
  const isOurFile = bytes !== undefined || sha256 !== undefined;
  if (isOurFile && !address.href.startsWith(DOWNLOAD_ROOT))
    throw new Error('Unexpected package source.');
  return {
    ...known,
    url: address.href,
    ...(isOurFile && { file: weightOf(channel, name) }),
  };
}

/** Reads what the newest public version of Unfold Desktop is, and refuses anything the page could not show as it is meant. */
export function readDesktopRelease(given: unknown): DesktopRelease {
  if (!isRecord(given)) throw new Error('The release of Unfold Desktop is not an object.');
  const files = listOf(given['files'], 'files').map(installerOf);
  if (files.length === 0) throw new Error('The release of Unfold Desktop has no files.');
  if (new Set(files.map(({ system }) => system)).size !== files.length)
    throw new Error('The release of Unfold Desktop has two files for one system.');
  return {
    version: textOf(given['version'], 'The version', /^\d+\.\d+\.\d+[\w.+-]*$/),
    date: textOf(given['date'], 'The date', /^\d{4}-\d{2}-\d{2}/).slice(0, 10),
    files: files.toSorted((a, b) => SYSTEMS.indexOf(a.system) - SYSTEMS.indexOf(b.system)),
    channels: listOf(given['channels'] ?? [], 'channels').map(channelOf),
  };
}
