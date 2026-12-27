import { registerLinkProvider } from './registry.ts';
import { gitlabLinks } from './gitlab.ts';
import { clickupLinks } from './clickup.ts';
import { knowledgeLinks } from './knowledge.ts';

for (const adapter of [gitlabLinks, clickupLinks, knowledgeLinks]) registerLinkProvider(adapter);

export { findLinkProvider, linkAdapters, registerLinkProvider, type ChangedDiff, type LinkContext, type LinkProviderAdapter, type LinkRecord, type MaintainerReads } from './registry.ts';
