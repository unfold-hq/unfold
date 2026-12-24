import { KubernetesClient } from '../src/runtime/kubernetes.ts';
import { checkCluster, preflightReport, readCluster, type PreflightValues } from '../src/preflight.ts';

const values = JSON.parse(process.env.UNFOLD_PREFLIGHT_VALUES ?? '') as PreflightValues;
const findings = checkCluster(values, await readCluster(new KubernetesClient({}), values));
console.log(preflightReport(findings, values.mode));
process.exitCode = findings.some(({ status }) => status === 'FAIL') ? 1 : 0;
