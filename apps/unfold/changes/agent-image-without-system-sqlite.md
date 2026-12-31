---
type: security
---
The agent image no longer carries the system SQLite library, which had two high-severity findings without a fix (CVE-2026-154739 and CVE-2026-154740).

It follows the Unfold image: git now uses an HTTP library that speaks only HTTP and HTTPS. In a session, git can no longer sign in to a Git host with Kerberos, and a host name with non-ASCII letters has to be written in its `xn--` form.
