{{- define "unfold.ploegRuntimeClasses" -}}
{{- $ploeg := default (dict) .Values.ploeg -}}
{{- $classes := list -}}
{{- range $path, $name := fromJson (include "unfold.leaves" (list "ploeg" (pick $ploeg "executor" "security"))) -}}
{{- if and $name (regexMatch "(\\.runtimeClassName|\\.runtimeClassNames\\[\\d+\\])$" $path) -}}{{- $classes = append $classes (dict "value" $path "name" $name) -}}{{- end -}}
{{- end -}}
{{- toJson $classes -}}
{{- end -}}

{{- define "unfold.ploegExecutorTypes" -}}
{{- $executor := default (dict) (get (default (dict) .Values.ploeg) "executor") -}}
{{- $types := list -}}
{{- if get $executor "enabled" -}}
{{- $shared := default "keda" (get $executor "type") -}}
{{- range (default (list (dict)) (get $executor "teams")) -}}{{- $types = append $types (default $shared (get . "executorType")) -}}{{- end -}}
{{- end -}}
{{- toJson ($types | uniq) -}}
{{- end -}}

{{- define "unfold.ploegNodeArchitectures" -}}
{{- $ploeg := default (dict) .Values.ploeg -}}
{{- $executor := default (dict) (get $ploeg "executor") -}}
{{- $placements := list (dict "value" "ploeg.nodeSelector" "architecture" (default "" (get (default (dict) (get $ploeg "nodeSelector")) "kubernetes.io/arch"))) -}}
{{- if get $executor "enabled" -}}{{- $placements = append $placements (dict "value" "ploeg.executor.nodeSelector" "architecture" (default "" (get (default (dict) (get $executor "nodeSelector")) "kubernetes.io/arch"))) -}}{{- end -}}
{{- toJson $placements -}}
{{- end -}}

{{- define "unfold.ploegAdmissionPolicy" -}}
{{- $ploeg := default (dict) .Values.ploeg -}}
{{- $enabled := get (default (dict) (get (default (dict) (get $ploeg "security")) "workerAdmission")) "enabled" -}}
{{- if not (kindIs "bool" $enabled) -}}{{- $enabled = eq (default "P1" (get $ploeg "supportProfile")) "P1" -}}{{- end -}}
{{- if and (get $ploeg "enabled") $enabled -}}
{{- printf "%s-%s-agent-security" (include "unfold.ploegFullname" .) .Release.Namespace | trunc 253 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "unfold.preflightValues" -}}
{{- $picked := pick .Values "mode" "storage" "workspaceNamespace" "createWorkspaceNamespace" "workspaceStorageClass" "workspaceProvisioner" "workspacePodRuntimeClassName" "workspaceRuntimeClassName" "workspaceAllowUnsandboxed" -}}
{{- $verifier := .Values.delivery.verifier -}}
{{- $ploeg := default (dict) .Values.ploeg -}}
{{- $monitoring := default (dict) (get $ploeg "monitoring") -}}
{{- $_ := set $picked "releaseNamespace" .Release.Namespace -}}
{{- $_ := set $picked "clusterRights" .Values.preflight.clusterRights -}}
{{- $_ := set $picked "ingress" (pick .Values.ingress "enabled" "className" "host") -}}
{{- $_ := set $picked "delivery" (dict "enabled" .Values.delivery.enabled "runtimeClassName" $verifier.runtimeClassName "namespace" $verifier.namespace "createNamespace" $verifier.createNamespace) -}}
{{- $_ := set $picked "externalSecrets" (dict "enabled" .Values.externalSecrets.enabled) -}}
{{- $_ := set $picked "ploeg" (dict "enabled" (get $ploeg "enabled") "namesConsumers" (or (not (empty (get (default (dict) (get $ploeg "operator")) "consumers"))) (hasKey (default (dict) (get $ploeg "env")) "PLOEG_OPERATOR_CONSUMERS")) "executorTypes" (fromJsonArray (include "unfold.ploegExecutorTypes" .)) "runtimeClasses" (fromJsonArray (include "unfold.ploegRuntimeClasses" .)) "nodeArchitectures" (fromJsonArray (include "unfold.ploegNodeArchitectures" .)) "admissionPolicy" (include "unfold.ploegAdmissionPolicy" .) "monitoring" (dict "serviceMonitor" (default false (get (default (dict) (get $monitoring "serviceMonitor")) "enabled")) "prometheusRule" (default false (get (default (dict) (get $monitoring "prometheusRule")) "enabled")))) -}}
{{- $_ := set $picked "secrets" (fromJsonArray (include "unfold.preflightSecrets" .)) -}}
{{- $_ := set $picked "reach" (fromJson (include "unfold.preflightReach" .)) -}}
{{- if eq .Values.mode "live" -}}
{{- $_ := set $picked "standIn" (fromJson (include "unfold.preflightStandIn" .)) -}}
{{- $_ := set $picked "fences" (fromJson (include "unfold.preflightFences" .)) -}}
{{- end -}}
{{- $_ := set $picked "missingLiveSettings" (fromJsonArray (include "unfold.missingLiveSettings" .)) -}}
{{- $_ := set $picked "operatorTokenEnv" (get (default (dict) .Values.config.ploeg) "tokenEnv") -}}
{{- $_ := set $picked "passwordSignIn" (and .Values.auth.localLogin (not (hasKey (default (dict) .Values.config.auth) "oidc")) (not (has "UNFOLD_ADMIN_PASSWORD" (fromJsonArray (include "unfold.extraEnvNames" .))))) -}}
{{- toJson $picked -}}
{{- end -}}

