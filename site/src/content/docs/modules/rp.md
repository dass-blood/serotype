---
title: serotype.rp
description: The client side of OpenID Connect as pairs of functions, one to build a request and one to check the response.
---

The Relying Party. Every exchange is a pair: a function that builds the request, and one that checks the response. You send what the first returns and give the answer to the second. [`serotype.web`](../web/) has the pairs joined with Blood's `http.Client`, and the [guide](../../guides/relying-party/) uses those.

## The pairs

| Step | Build | Check |
|---|---|---|
| WebFinger | `build_webfinger_request` | `accept_webfinger_response` |
| Discovery | `build_discovery_request` | `accept_discovery_response` |
| Keys | `build_jwks_request` | `JwksCache.accept_response` |
| Registration | `build_registration_request` | `accept_registration_response` |
| Authorization | `build_authorization_request` | `verify_authorization_callback` |
| Token exchange | `build_token_exchange_request` | `verify_token_response` |
| Refresh | `build_refresh_token_request` | `verify_refresh_token_response` |
| UserInfo | `build_userinfo_request` | `verify_userinfo_response` |
| Introspection | `build_introspection_request` | `accept_introspection_response` |
| Signed introspection | `build_signed_introspection_request` | `verify_signed_introspection_response` |
| JWT access token at an API | | `verify_jwt_access_token` |
| Revocation | `build_revocation_request` | `accept_revocation_response` |
| Device flow | `build_device_authorization_request`, `build_device_token_request` | `accept_device_authorization_response`, `verify_device_token_response` |
| CIBA | `build_ciba_request` | `accept_ciba_response` |
| Logout | `build_logout_url` | `verify_frontchannel_logout`, `verify_backchannel_logout` |

The [quick start](../../quickstart/) uses most of them.

## Configuration

`Config.new(client_id, redirect_uri, map_key)` starts with the safe choices. The fields you are most likely to set:

| Field | Default | |
|---|---|---|
| `client_secret` | none | |
| `auth_method` | `.ClientSecretBasic` | |
| `client_signing_key` | none | for `private_key_jwt` and request objects |
| `client_decryption_keys` | empty | for encrypted ID Tokens, UserInfo and JARM |
| `dpop_key` | none | binds every token to this key; a bearer token is then refused |
| `security_profile` | `.Standard` | `.Strict` or `.Fapi2` |
| `allowed_id_token_algs` | all asymmetric ones | set it to what you registered |
| `default_scopes` | `openid` | |
| `use_pkce` | `true` | |
| `use_par`, `use_jar` | `false` | a profile or the provider can still require them |
| `clock_skew_secs` | `60` | |
| `allow_insecure_loopback` | `false` | takes `http://127.0.0.1` in development |

`config.validate()` says what contradicts itself.

## The transaction

`build_authorization_request` returns a plan and an `AuthTransaction`. The plan is `.Redirect(url)`, or `.Push(request)` when the request goes through PAR first; `finish_par_response` turns the answer to that into the URL.

The transaction holds the state, nonce and PKCE verifier. Keep it on the server, in the session of that browser, and delete it when the response arrives. It is good for one.

## Keys that change

`JwksCache` keeps the provider's keys. When a token names a key it does not have, `needs_refresh` says whether to fetch them again. It allows that once a minute, so that made-up key names cannot turn your server against the provider.

## Errors

| `serotype.rp.Error` | What to do |
|---|---|
| `UseDpopNonce(nonce)` | Build the same request again with this nonce, once. |
| `Provider(error)` | The provider refused. `access_denied` means the user said no. |
| `StateMismatch`, `NonceMismatch` | Not the answer to this sign-in. Start over. |
| `SubjectMismatch` | UserInfo or a refreshed token is about somebody else. Drop it. |
| `Replayed` | A logout token was used before. |
| `Http(status)` | The answer was no protocol message. |
| `NotAllowed(why)` | The configuration, the profile or the provider rules this out. |
| `Core(error)` | The message is malformed or breaks a rule. |
| `AuthorizedPartyMismatch`, `AuthenticationTooOld`, `KeyBindingMismatch` | The token is not for you, too old, or not bound to your key. |
