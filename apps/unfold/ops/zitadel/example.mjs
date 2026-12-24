import { chownSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { readInstallation } from '../../src/installation.ts';
import { installationValues } from '../../src/installation-values.ts';
import { clientSecretEnv, configure, toYaml } from './configure.mjs';

const operatorTokenEnv = 'PLOEG_OPERATOR_UNFOLD_TOKEN';
const operatorToken = 'example-only-operator-token-0123456789';

/**
 * The Helm values of an installation with this sign-in: the settings file the image carries, read as a new installation
 * reads it. A settings file refuses a localhost address, which inside a cluster is the pod itself, so this example's own
 * addresses take the place of the file's afterwards.
 */
export function exampleValues(settingsFile, { url, signIn }) {
  const inFile = { ...signIn, issuer: 'https://auth.example.com', tokenExchange: { ...signIn.tokenExchange, url: 'https://auth.example.com/oauth/v2/token' } };
  const read = readInstallation(stringify({ ...parse(settingsFile), signIn: inFile, models: { gateway: 'http://no-gateway-in-this-example.invalid', names: ['coding'] } }));
  return installationValues({ ...read, url, signIn: { ...read.signIn, issuer: signIn.issuer, tokenExchange: { ...read.signIn.tokenExchange, url: signIn.tokenExchange.url } } });
}

/** What the containers run in place of a cluster: the configuration and environment the chart would give Unfold and Ploeg for these Helm values. */
export function containerSettings({ values, clientSecret }) {
  const { operator, config, env } = values.ploeg;
  return {
    unfold: {
      ...values.config,
      mode: values.mode,
      baseUrl: values.baseUrl,
      auth: { ...values.auth, ...values.config.auth },
      flags: values.featureFlags,
      runtime: { kind: 'opencode', backends: ['docker'], timeoutMs: 3_600_000, agentEnvironment: [] },
      docker: { image: 'ghcr.io/unfold-hq/unfold-agent:none-in-this-example', cpus: 1, memoryMb: 1024, pidsLimit: 256 },
    },
    unfoldEnvironment: { [clientSecretEnv]: clientSecret, [operatorTokenEnv]: operatorToken },
    ploeg: config,
    ploegEnvironment: {
      ...env,
      PLOEG_OPERATOR_ATTRIBUTION: operator.attribution,
      PLOEG_OPERATOR_PERSON_ISSUER: operator.personTokens.issuer,
      PLOEG_OPERATOR_PERSON_AUDIENCE: operator.personTokens.audience,
      PLOEG_OPERATOR_PERSON_SUBJECT_NAMESPACE: operator.personTokens.subjectNamespace,
      PLOEG_OPERATOR_CONSUMERS: JSON.stringify(operator.consumers.map(({ tokenSecret, ...consumer }) => ({ ...consumer, tokenEnv: operatorTokenEnv }))),
      [operatorTokenEnv]: operatorToken,
    },
  };
}

const environmentFile = entries => Object.entries(entries).map(([name, value]) => `${name}='${value}'\n`).join('');

function asOwnerOf(directory) {
  const { uid, gid } = statSync(directory);
  return {
    makeDirectory(path) { mkdirSync(path, { recursive: true }); chownSync(path, uid, gid); },
    write(path, content) { writeFileSync(path, content); chownSync(path, uid, gid); },
  };
}

if (process.argv[1] === import.meta.filename) {
  const here = import.meta.dirname;
  const app = join(here, '../..');
  const out = join(here, 'settings');
  const { makeDirectory, write } = asOwnerOf(here);
  const url = process.env.UNFOLD_URL;
  const ploegContract = JSON.parse(readFileSync(join(app, 'ploeg-release.json'), 'utf8')).contract;
  const { clientSecret, settings } = await configure({ zitadel: process.env.ZITADEL_URL, unfold: url, admin: process.env.ADMIN, token: readFileSync(process.env.ZITADEL_TOKEN_FILE, 'utf8').trim(), newSecret: true });
  const containers = containerSettings({ values: exampleValues(readFileSync(join(app, 'examples/installation.yaml'), 'utf8'), { url, ...settings }), clientSecret });
  makeDirectory(out);
  write(join(out, 'installation.yaml'), toYaml(settings));
  write(join(out, 'unfold.json'), JSON.stringify(containers.unfold, null, 2));
  write(join(out, 'unfold.env'), environmentFile(containers.unfoldEnvironment));
  write(join(out, 'ploeg.yaml'), JSON.stringify(containers.ploeg, null, 2));
  write(join(out, 'ploeg.env'), environmentFile(containers.ploegEnvironment));
  write(join(out, 'ca.crt'), readFileSync(process.env.NODE_EXTRA_CA_CERTS));
  write(join(here, '.env'), `COMPOSE_PROFILES=unfold\nUNFOLD_VERSION=${process.env.UNFOLD_VERSION}\nPLOEG_VERSION=${/:([^:@]+)@/.exec(ploegContract)[1]}\n`);
  console.log('Wrote settings/ and .env. Start Unfold and Ploeg with: docker compose up --wait');
}
