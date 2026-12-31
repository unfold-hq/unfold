import { unauthorized } from './api.js';

const numberOf = (headers, name) => Number(headers.get(name) ?? 0);

/** What a cost export says about its own file in its headers: the total, the Runs behind it and what it leaves out. */
export function costFileFigures(headers) {
  return {
    usd: numberOf(headers, 'x-unfold-billed-cost'),
    settledRuns: numberOf(headers, 'x-unfold-settled-runs'),
    freeRuns: numberOf(headers, 'x-unfold-free-runs'),
    unsettledRuns: numberOf(headers, 'x-unfold-unsettled-runs'),
    unreportedRuns: numberOf(headers, 'x-unfold-unreported-runs'),
    unownedWorkItems: numberOf(headers, 'x-unfold-unowned-work-items'),
    truncated: headers.get('x-unfold-truncated') === 'true',
  };
}

const nameIn = headers => /filename="([^"]+)"/.exec(headers.get('content-disposition') ?? '')?.[1] ?? 'unfold-cost';

/** Fetches a cost export: its content, media type, file name and figures. Rejects with the reason Unfold gave. */
export async function fetchCostFile(address) {
  const response = await fetch(address, { credentials: 'same-origin' });
  if (response.status === 401) unauthorized();
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message || 'The cost file could not be made. Try again in a minute.');
  return { content: await response.blob(), type: response.headers.get('content-type') ?? '', name: nameIn(response.headers), figures: costFileFigures(response.headers) };
}