{{- define "unfold.leaves" -}}
{{- $path := index . 0 -}}
{{- $node := index . 1 -}}
{{- $leaves := dict -}}
{{- if kindIs "map" $node -}}
{{- if ne (toString (get $node "enabled")) "false" -}}
{{- range $key, $child := $node -}}{{- $leaves = merge $leaves (fromJson (include "unfold.leaves" (list (printf "%s.%s" $path $key) $child))) -}}{{- end -}}
{{- end -}}
{{- else if kindIs "slice" $node -}}
{{- range $index, $child := $node -}}{{- $leaves = merge $leaves (fromJson (include "unfold.leaves" (list (printf "%s[%d]" $path $index) $child))) -}}{{- end -}}
{{- else if not (kindIs "invalid" $node) -}}
{{- $_ := set $leaves $path $node -}}
{{- end -}}
{{- toJson $leaves -}}
{{- end -}}

{{- define "unfold.secretReferences" -}}
{{- $namespace := index . 0 -}}
{{- $leaves := fromJson (include "unfold.leaves" (list (index . 1) (index . 2))) -}}
{{- $references := list -}}
{{- range $path, $name := $leaves -}}
{{- if and $name (not (get $leaves (printf "%s.optional" (trimSuffix ".name" $path)))) (regexMatch "[sS]ecrets?(KeyRef|Ref)?(\\[\\d+\\])?\\.name$" $path) -}}
{{- $holder := trimSuffix ".name" $path -}}
{{- $reference := dict "value" $holder "namespace" $namespace "name" $name -}}
{{- with coalesce (get $leaves (printf "%s.key" $holder)) (get $leaves (printf "%s.registryKey" $holder)) -}}{{- $_ := set $reference "key" . -}}{{- end -}}
{{- $references = append $references $reference -}}
{{- end -}}
{{- end -}}
{{- toJson $references -}}
{{- end -}}

{{- define "unfold.ploegSecretDefaults" -}}
database:
  existingSecret: {key: uri}
executor:
  litellm:
    masterKeySecret: {name: agent-litellm-master, key: LITELLM_MASTER_KEY}
  workerAuth:
    signingKeySecret: {name: ploeg-worker-signing, key: key}
    bootstrapSecret: {name: ploeg-worker-bootstrap, registryKey: registry.json}
  forgejo:
    tokenSecret: {name: agent-builder-token, key: FORGEJO_TOKEN}
  gitlab:
    tokenSecret: {name: agent-builder-token, key: GITLAB_TOKEN}
  github:
    tokenSecret: {name: agent-builder-token, key: GITHUB_TOKEN}
  scaler:
    passwordSecret: {name: ploeg-scaler, key: password}
{{- end -}}

