import { deliveryPublishers } from './delivery-publishers/index.ts';
import { taskProviders } from './task-providers/index.ts';
import type { AppConfig } from './types.ts';

/** The forges Unfold has a page to connect, by Ploeg's adapter kind. */
const connectForges = (): string[] => deliveryPublishers().filter(adapter => adapter.connectPage).map(adapter => adapter.kind);
/** The forges and trackers Unfold has a page to connect, by Ploeg's adapter kind. */
export const connectKinds = (): string[] => [...connectForges(), ...taskProviders().filter(adapter => adapter.connectPage).map(adapter => adapter.name)];

/** The forges and trackers this installation lets people connect from the screen: what `ploeg.connects` lists, or every one Unfold has a page for. */
export const offeredKinds = (config: Pick<AppConfig, 'ploeg'>): string[] => config.ploeg?.connects ?? connectKinds();

/** Whether this installation lets people connect at least one forge from the screen. */
export const offersForge = (config: Pick<AppConfig, 'ploeg'>): boolean => connectForges().some(kind => offeredKinds(config).includes(kind));
