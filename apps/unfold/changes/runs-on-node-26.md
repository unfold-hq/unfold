---
type: security
---
Unfold's images now run Node 26, which fixes four high-severity Node vulnerabilities.

They were in HTTP/2 file responses, TLS client certificates, TLS hostname checks and PEM key parsing. Running Unfold from a checkout now needs Node 26; `mise install` sets it up.
