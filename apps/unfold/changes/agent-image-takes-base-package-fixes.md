---
type: security
---
The agent workspace image now takes fixes for the packages of its base, such as OpenSSL and glibc, at every build.

Its upgrade step changed nothing, because the base holds each of its packages at an exact version. The image kept OpenSSL 4.0.3 and nine high-severity findings that Wolfi had fixed in 4.0.4.

npm in the image still bundles node-tar 7.5.21, which has fifteen high-severity advisories fixed only in tar 8, a version npm cannot load yet. A dated OpenVEX statement attached to the image records why they do not count, until 2 January 2027 or until npm ships tar 8.
