import { KubernetesClient } from '../src/runtime/kubernetes.ts';
import { checkReach, credentialReader } from '../src/preflight-reach.ts';
import { checkCluster, preflightReport, readCluster, type PreflightValues } from '../src/preflight.ts';

const values = JSON.parse(process.env.UNFOLD_PREFLIGHT_VALUES ?? '') as PreflightValues;
const client = new KubernetesClient({});
const [facts, reached] = await Promise.all([readCluster(client, values), checkReach(values.reach, credentialReader(client))]);
const findings = [...checkCluster(values, facts), ...reached];
console.log(preflightReport(findings, values.mode));
process.exitCode = findings.some(({ status }) => status === 'FAIL') ? 1 : 0;
