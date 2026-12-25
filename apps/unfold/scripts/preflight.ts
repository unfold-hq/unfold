import { KubernetesClient } from '../src/runtime/kubernetes.ts';
import { checkFences } from '../src/preflight-fences.ts';
import { checkReach, credentialReader } from '../src/preflight-reach.ts';
import { checkStandIn } from '../src/preflight-stand-in.ts';
import { checkCluster, preflightReport, readCluster, type PreflightValues } from '../src/preflight.ts';

const values = JSON.parse(process.env.UNFOLD_PREFLIGHT_VALUES ?? '') as PreflightValues;
const client = new KubernetesClient({});
const read = credentialReader(client);
const [facts, reached, fences, enforced] = await Promise.all([
  readCluster(client, values),
  checkReach(values.reach, read),
  values.fences ? checkFences(values.fences, values.reach, read) : [],
  values.standIn ? checkStandIn(values.standIn, client, process.env.POD_IP ?? '') : [],
]);
const findings = [...checkCluster(values, facts), ...reached, ...fences, ...enforced];
console.log(preflightReport(findings, values.mode));
process.exitCode = findings.some(({ status }) => status === 'FAIL') ? 1 : 0;
