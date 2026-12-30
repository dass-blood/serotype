---
title: Specifications
description: Every specification, algorithm, grant, response type and authentication method serotype supports, and what it leaves out.
---

"Client" is `serotype.rp`, "provider" is `serotype.op`. What is not listed is not supported.

## Specifications

| Specification | Client | Provider | Notes |
|---|---|---|---|
| OpenID Connect Core 1.0 | yes | yes | Normal claims only: no aggregated or distributed claims, no self-issued provider |
| OAuth 2.0, RFC 6749, and Bearer Tokens, RFC 6750 | yes | yes | |
| OpenID Connect Discovery 1.0, RFC 8414 | yes | yes | |
| WebFinger, RFC 7033 | yes | yes | |
| Dynamic Client Registration 1.0, RFC 7591 | yes | yes | Off by default at the provider; can require an initial access token |
| Registration management, RFC 7592 | yes | yes | Read, update, delete |
| Form Post Response Mode 1.0 | yes | yes | |
| JARM | yes | yes | Signed, or signed and encrypted |
| JAR, RFC 9101 | yes | yes | By value or inside a pushed request. The provider never fetches a `request_uri` |
| PAR, RFC 9126 | yes | yes | |
| PKCE, RFC 7636 | yes | yes | S256 only; `plain` is refused |
| DPoP, RFC 9449 | yes | yes | Server nonces, `ath`, `dpop_jkt` |
| Mutual TLS, RFC 8705 | with your own HTTP client | behind a proxy | Blood's `http.Client` cannot present a certificate, and its TLS server does not ask for one. Certificate-bound tokens, and `mtls_endpoint_aliases` in the metadata |
| Issuer Identification, RFC 9207 | yes | yes | |
| Token Introspection, RFC 7662 | yes | yes | |
| Signed introspection responses, RFC 9701 | yes | yes | The provider signs for a caller that sends `Accept: application/token-introspection+jwt`, signed with the algorithm it registered and encrypted if it registered that. The client reads both |
| JWT access tokens, RFC 9068 | as a resource server | yes | Off by default: `access_token_format = .Jwt`. `verify_jwt_access_token` in `core` and `rp` checks them |
| Token Revocation, RFC 7009 | yes | yes | |
| Device Authorization Grant, RFC 8628 | yes | yes | |
| CIBA Core 1.0 | yes | yes | Poll, ping and push. No push under FAPI 2.0, whose tokens are bound to a key |
| RP-Initiated Logout 1.0 | yes | yes | |
| Front-Channel Logout 1.0 | yes | yes | |
| Back-Channel Logout 1.0 | yes | yes | |
| Session Management 1.0 | `session_state` | yes | Off by default: `enable_session_management`. The provider then sends `session_state` and serves `check_session_iframe`. The client hands you `session_state`; the page that polls is yours |
| OAuth 2.0 for Native Apps, RFC 8252 | | yes | Loopback redirect addresses may use any port |
| OAuth 2.0 Security Best Current Practice, RFC 9700 | yes | yes | |
| FAPI 2.0 Security Profile | yes | yes | See [Security](../security/#fapi-20) |

## Response types

| `response_type` | `.Standard` | `.Strict` | `.Fapi2` |
|---|---|---|---|
| `code` | yes | yes | yes |
| `code id_token` | yes | yes | |
| `id_token` | yes | | |
| `id_token token` | yes | | |
| `code token` | yes | | |
| `code id_token token` | yes | | |
| `token` | parsed, but refused by the provider | | |

`token` alone belongs to OAuth. The response has no ID Token, so a client would learn nothing it can trust about the user, and OpenID Connect does not use it.

## Response modes

`query`, `fragment`, `form_post`, `jwt`, `query.jwt`, `fragment.jwt` and `form_post.jwt`. `query` and `query.jwt` go only with `code`: a token does not belong in a query string.

## Grants

| Grant | Client | Provider |
|---|---|---|
| `authorization_code` | yes | yes |
| `implicit` | yes | yes, under `.Standard` |
| `refresh_token` | yes | yes; see [below](#refresh-tokens) |
| `client_credentials` | yes | yes |
| `urn:ietf:params:oauth:grant-type:device_code` | yes | yes |
| `urn:openid:params:grant-type:ciba` | yes | yes |

### Refresh tokens

`refresh_token_rotation` says when using a refresh token replaces it:

| `RefreshTokenRotation` | Replaced | Default |
|---|---|---|
| `.Always` | at every use; an old one that turns up again ends the grant | under `.Standard` and `.Strict` |
| `.PublicOrUnboundOnly` | only for public clients and tokens bound to no key | under `.Fapi2`, which refuses `.Always` |
| `.Never` | never; bind the tokens of public clients to a key then (RFC 9700 §2.2.2), which the provider does not check | |

## Client authentication

| Method | Client | Provider | FAPI 2.0 |
|---|---|---|---|
| `client_secret_basic` | yes | yes | |
| `client_secret_post` | yes | yes | |
| `client_secret_jwt` | yes | yes | |
| `private_key_jwt` | yes | yes | yes |
| `tls_client_auth` | with your own HTTP client | behind a proxy | yes |
| `self_signed_tls_client_auth` | with your own HTTP client | behind a proxy | yes |
| `none` | yes | public clients, with PKCE | |

## Signatures

| `alg` | Key | `.Standard` | `.Strict` | `.Fapi2` |
|---|---|---|---|---|
| `RS256`, `RS384`, `RS512` | RSA, 2048 bits or more | yes | yes | |
| `PS256` | RSA, 2048 bits or more | yes | yes | yes |
| `PS384`, `PS512` | RSA, 2048 bits or more | yes | yes | |
| `ES256` | P-256 | yes | yes | yes |
| `ES384` | P-384 | yes | yes | |
| `EdDSA` | Ed25519 | yes | yes | yes |
| `HS256`, `HS384`, `HS512` | the client secret, at least as long as the hash | yes | | |
| `none` | | only if a caller of `serotype.jose` sets `allow_unsigned` | | |

Tokens use the compact serialization. `serotype.jose` also signs and checks detached payloads and, when asked to, unencoded ones (RFC 7797).

## Encryption

| `alg` | Recipient key |
|---|---|
| `RSA-OAEP`, `RSA-OAEP-256` | RSA |
| `ECDH-ES`, `ECDH-ES+A128KW`, `ECDH-ES+A192KW`, `ECDH-ES+A256KW` | P-256, P-384 or X25519 |
| `A128KW`, `A192KW`, `A256KW`, `dir` | symmetric |

| `enc` | |
|---|---|
| `A128GCM`, `A256GCM` | AES-GCM |
| `A128CBC-HS256`, `A192CBC-HS384`, `A256CBC-HS512` | AES-CBC with an HMAC over the ciphertext |

`zip: DEF` is refused unless the caller allows it, and then the size of the result is limited.

The provider can encrypt ID Tokens, UserInfo, JARM and signed introspection responses to a client's key, and read request objects encrypted to its own. The client is the other half of each.

## Keys

| `kty` | Curves and sizes | Generate | Read JWK | Read PEM |
|---|---|---|---|---|
| `RSA` | 2048 bits or more; private keys up to 4096 | no | yes | PKCS#8, PKCS#1 |
| `EC` | P-256, P-384 | yes | yes | PKCS#8, SEC 1 |
| `OKP` | Ed25519, X25519 | yes | yes | PKCS#8 |
| `oct` | any length the algorithm accepts | yes | yes | |

## Security profiles

`security_profile` is a field of both configurations. The provider's covers every client.

| Rule | `.Standard` | `.Strict` | `.Fapi2` |
|---|---|---|---|
| PKCE | required for public clients | always | always |
| Pushed requests | if the client asks | if the client asks | always |
| Tokens bound to a key | if the client asks | if the client asks | always, DPoP or mutual TLS |
| Client authentication | any | any but `client_secret_jwt` | `private_key_jwt` or mutual TLS |
| Symmetric signatures | yes | no | no |

## Conformance tests

`tests/conformance` follows the plans of the OpenID Foundation's suite. See [Conformance](../conformance/). The project is not certified.

## Not supported

- RSA key generation.
- P-521 and `ES512`, secp256k1 and `ES256K`, Ed448 and X448, `A192GCM`, `A128GCMKW` and `A256GCMKW`, `PBES2`, and `RSA1_5`, which is open to a padding oracle.
- JSON serialization of JWS and JWE.
- PEM files with a passphrase.
- Token exchange (RFC 8693), rich authorization requests (RFC 9396) and resource indicators (RFC 8707). The audience of JWT access tokens is a setting, not something a client asks for.
- Fetching a `request_uri` other than one from PAR, and the `registration` parameter.
- Aggregated and distributed claims, and self-issued providers.
- FAPI 1.0, FAPI 2.0 Message Signing as a profile, and HTTP message signatures.
