{{- define "unfold-postgres.archive" -}}
{{- if not (regexMatch "^s3://[a-z0-9][a-z0-9.-]*/[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*$" .destinationPath) }}{{ fail "Set destinationPath to an S3 bucket and dedicated prefix without a trailing slash" }}{{ end -}}
{{- if and .endpointURL (not (regexMatch "^https://[a-zA-Z0-9.-]+(:[0-9]+)?/?$" .endpointURL)) }}{{ fail "Use an HTTPS object store endpoint without credentials" }}{{ end -}}
destinationPath: {{ .destinationPath | quote }}
{{- with .endpointURL }}
endpointURL: {{ . | quote }}
{{- end }}
s3Credentials:
  accessKeyId:
    name: {{ required "Set credentialsSecret to the object store Secret" .credentialsSecret | quote }}
    key: AWS_ACCESS_KEY_ID
  secretAccessKey:
    name: {{ .credentialsSecret | quote }}
    key: AWS_SECRET_ACCESS_KEY
wal:
  compression: gzip
{{- end -}}
