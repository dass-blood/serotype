---
title: Security
description: What serotype defends against and how, what FAPI 2.0 mode enforces, what is left to the application, and the limits you should know.
---

## Do not use it in production yet

No part of this has been audited. Blood 0.0.26 is pre-alpha. Its documentation calls `std.crypto` and `tls` early, unaudited and not for production, and every signature, hash and cipher here rests on them. `serotype.jose` adds code of its own where Blood has none: RSA with a private key, AES-CBC, AES key wrap, and reading PEM. RSA is blinded; see [RSA](#rsa). All of it is tested against the RFC examples and against OpenSSL. That shows it computes the right thing, not that it leaks nothing.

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
| A stolen refresh token | It is replaced on every use. Using an old one means two parties hold it, and revokes the whole family. Under FAPI 2.0 only the tokens of public clients and those bound to no key are replaced: a bound one is no use to a thief. |
| Client B using what was given to client A | Codes, refresh tokens and pushed requests are bound to their client. A client can introspect and revoke only its own tokens, unless it is registered with `introspects_all`. |
| A stolen access token | With DPoP or mutual TLS it is bound to a key. |
| DPoP proofs that are replayed or moved | The method, URL, access token hash and age are checked, and each `jti` is accepted once. `require_dpop_nonce` also makes proofs prepared in advance useless. |
| A stolen database | Codes, tokens and handles are stored as SHA-256 hashes, passwords as Argon2id. `serotype.web` stores a session under the hash of its cookie, so the session table signs nobody in either; see [Storage ports](../../development/architecture/#storage-ports). |
| Guessing a user code | Attempts per user are limited by `serotype.web`, and codes expire. |

### Pages

| Attack | Defence |
|---|---|
| Script in `state`, `client_name`, `error_description` | Everything is escaped. The pages of `serotype.web` have no script, and their Content-Security-Policy allows none. The form post page has one fixed script, allowed by its hash. |
| Clickjacking | `frame-ancestors 'none'` on every page, the form post page included. The one exception is `check_session`, which exists to be framed; it shows nothing and asks for nothing. |
| An address that leaks through `Referer` | `Referrer-Policy: no-referrer` on every page. |
| Cross-site request forgery on login, consent and logout | A token bound to the browser and the action. A logout request that does not prove where it comes from is confirmed by the user. |
| Taking over a session cookie from a sibling host | On `https` the cookies have the `__Host-` prefix. |
| Guessing passwords | 10 failures per user name in 300 seconds. An unknown name takes as long as a known one. |
| Lifting that limit by filling the table of attempts with made-up names | A full table drops what has expired, then the names with the fewest attempts. A name at its limit is never dropped. If every name is, new ones are refused. |
| Reaching into the operator's network through an address a client registered | See [Requests the provider makes](#requests-the-provider-makes). |

[Conformance](../conformance/) lists the tests that try these attacks.

## Requests the provider makes

A client chooses addresses that the provider then connects to:

| Address | When | Switch |
|---|---|---|
| `jwks_uri`, `sector_identifier_uri` | when a client registers itself | `OpOptions.fetch_documents`, off by default |
| `backchannel_logout_uri` | when a user signs out | none: `OpApp.run_outbox` delivers whatever is queued |
| the CIBA notification endpoint | when a user has decided, for ping and push | none, the same |

So `fetch_documents = false` does not mean that the provider makes no requests. As soon as `run_outbox` runs, it posts to addresses out of registrations.

Give both an `http.Client` that refuses private addresses. `http.Client.Host` does. If you build one yourself, put it over `serotype.web.GuardedLookup`:

```blood
provide { serotype.web.GuardedLookup(false), http.ClientFetch(serotype.web.guarded_policy(false)) } {
    app.run_outbox()
}
```

`GuardedLookup(false)` never answers with a loopback, private or link-local address, the metadata services of clouds among them. `GuardedLookup(true)` lets loopback through and still nothing else, which is what a provider on your own machine needs: `allow_private_ips` alone would open the whole network. `http.ClientFetch` connects to exactly the addresses the lookup returned, and there is one lookup, so a name that changes its address after the check (DNS rebinding) gains nothing.

A firewall that keeps the provider from reaching what it does not need is still worth having.

## Client certificates from a proxy

Blood's TLS server does not ask for a client certificate, so mutual TLS (RFC 8705) needs a proxy that does. The proxy verifies that the client holds the key and passes the certificate on in a header. Name that header in `OpOptions.client_cert_header`:

| Value | Header | For example |
|---|---|---|
| `.None` | none is read | the default |
| `.PemUrlEncoded("X-Client-Cert")` | PEM, percent-encoded | nginx `$ssl_client_escaped_cert`, Envoy `%DOWNSTREAM_PEER_CERT%` |
| `.DerBase64("Client-Cert")` | DER in Base64, with or without colons around it | RFC 9440, HAProxy `:%[ssl_c_der,base64]:` |

**Whoever can write this header can be any client that authenticates with a certificate.** So:

- the proxy must remove the header from every incoming request, on every route, and set its own, also when the client showed no certificate
- nothing but the proxy may reach the server's port
- for `self_signed_tls_client_auth` the proxy has to accept certificates no authority has signed, and still check that the client holds the key (nginx: `ssl_verify_client optional_no_ca`); the provider compares them with the client's registered keys

In nginx:

```nginx
proxy_set_header X-Client-Cert $ssl_client_escaped_cert;
```

This replaces a header the client sent, and removes it when there is no certificate. A request with two such headers, or with anything but one certificate in it, is refused with 400. `OpApp.handle_with_cert` is for a certificate that reaches you some other way, and reads no header.

If the proxy asks for certificates only under another name, set `Config.mtls_origin`. Discovery then lists the endpoints there as `mtls_endpoint_aliases`.

## RSA

In a private key operation no branch and no memory address depends on the key or the input. On top of that the input and the exponents are blinded, against someone who chooses inputs and measures many operations. The blinding is derived from the key and the input, so it needs no random bytes of its own. Every result is checked with the public exponent before it leaves, so a fault in the computation does not give the key away.

This was written and tested here and has not been measured by anybody else. Prefer ES256 or EdDSA where the other side allows it.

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
- Refresh tokens bound to a key are not replaced, because a lost response would then cost the user a sign-in. That is `RefreshTokenRotation.PublicOrUnboundOnly`, the default here. `.Always` is refused under this profile.

[The FAPI 2.0 guide](../../guides/fapi2/) sets up both sides.

## What is left to you

- **TLS.** Serve the provider over `https`. `allow_insecure_loopback` is for development.
- **Fresh entropy** for every call, and a clock that is right to within seconds.
- **Atomic storage.** See [Architecture](../../development/architecture/#storage-ports).
- **Replay outside the provider.** A resource server that checks DPoP proofs has to refuse a repeated `(jkt, jti)` for as long as a proof is fresh. A client keeps one `JtiReplayCache` for logout tokens while it runs. A client on several machines needs one they share.
- **`pairwise_salt` and signing keys.** Keep them like passwords, and keep the salt for good. Retire an old signing key by moving it to the second list of `KeyRing.new`, so tokens it signed still verify.
- **Rate limits** on everything `serotype.web` does not limit, such as the token endpoint.
- **An `http.Client` that refuses private addresses**, for `run_outbox` as well as for `fetch_documents`. See [above](#requests-the-provider-makes).
- **Short lives for JWT access tokens**, if you turn them on. A resource server that checks one by itself does not learn that it was revoked.

## Known limits

- Nothing here is audited or certified.
- At the provider, mutual TLS works only behind [a proxy that ends TLS](#client-certificates-from-a-proxy).
- At the client, it needs an HTTP client of your own, because Blood's `http.Client` cannot present a certificate. `serotype.web` refuses to send a request that needs one, rather than send it without.
- Session Management 1.0 needs a cookie that a script inside another site's page can read. Browsers that block third-party cookies do not allow that, and clients then hear `changed` every time. Prefer back-channel logout.
- The attempt counters and half-finished sign-ins of `serotype.web` are in the memory of one process.
- Revoking the grants of a session on logout leaves those with `offline_access`, as OpenID Connect intends.
