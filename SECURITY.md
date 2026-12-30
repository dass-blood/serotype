# Security

serotype is not ready to protect anything that matters. It runs on Blood 0.0.26, which is pre-alpha, and on `std.crypto` and `tls`, which their authors call unaudited and not for production. Nobody has audited serotype either. Reports are welcome all the same: finding out what is wrong is the point of this stage.

## Supported versions

Fixes go into the latest release and `main`. Older versions do not get them.

## Reporting a problem

Please do not put the details in a public issue.

Open the repository's [Security tab](https://github.com/dass-blood/serotype/security) and choose "Report a vulnerability". If that button is not there, open an issue that only says you have a security report, and a maintainer will arrange a private place for it.

Say which version and system you used, what an attacker needs to start with, and what they get. A Blood test or the list of requests helps, and so does the demo server if it shows the problem. Leave out live tokens and keys.

## What counts

These are meant to hold, and a way around one of them is a security problem:

- A token is accepted only with an algorithm the caller listed, a key that fits it, and a signature or tag that verifies. `none` is accepted only by a caller that asks for it by name.
- A code, a pushed request, a DPoP proof, a client assertion and a logout token work once. Using a code, or a refresh token that has been replaced, a second time ends every token of that sign-in.
- A code or a token given to one client, or bound to one key, is of no use to another.
- The provider sends a browser only to an address the client has registered. It compares the whole string, except that a native application on a loopback address may pick its port (RFC 8252 §7.3).
- A client accepts a response only if it belongs to the sign-in this browser began, with the provider it began it at.
- Nothing a client or a user supplies runs as script on a page of the provider.
- With `security_profile = .Fapi2`, neither side does less than the profile asks for.
- Secrets do not appear in errors, logs or debug output.

[docs/security.md](docs/security.md) says how each is done.

## What does not

- Anything that needs a storage port that is not atomic, or one that answers "no" when it means "I could not tell".
- Reusing `entropy`, or passing a `now` that is wrong. Both are the caller's to get right.
- The demo server's passwords and clients, which are public on purpose.
- The private keys in `*_tests.blood` files. They were made for the tests or come from an RFC, and are used nowhere else.
- The RSA key the demo server signs with on loopback. It is the example of RFC 7515, and the demo says so when it starts.
- Timing differences in Blood's big-integer and elliptic-curve arithmetic, and other problems in Blood, its `std` or `tls`. They belong with [Blood](https://github.com/anomalyco/blood). If one makes serotype unsafe in a way it could avoid, tell us as well.
- The limits in [docs/security.md](docs/security.md#known-limits). They are known, but a way to lift one is welcome as an ordinary issue.
