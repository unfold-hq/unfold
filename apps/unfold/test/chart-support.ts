/** The smallest chart values that render Unfold in live mode without the bundled Ploeg. */
export const minimalLiveValues = [
  'ploeg.enabled=false',
  'mode=live',
  'workspacePodRuntimeClassName=kata',
  'config.ploeg.url=http://ploeg.example',
  'config.ploeg.tokenEnv=PLOEG_OPERATOR_TOKEN',
  'config.execution.team=delivery',
];

/** Values as `helm template` arguments. */
export const setValues = (values: string[]) => values.flatMap(value => ['--set', value]);

/** {@link minimalLiveValues} as `helm template` arguments. */
export const minimalLive = setValues(minimalLiveValues);
