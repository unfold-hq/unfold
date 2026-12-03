---
type: security
---
The agent workspace image now takes fixes for the packages of its base, such as OpenSSL and glibc, at every build.

Its upgrade step changed nothing, because the base holds each of its packages at an exact version. The image kept OpenSSL 4.0.3 and nine high-severity findings that Wolfi had fixed in 4.0.4.
