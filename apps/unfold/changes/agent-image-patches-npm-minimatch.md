---
type: security
---
The agent workspace image now replaces npm's bundled minimatch 11.0.7 with 11.0.8, which fixes two medium-severity advisories.

They are GHSA-c859-jr93-m5j4 and GHSA-hqmv-qgp3-jx75. npm 12.2.3 in the image still ships the older copy. The image no longer pins brace-expansion or undici, because npm now bundles a fixed brace-expansion and no longer bundles undici.