{{- define "unfold.ploegInUse" -}}
{{- $ploeg := merge (omit (deepCopy (default (dict) .Values.ploeg)) "config") (fromYaml (include "unfold.ploegSecretDefaults" .)) -}}
{{- $executor := $ploeg.executor -}}
{{- $workersReadHere := and (get $executor "enabled") (eq (default .Release.Namespace (get $executor "namespace")) .Release.Namespace) -}}
{{- $usesGithubApp := get (default (dict) (get (default (dict) (get $ploeg "tracker")) "github")) "appId" -}}
{{- if and $usesGithubApp (not $workersReadHere) -}}{{- $_ := unset $executor.github "tokenSecret" -}}{{- end -}}
{{- if eq (toString (get $executor.workerAuth "hmacCapability")) "off" -}}{{- $_ := unset $executor.workerAuth "signingKeySecret" -}}{{- end -}}
{{- $unused := list "enabled" -}}
{{- if not $workersReadHere -}}{{- $unused = concat $unused (list "teams" "scaler") -}}{{- end -}}
{{- if eq (toString (get $executor "type")) "cronjob" -}}{{- $unused = append $unused "scaler" -}}{{- end -}}
{{- if not (get $executor.litellm "adminUrl") -}}{{- $unused = append $unused "litellm" -}}{{- end -}}
{{- if ne (default "managed" (get $executor.workerAuth "mode")) "managed" -}}{{- $unused = append $unused "workerAuth" -}}{{- end -}}
{{- range $name := list "forgejo" "gitlab" "github" -}}
{{- $forge := get $executor $name -}}
{{- if not $workersReadHere -}}{{- $_ := unset $forge "readTokenSecret" -}}{{- end -}}
{{- if not (or (get $forge "url") (get $forge "publicUrl")) -}}{{- $unused = append $unused $name -}}{{- end -}}
{{- end -}}
{{- range $unused -}}{{- $_ := unset $executor . -}}{{- end -}}
{{- toJson $ploeg -}}
{{- end -}}

{{- define "unfold.ploegSecrets" -}}
{{- $ploeg := fromJson (include "unfold.ploegInUse" .) -}}
{{- $executor := $ploeg.executor -}}
{{- $references := fromJsonArray (include "unfold.secretReferences" (list .Release.Namespace "ploeg" $ploeg)) -}}
{{- $bootstrap := get (default (dict) (get $executor "workerAuth")) "bootstrapSecret" -}}
{{- if $bootstrap -}}
{{- range $index, $team := (default (list) (get $executor "teams")) -}}
{{- $roles := list -}}
{{- range (default (list) (get $team "plan")) -}}{{- range .roles -}}{{- $roles = append $roles .name -}}{{- end -}}{{- end -}}
{{- range (default (list "default") ($roles | uniq)) -}}
{{- $references = append $references (dict "value" (printf "ploeg.executor.teams[%d]" $index) "namespace" $.Release.Namespace "name" $bootstrap.name "key" (printf "%s--%s" $team.name .)) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- toJson $references -}}
{{- end -}}

{{- define "unfold.extraEnvNames" -}}
{{- $names := list -}}
{{- range (default (list) .Values.extraEnv) -}}{{- $names = append $names .name -}}{{- end -}}
{{- toJson $names -}}
{{- end -}}

{{- define "unfold.credentialSecrets" -}}
{{- $v := .Values -}}
{{- $refs := default (dict) $v.credentialRefs -}}
{{- $external := fromJson (include "unfold.externalCredentials" .) -}}
{{- $envs := dict -}}
{{- range $path, $env := fromJson (include "unfold.leaves" (list "config" (default (dict) $v.config))) -}}
{{- if and (hasSuffix "Env" $path) (kindIs "string" $env) $env -}}{{- $_ := set $envs $env $path -}}{{- end -}}
{{- end -}}
{{- if $v.delivery.enabled -}}
{{- $_ := set $envs $v.delivery.verifierTokenEnv "delivery.verifierTokenEnv" -}}
{{- if and $v.delivery.publisher.enabled (not $v.delivery.publisher.existingSecret) -}}{{- $_ := set $envs $v.delivery.publisher.tokenEnv "delivery.publisher.tokenEnv" -}}{{- end -}}
{{- end -}}
{{- if and $v.decider.enabled (not $v.decider.existingSecret) -}}{{- $_ := set $envs $v.decider.keyEnv "decider.keyEnv" -}}{{- end -}}
{{- if get (default (dict) (get (default (dict) $v.config) "backup")) "url" -}}{{- range $env := list "UNFOLD_BACKUP_ACCESS_KEY_ID" "UNFOLD_BACKUP_SECRET_ACCESS_KEY" -}}{{- $_ := set $envs $env "config.backup.url" -}}{{- end -}}{{- end -}}
{{- $references := list (dict "value" "credentialsSecret" "namespace" .Release.Namespace "name" $v.credentialsSecret) -}}
{{- $elsewhere := concat (keys $refs) (keys $external) (fromJsonArray (include "unfold.extraEnvNames" .)) -}}
{{- range $env, $path := set $envs "UNFOLD_ADMIN_PASSWORD" "auth.localLogin" -}}
{{- if not (has $env $elsewhere) -}}
{{- $reference := dict "value" $path "namespace" $.Release.Namespace "name" $v.credentialsSecret "key" $env "env" $env -}}
{{- if eq $env "UNFOLD_ADMIN_PASSWORD" -}}{{- $_ := set $reference "optional" true -}}{{- end -}}
{{- $references = append $references $reference -}}
{{- end -}}
{{- end -}}
{{- range $env, $ref := $refs -}}{{- $references = append $references (dict "value" (printf "credentialRefs.%s" $env) "namespace" $.Release.Namespace "name" $ref.name "key" $ref.key "env" $env) -}}{{- end -}}
{{- toJson $references -}}
{{- end -}}

