---
title: Security
description: What serotype defends against and how, what FAPI 2.0 mode enforces, what is left to the application, and the limits you should know.
---

## Do not use it in production yet

No part of this has been audited. Blood 0.0.26 is pre-alpha. Its documentation calls `std.crypto` and `tls` early, unaudited and not for production, and every signature, hash and cipher here rests on them. `serotype.jose` adds code of its own where Blood has none: RSA with a private key, AES-CBC, AES key wrap, and reading PEM. It is tested against the RFC examples and against OpenSSL. That shows it computes the right thing, not that it leaks nothing.

To report a problem, see [SECURITY.md](https://github.com/dass-blood/serotype/blob/main/SECURITY.md).

## What an attacker may do

The design assumes an attacker who can

- send any request to any endpoint, and make a user's browser do so
- register as a client, if dynamic registration is on, or run a client that is registered
- run a provider that a client also uses
- read a URL a browser visited, and with it any code in it
- hold a token or a proof that was used elsewhere

It does not cover an attacker who can read the memory of the process, change its database, or break TLS. Random bytes and the time come from the caller and are trusted.

## Attacks and defences

### Tokens

| Attack | Defence |
|---|---|
| `alg: none` | Not in any default list. `serotype.jose` accepts it only from a caller that sets `allow_unsigned`; `rp` and `op` never do. |
| Algorithm confusion, such as a public RSA key used as an HMAC secret | The caller lists the algorithms. A key works only with those of its type, and with `use`, `key_ops` and `alg` if it has them. |
| One kind of token passed off as another | `typ` is checked where a specification sets it: DPoP proofs and logout tokens. Logout tokens must have `events` and must not have a `nonce`. |
| Key injection through `jwk`, `jku` or `x5u` headers | Ignored. Keys come from the caller. The `jwk` of a DPoP proof is the exception, and is only trusted to be the key the token is bound to. |
| Unknown `crit` | Refused. |
| Two readings of one token: repeated JSON members, loose Base64, padding | Refused before anything is verified. |
| Padding oracles | AES-CBC checks its MAC before it decrypts. Every failure to decrypt is the same `DecryptionFailed`, and an RSA-OAEP key that does not decode is replaced by a made-up one, so that only the MAC can fail. `RSA1_5` is not supported. |
| Compression bombs | `zip` is off unless allowed, and its output is limited. |
| Weak keys | RSA below 2048 bits and HMAC secrets shorter than the hash are refused, however they are loaded. |

### The authorization endpoint

| Attack | Defence |
|---|---|
| Open redirect | Until the client and its `redirect_uri` have been checked, an error is a page, not a redirect. The address must equal a registered one, except for the port of a native application on a loopback address. |
| Cross-site request forgery on the client | `state` is bound to the transaction in the browser's session. |
| Code injection | PKCE with S256 and the `nonce`. Public clients cannot leave PKCE out. |
| PKCE downgrade | `plain` is refused. A `code_verifier` for a code that had no challenge is refused, and so is the reverse. |
| Mix-up of two providers | The client checks `iss` in the response (RFC 9207) and requires it from a provider that says it sends it. Each transaction belongs to one issuer. |
| Changing a request in the browser | PAR and signed request objects. |
| Parameters given twice | Refused. |

### Codes and tokens

| Attack | Defence |
|---|---|
| Using a code twice | It works once, decided by one atomic step of the store. A second use revokes every token of that sign-in. |
| A stolen refresh token | It is replaced on every use. Using an old one means two parties hold it, and revokes the whole family. |
| Client B using what was given to client A | Codes, refresh tokens and pushed requests are bound to their client. A client can introspect and revoke only its own tokens, unless it is registered with `introspects_all`. |
| A stolen access token | With DPoP or mutual TLS it is bound to a key. |
| DPoP proofs that are replayed or moved | The method, URL, access token hash and age are checked, and each `jti` is accepted once. `require_dpop_nonce` also makes proofs prepared in advance useless. |
| A stolen database | Codes, tokens and handles are stored as SHA-256 hashes, passwords as Argon2id. Session identifiers are not hashed; see [Storage ports](../../development/architecture/#storage-ports). |
| Guessing a user code | Attempts per user are limited by `serotype.web`, and codes expire. |

### Pages

| Attack | Defence |
|---|---|
| Script in `state`, `client_name`, `error_description` | Everything is escaped. The pages of `serotype.web` have no script, and their Content-Security-Policy allows none. The form post page has one fixed script, allowed by its hash. |
| Clickjacking | `frame-ancestors 'none'`. |
| Cross-site request forgery on login, consent and logout | A token bound to the browser and the action. A logout request that does not prove where it comes from is confirmed by the user. |
| Taking over a session cookie from a sibling host | On `https` the cookies have the `__Host-` prefix. |
| Guessing passwords | 10 failures per user name in 300 seconds. An unknown name takes as long as a known one. |
| Reaching into the operator's network through a client's `jwks_uri` | Not fetched unless `fetch_documents` is on. |

[Conformance](../conformance/) lists the tests that try these attacks.

## FAPI 2.0

`security_profile = .Fapi2` turns the rules of the FAPI 2.0 Security Profile into requirements. The provider's configuration covers all its clients.

- The authorization code flow only, and every request is pushed.
- PKCE with S256, always.
- Clients authenticate with `private_key_jwt` or mutual TLS. An assertion has one audience, the issuer.
- Access tokens are bound to a DPoP key or a client certificate. A bearer token is neither given nor accepted.
- Signatures use PS256, ES256 or EdDSA.
- The response carries `iss`.

Discovery then offers nothing weaker. Two points are yours:

- Set `require_dpop_nonce = true` if proofs prepared in advance are a concern. The profile leaves it to you.
- **Refresh tokens still rotate.** The profile says a provider should not do that to clients whose tokens are bound, because a lost response then costs the user a sign-in. There is no option for it yet.

[The FAPI 2.0 guide](../../guides/fapi2/) sets up both sides.

## What is left to you

- **TLS.** Serve the provider over `https`. `allow_insecure_loopback` is for development.
- **Fresh entropy** for every call, and a clock that is right to within seconds.
- **Atomic storage.** See [Architecture](../../development/architecture/#storage-ports).
- **Replay outside the provider.** A resource server that checks DPoP proofs has to refuse a repeated `(jkt, jti)` for as long as a proof is fresh. A client keeps one `JtiReplayCache` for logout tokens while it runs. A client on several machines needs one they share.
- **`pairwise_salt` and signing keys.** Keep them like passwords, and keep the salt for good. Retire an old signing key by moving it to the second list of `KeyRing.new`, so tokens it signed still verify.
- **Rate limits** on everything `serotype.web` does not limit, such as the token endpoint.
- **An `http.Client` that refuses private addresses**, if you turn on `fetch_documents`.

## Known limits

- Nothing here is audited or certified.
- At the provider, mutual TLS works only behind a proxy that ends TLS. The proxy has to verify that the client holds the key and pass the certificate on in a way clients cannot forge. Your server then calls `OpApp.handle_with_cert`.
- At the client, it needs an HTTP client of your own, because Blood's `http.Client` cannot present a certificate. `serotype.web` refuses to send a request that needs one, rather than send it without.
- The session store holds the values of live session cookies.
- Refresh token rotation cannot be turned off.
- Access tokens are opaque, so a resource server has to ask the provider about each.
- The attempt counters and half-finished sign-ins of `serotype.web` are in the memory of one process.
- Revoking the grants of a session on logout leaves those with `offline_access`, as OpenID Connect intends.
