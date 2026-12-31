---
title: Conformance
description: How serotype is tested against the OpenID Foundation's plans, which attacks are tried, and what that does and does not show.
---

:::note
serotype is not certified, and nothing has been submitted to the OpenID Foundation for certification. There are two things here: tests written for this project from the Foundation's published plans, and [a run of the Foundation's own suite](#the-foundations-suite) on a machine of our own.
:::

`tests/conformance` runs the client and the provider against each other through their public API: 99 tests, and no network.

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

On 30 December 2026 the [conformance suite](https://gitlab.com/openid/conformance-suite), in its published container, ran on our machine against serotype 0.2.0 and 0.2.1 deployed on Netlify. Only the provider was tested, not the client. Some plans were run in part:

| Plan | Modules run | Passed | Left for a person to look at | Other |
|---|---|---|---|---|
| Config OP | all, 1 | 1 | | |
| Basic OP | all, 35 | 30 | 3 | 2 skipped by the suite |
| Form Post Basic OP | 5 | 5 | | |
| Implicit OP | 2, each for 2 response types | 4 | | |
| Hybrid OP | 4, each for 3 response types | 12 | | |
| RP-Initiated Logout OP (0.2.1) | all, 11 | 2 | 8 | 1 warning |
| FAPI 2.0 Security Profile Final | 6 | 4 | 1 | 1 not finished |

FAPI 2.0 ran with `private_key_jwt`, DPoP and PAR. In Basic, the module for `client_secret_post` ran with a client the suite had registered itself, and the others with the two of the demo.

- **Left for a person** means that the test ends on a page of the provider, such as an error or a second sign-in, and the suite wants a screenshot that somebody approves. Nobody has done that, so these are not passes.
- **Zero failures on 0.2.1:** on 0.2.0, `oidcc-rp-initiated-logout-bad-id-token-hint` failed because the 20-byte demo secret was too short for `HS256`; with 0.2.1's 33-byte secrets, all 11 RP-Initiated Logout modules completed with zero failures.
- **The warning** is `oidcc-rp-initiated-logout-no-state`. Netlify's CDN forwards the incoming request's query string onto query-less `303 Location` headers returned by Netlify Functions (even with Functions v2 native `config.path` routing); `serotype` itself returns the exact query-less `post_logout_redirect_uri`.
- **Not finished** is the test of an expired `request_uri`. Our script stopped before the suite's 60-second expiry wait finished.

The demo server has the options the suite needs: a public address, an RSA key and two clients. [The demo guide](../../guides/demo-server/#run-the-foundations-suite-against-it) shows how to start it for each plan.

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

The same people wrote the code and the tests, so a wrong reading of a specification could be in both. The Foundation's suite can find that where it has been run, and other implementations could. Passing tests also say nothing about [timing or the soundness of the cryptography](../security/).

In all there are 488 tests in the seven packages. `blood test` runs them.