{{- define "unfold.preflightSecrets" -}}
{{- $v := .Values -}}
{{- $here := .Release.Namespace -}}
{{- $references := list -}}
{{- if eq $v.mode "live" -}}{{- $references = fromJsonArray (include "unfold.credentialSecrets" .) -}}{{- end -}}
{{- if $v.storeKey.existingSecret -}}{{- $references = append $references (dict "value" "storeKey.existingSecret" "namespace" $here "name" $v.storeKey.existingSecret "key" $v.storeKey.secretKey) -}}{{- end -}}
{{- if $v.errorReports.sentry.existingSecret -}}{{- $references = append $references (dict "value" "errorReports.sentry.existingSecret" "namespace" $here "name" $v.errorReports.sentry.existingSecret "key" $v.errorReports.sentry.secretKey) -}}{{- end -}}
{{- if and $v.delivery.enabled $v.delivery.publisher.enabled $v.delivery.publisher.existingSecret -}}{{- $references = append $references (dict "value" "delivery.publisher.existingSecret" "namespace" $here "name" $v.delivery.publisher.existingSecret "key" $v.delivery.publisher.secretKey) -}}{{- end -}}
{{- if and $v.decider.enabled $v.decider.existingSecret -}}{{- $references = append $references (dict "value" "decider.existingSecret" "namespace" $here "name" $v.decider.existingSecret "key" $v.decider.secretKey) -}}{{- end -}}
{{- if and $v.ingress.enabled $v.ingress.tlsSecret -}}{{- $references = append $references (dict "value" "ingress.tlsSecret" "namespace" $here "name" $v.ingress.tlsSecret "key" "tls.crt" "optional" true) -}}{{- end -}}
{{- if $v.workspaceGitSecretName -}}{{- range $key := list "username" "password" -}}{{- $references = append $references (dict "value" "workspaceGitSecretName" "namespace" $v.workspaceNamespace "name" $v.workspaceGitSecretName "key" $key) -}}{{- end -}}{{- end -}}
{{- range $value := list "workspaceAgentSecrets" "workspaceImagePullSecrets" -}}{{- range $name := get $v $value -}}{{- $references = append $references (dict "value" $value "namespace" $v.workspaceNamespace "name" $name) -}}{{- end -}}{{- end -}}
{{- $references = concat $references (fromJsonArray (include "unfold.secretReferences" (list $here "extraEnv" $v.extraEnv))) -}}
{{- $references = concat $references (fromJsonArray (include "unfold.secretReferences" (list $here "imagePullSecrets" $v.imagePullSecrets))) -}}
{{- if get (default (dict) $v.ploeg) "enabled" -}}{{- $references = concat $references (fromJsonArray (include "unfold.ploegSecrets" .)) -}}{{- end -}}
{{- toJson (default (list) $references) -}}
{{- end -}}

