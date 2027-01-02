'use strict';

const { makeConfig, COMMIT_ANALYZER_PLUGIN, RELEASE_NOTES_PLUGIN } = require(process.env.UNFOLD_RELEASE_CONFIG || require('node:path').join(__dirname, '../scripts/release-config'));

const scopesThatReleaseNothing = ['site', 'ploeg'].map((scope) => ({ scope, release: false }));

function releaseRulesThatReachTheVetoes(rules) {
  const breakingStopsAtMinor = rules.map((rule) => (rule.breaking === true ? { ...rule, release: 'minor' } : rule));
  return [...breakingStopsAtMinor, ...scopesThatReleaseNothing];
}

const config = makeConfig({ monorepo: { name: 'unfold', path: 'apps/unfold' }, draftRelease: true });

const analyzers = config.plugins.filter((plugin) => Array.isArray(plugin) && plugin[0] === COMMIT_ANALYZER_PLUGIN);
if (analyzers.length !== 1 || !Array.isArray(analyzers[0][1]?.releaseRules)) {
  throw new Error('Unfold release policy requires one configured commit analyzer.');
}
const analyzer = analyzers[0][1];
analyzer.releaseRules = releaseRulesThatReachTheVetoes(analyzer.releaseRules);
if (analyzer.releaseRules.some((rule) => rule.release === 'major')) {
  throw new Error('Unfold release policy rejects major release rules, which would end the analysis before the site and ploeg vetoes.');
}
const notes = config.plugins.findIndex((plugin) => Array.isArray(plugin) && plugin[0] === RELEASE_NOTES_PLUGIN);
if (notes < 0) throw new Error('Unfold release notes require the configured notes generator.');
config.plugins[notes] = [require.resolve('../scripts/release-notes-fragments.cjs'), config.plugins[notes][1]];
config.plugins.unshift(require.resolve('../scripts/release-policy.cjs'));

module.exports = config;
