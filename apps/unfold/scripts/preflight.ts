import { KubernetesClient } from '../src/runtime/kubernetes.ts';
import { checkReach, credentialReader } from '../src/preflight-reach.ts';
import { checkStandIn } from '../src/preflight-stand-in.ts';
import { checkCluster, preflightReport, readCluster, type PreflightValues } from '../src/preflight.ts';

const values = JSON.parse(process.env.UNFOLD_PREFLIGHT_VALUES ?? '') as PreflightValues;
const client = new KubernetesClient({});
const [facts, reached, fenced] = await Promise.all([
  readCluster(client, values),
  checkReach(values.reach, credentialReader(client)),
  values.standIn ? checkStandIn(values.standIn, client, process.env.POD_IP ?? '') : [],
]);
const findings = [...checkCluster(values, facts), ...reached, ...fenced];
console.log(preflightReport(findings, values.mode));
process.exitCode = findings.some(({ status }) => status === 'FAIL') ? 1 : 0;
