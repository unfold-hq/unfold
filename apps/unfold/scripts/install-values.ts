import { readFileSync } from 'node:fs';
import { stringify } from 'yaml';
import { InstallationError, readInstallation, type Installation } from '../src/installation.ts';
import { installationSecrets, installationValues, oneClientSignsInAndExchanges } from '../src/installation-values.ts';

const usage = `Writes the Helm values of a fresh installation of Unfold with its Ploeg from one settings file.

  node scripts/install-values.ts --example > installation.yaml
  node scripts/install-values.ts < installation.yaml > values.yaml

The values go to standard output; what is wrong in the file, or what to do next, goes to standard error.
`;

function nextSteps(settings: Installation): string {
  const secrets = installationSecrets(settings).flatMap(secret => [`  ${secret.name}`, ...secret.keys.map(({ key, holds }) => `    ${key}: ${holds}`)]);
  const namespace = settings.connectionStore.kubernetesNamespace;
  const url = new URL(settings.url).origin;
  const { clientId, groups, tokenExchange } = settings.signIn;
  return [
    'The values are complete. Before you install them:',
    '',
    'Create these Secrets in the namespace you install into:',
    ...secrets,
    '',
    ...(namespace ? [`Create the namespace ${namespace}. Ploeg keeps the credentials of connections there; put nothing else in it.`] : []),
    ...(settings.agents.runtimeClass === 'none' ? ['Agent code will run on the node\'s own kernel. Set agents.runtimeClass to a sandbox before you use this for real work.'] : []),
    ...(settings.backup ? [] : ['Unfold will make no backups of its own database. Name a bucket under backup, or everything people do in Unfold is lost with its volume.']),
    `Send ${new URL(settings.webhookUrl).origin}/webhooks/ to the Service ploeg, port 8080. The chart makes no Ingress for it.`,
    ...(settings.ingress ? [] : [`Send ${url} to the Service of Unfold, named after the Helm release, port 4080.`]),
    '',
    'At your identity provider:',
    ...(oneClientSignsInAndExchanges(settings)
      ? [`  ${clientId}: a confidential client that returns people to ${url}/api/auth/oidc/callback and may exchange tokens`]
      : [`  ${clientId}: a public client with PKCE that returns people to ${url}/api/auth/oidc/callback`, `  ${tokenExchange.clientId}: a confidential client that may only exchange tokens`]),
    `  tokens for ${tokenExchange.audience}: name the person by the same sub as the sign-in, carry the claim ${groups.claim}, live at most 5 minutes`,
    `  groups: ${groups.admin}, ${groups.operator} and ${groups.viewer}`,
    '',
  ].join('\n');
}

const option = process.argv[2];
if (option === '--example') process.stdout.write(readFileSync(new URL('../examples/installation.yaml', import.meta.url), 'utf8'));
else if (option !== undefined || process.stdin.isTTY) {
  process.stderr.write(usage);
  process.exitCode = option === '--help' ? 0 : 2;
} else {
  try {
    const settings = readInstallation(readFileSync(0, 'utf8'));
    process.stdout.write(`# Written by scripts/install-values.ts of Unfold. Change your settings file and write this one again; put any other chart value in a second values file.\n${stringify(installationValues(settings), { version: '1.1', defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN', aliasDuplicateObjects: false, lineWidth: 0 })}`);
    process.stderr.write(nextSteps(settings));
  } catch (error) {
    if (!(error instanceof InstallationError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