{{- define "unfold.preflightModels" -}}
{{- $executor := omit (default (dict) (get (default (dict) .Values.ploeg) "executor")) "enabled" -}}
{{- if not (get (default (dict) (get .Values.ploeg "executor")) "enabled") -}}{{- $executor = omit $executor "teams" -}}{{- end -}}
{{- $models := list -}}
{{- range $path, $model := merge (fromJson (include "unfold.leaves" (list "config.models" .Values.config.models))) (fromJson (include "unfold.leaves" (list "ploeg.executor" $executor))) -}}
{{- if and $model (regexMatch "(^config\\.models\\[\\d+\\]\\.modelId|(teams|roles|additionalLLMPolicies)\\[\\d+\\]\\.(model|models\\[\\d+\\]))$" $path) -}}{{- $models = append $models (dict "value" $path "alias" (regexReplaceAll "^.*/" $model "")) -}}{{- end -}}
{{- end -}}
{{- toJson $models -}}
{{- end -}}

{{- define "unfold.connectedForges" -}}
{{- $connections := default (dict) (get (default (dict) (get (default (dict) .Values.ploeg) "config")) "connections") -}}
{{- $forges := list -}}
{{- if get $connections "enabled" -}}
{{- range $name, $instance := default (dict) (get $connections "instances") -}}
{{- if and (get $instance "url") (has (get $instance "kind") (list "forgejo" "gitlab" "github")) -}}{{- $forges = append $forges (dict "value" (printf "ploeg.config.connections.instances.%s.url" $name) "kind" $instance.kind "url" (trimSuffix "/" $instance.url)) -}}{{- end -}}
{{- end -}}
{{- end -}}
{{- toJson $forges -}}
{{- end -}}

{{- define "unfold.preflightFences" -}}
{{- $v := .Values -}}
{{- $here := .Release.Namespace -}}
{{- $connected := list -}}
{{- $fences := dict "namespace" $here "workspaceNamespace" $v.workspaceNamespace "workspaceEgress" (default (list) $v.workspaceEgress) -}}
{{- $ploeg := default (dict) $v.ploeg -}}
{{- if get $ploeg "enabled" -}}
{{- range fromJsonArray (include "unfold.connectedForges" .) -}}{{- $connected = append $connected .url -}}{{- end -}}
{{- $policy := default (dict) (get $ploeg "networkPolicy") -}}
{{- if ne (toString (get $policy "enabled")) "false" -}}
{{- $executor := default (dict) (get $ploeg "executor") -}}
{{- $gateway := default (dict) (get $executor "credentialGateway") -}}
{{- $behindGateway := and (get $executor "enabled") (get $gateway "enabled") -}}
{{- $workerEgress := ternary (get (default (dict) (get $gateway "mcp")) "egress") (get (default (dict) (get $policy "worker")) "extraEgress") (not (not $behindGateway)) -}}
{{- $urls := list -}}
{{- range $kind := list "forgejo" "gitlab" "github" -}}{{- with get (default (dict) (get $executor $kind)) "url" -}}{{- $urls = append $urls . -}}{{- end -}}{{- end -}}
{{- $storesInKubernetes := eq (toString (get (default (dict) (get $ploeg "secretStore")) "type")) "kubernetes" -}}
{{- $passed := dict "policy" (pick $policy "privateCidrs" "database" "gateway" "forge" "runtimeForgeUrls" "kubernetesApi" "ploegd") "workerNamespace" (default $here (get $executor "namespace")) "workerEgress" (default (list) $workerEgress) "forgeUrls" $urls "callsKubernetes" (or $storesInKubernetes (not (not $behindGateway))) -}}
{{- $person := default (dict) (get (default (dict) (get $ploeg "operator")) "personTokens") -}}
{{- with coalesce (get $person "jwksUrl") (get $person "issuer") -}}{{- $_ := set $passed "personKeysUrl" . -}}{{- end -}}
{{- $_ := set $fences "ploeg" $passed -}}
{{- end -}}
{{- end -}}
{{- $_ := set $fences "connectedForgeUrls" $connected -}}
{{- toJson $fences -}}
{{- end -}}

