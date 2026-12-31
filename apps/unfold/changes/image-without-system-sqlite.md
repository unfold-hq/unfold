---
type: security
---
The Unfold image no longer carries the system SQLite library, which had two high-severity findings without a fix (CVE-2026-154739 and CVE-2026-154740).

git in the image brought it in through the LDAP and Kerberos support of its HTTP library. It now uses a build of that library that speaks only HTTP and HTTPS. Unfold itself never used that copy: its data goes through the SQLite inside Node.

From the image, git can no longer sign in to a Git host with Kerberos, and a host name with non-ASCII letters has to be written in its `xn--` form.
