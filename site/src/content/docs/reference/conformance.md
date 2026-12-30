---
title: Conformance
description: How serotype is tested against the OpenID Foundation's plans, which attacks are tried, and what that does and does not show.
---

:::note
serotype is not certified. The OpenID Foundation's own suite has not been run against it. What follows are tests written for this project from the Foundation's published plans.
:::

`tests/conformance` runs the client and the provider against each other through their public API: 95 tests, and no network.

```sh
blood test -k "Basic OP"
```

## Plans

| Plan | Provider | Client |
|---|---|---|
| Basic | yes | yes |
| Implicit | yes | yes, with Hybrid |
| Hybrid | yes | yes |
| Form Post | yes | yes |
| Config | with Basic | yes |
| Dynamic | yes | yes |
| RP-Initiated, Front-Channel and Back-Channel Logout | yes | yes |
| Session Management | `session_state` and the page at `check_session_iframe` | |
| JARM | yes | yes |
| FAPI 2.0 Security Profile | yes | yes |

Many of the provider's tests name the modules of the Foundation's suite they stand for, such as `oidcc-prompt-none-logged-in`.

## Extensions

PAR, JAR, DPoP with nonces and `dpop_jkt`, mutual TLS bindings, the device flow, CIBA in all three delivery modes, introspection with plain and signed responses, JWT access tokens and revocation.

## The Foundation's suite

The demo server has the options it needs: a public address, an RSA key and two clients. [The demo guide](../../guides/demo-server/#run-the-foundations-suite-against-it) shows how to start it for each plan. Nobody has done that with this version yet, so expect to find something.

## Attacks

Each of these is a test that tries the attack and expects it to fail:

| Tokens | Protocol |
|---|---|
| `alg: none` in every spelling | using a code twice |
| a public key used as an HMAC secret | using a refresh token twice |
| `crit` that is unknown, empty or untrue | client B with everything client A got |
| other spellings of the same Base64 | open redirects |
| ECDSA signatures of zeros, of the wrong size, in DER | two ways to authenticate in one request |
| weak RSA keys | PKCE left out, weakened or guessed |
| encrypted tokens changed anywhere | DPoP proofs stolen, changed or borrowed |
| wrong padding under a wrong MAC | script in `state`, `error_description` and `client_name` |
| compression in an encrypted token | a host name that is part of a Content-Security-Policy |

## Vectors

`serotype.jose` is tested with the examples of RFC 7515 to 7520, 7638, 8037 and 3394, and with keys and signatures made by OpenSSL. `serotype.core` has the examples of PKCE and DPoP.

## What this does not show

The same people wrote the code and the tests, so a wrong reading of a specification could be in both. The Foundation's suite and other implementations would find that. Passing tests also say nothing about [timing or the soundness of the cryptography](../security/).

In all there are 484 tests in the seven packages. `blood test` runs them.