{{- define "unfold.preflightReach" -}}
{{- $v := .Values -}}
{{- $config := default (dict) $v.config -}}
{{- $reach := dict "models" (list) "issuers" (list) "forges" (list) "repositories" (list) "gitRewrites" (default (list) $v.workspaceGitRewrites) -}}
{{- if eq $v.mode "live" -}}
{{- $issuers := list -}}
{{- with get (default (dict) (get (default (dict) $config.auth) "oidc")) "issuer" -}}{{- $issuers = append $issuers (dict "value" "config.auth.oidc.issuer" "url" .) -}}{{- end -}}
{{- $_ := set $reach "models" (fromJsonArray (include "unfold.preflightModels" .)) -}}
{{- with get (default (dict) $config.litellm) "baseUrl" -}}{{- $_ := set $reach "inferenceUrl" . -}}{{- end -}}
{{- $repositories := list -}}
{{- range (default (list) $config.repositories) -}}{{- $repositories = append $repositories (pick . "id" "url" "baseBranch") -}}{{- end -}}
{{- $_ := set $reach "repositories" $repositories -}}
{{- if $v.workspaceGitSecretName -}}{{- $_ := set $reach "repositoryCredential" (dict "namespace" $v.workspaceNamespace "name" $v.workspaceGitSecretName) -}}{{- end -}}
{{- if get (default (dict) $v.ploeg) "enabled" -}}
{{- $ploeg := fromJson (include "unfold.ploegInUse" .) -}}
{{- $here := .Release.Namespace -}}
{{- with get (default (dict) (get (default (dict) (get $ploeg "operator")) "personTokens")) "issuer" -}}{{- $issuers = append $issuers (dict "value" "ploeg.operator.personTokens.issuer" "url" .) -}}{{- end -}}
{{- with get $ploeg.executor "litellm" -}}{{- $_ := set $reach "gateway" (dict "url" .adminUrl "key" (dict "namespace" $here "name" .masterKeySecret.name "key" .masterKeySecret.key)) -}}{{- end -}}
{{- with $ploeg.database.existingSecret -}}{{- if .name -}}{{- $_ := set $reach "database" (dict "namespace" $here "name" .name "key" .key) -}}{{- end -}}{{- end -}}
{{- $workers := default (dict) (get .Values.ploeg "executor") -}}
{{- if and (get $workers "enabled") (ne (toString (get $workers "type")) "cronjob") -}}
{{- with get $workers "scaler" -}}{{- if .host -}}{{- $_ := set $reach "scaler" (dict "host" .host "port" (toString (default "5432" .port)) "dbName" (default "app" .dbName)) -}}{{- end -}}{{- end -}}
{{- end -}}
{{- $forges := list -}}
{{- range $kind := list "forgejo" "gitlab" "github" -}}
{{- with get $ploeg.executor $kind -}}
{{- $field := ternary "publicUrl" "url" (not (empty (get . "publicUrl"))) -}}
{{- $forge := dict "value" (printf "ploeg.executor.%s.%s" $kind $field) "kind" $kind "url" (get . $field) -}}
{{- with get . "tokenSecret" -}}{{- $_ := set $forge "token" (dict "namespace" $here "name" .name "key" .key) -}}{{- end -}}
{{- $forges = append $forges $forge -}}
{{- end -}}
{{- end -}}
{{- $_ := set $reach "forges" (concat $forges (fromJsonArray (include "unfold.connectedForges" .))) -}}
{{- end -}}
{{- $_ := set $reach "issuers" $issuers -}}
{{- end -}}
{{- toJson $reach -}}
{{- end -}}

{{- define "unfold.preflightName" -}}
{{- printf "%s-check" (include "unfold.name" .) -}}
{{- end -}}

{{- define "unfold.preflightStandIn" -}}
{{- $standIn := dict "namespace" .Release.Namespace "name" (printf "%s-workspace-%d" (include "unfold.preflightName" .) (int .Release.Revision)) -}}
{{- $class := get .Values (include "unfold.workspaceRuntimeClassValue" .) -}}
{{- if and $class (or (not .Values.preflight.clusterRights) (lookup "node.k8s.io/v1" "RuntimeClass" "" $class)) -}}{{- $_ := set $standIn "runtimeClassName" $class -}}{{- end -}}
{{- toJson $standIn -}}
{{- end -}}

{{- define "unfold.preflightPod" -}}
{{- with .Values.imagePullSecrets }}
imagePullSecrets: {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .Values.nodeSelector }}
nodeSelector: {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .Values.tolerations }}
tolerations: {{- toYaml . | nindent 2 }}
{{- end }}
enableServiceLinks: false
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  runAsGroup: 1000
  seccompProfile:
    type: RuntimeDefault
{{- end -}}

{{- define "unfold.preflightContainer" -}}
image: {{ include "unfold.image" . | quote }}
imagePullPolicy: {{ .Values.image.pullPolicy }}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: [ALL]
resources: {{- toYaml .Values.tests.resources | nindent 2 }}
{{- end -}}
