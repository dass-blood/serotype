---
title: serotype.core
description: The messages and rules that OpenID Connect clients, providers and resource servers share.
---

The vocabulary of the other packages: requests and responses, metadata, claims, errors, and the checks both sides have to do the same way. You use its types with `rp` and `op`, and its functions when you write a resource server.

## HTTP as values

`HttpRequest` and `HttpResponse` are what every protocol function takes and returns. `serotype.web` converts them from and to those of Blood's `http`. For another server, build them yourself:

- `HttpRequest.get(url)` and `HttpRequest.post_form(url, params)`, then `add_header`
- `url` is absolute and starts with the address the client used, not the one behind your proxy
- `client_cert` is a certificate the TLS layer has verified, in DER, or none

## A resource server with DPoP

After it has [introspected](../../guides/relying-party/#check-a-token-at-an-api) a token that is bound to a key, an API checks that the caller holds the key:

```blood
/// What a resource server does with a DPoP-bound token it has introspected.
priv fn check_proof(req: serotype.core.HttpRequest, access_token: str, bound_to: str, now: i64) -> serotype.core.VerifiedDpop fails { serotype.core.OAuthError } {
    let .Some(proof) = serotype.core.dpop_header(req)? else { fail serotype.core.OAuthError.new(.InvalidDpopProof, "a DPoP proof is required") }
    let policy = serotype.core.DpopPolicy {
        method: req.method
        url: "https://api.example/orders"
        now_epoch: now
        allowed_algs: [.ES256, .EdDSA]
        access_token: .Some(access_token.clone())
        expected_jkt: .Some(bound_to.clone())
    }
    serotype.core.verify_dpop_proof(proof, policy)?
}
```

`bound_to` is `cnf.jkt` from the introspection response. `verify_dpop_proof` does not remember proofs: refuse a repeated pair of `jkt` and `jti` for as long as a proof is fresh, which is 90 seconds with the default policy.

## A resource server with JWT access tokens

If the provider hands out [JWT access tokens](../op/#jwt-access-tokens), an API can check one without asking. `jwks` is the provider's key set:

```blood
/// What a resource server does with a JWT access token. `jkt` is the key of the DPoP proof it has checked, if there was one.
priv fn check_token(token: str, jwks: serotype.jose.Jwks, jkt: Option<str>, now: i64) -> serotype.core.JwtAccessToken fails { serotype.core.OAuthError } {
    let policy = serotype.core.AccessTokenPolicy { issuer: "https://op.example", audience: "https://api.example", allowed_algs: [.ES256], now_epoch: now }
    let found = serotype.core.verify_jwt_access_token(token, jwks, policy)?
    found.check_sender(jkt, .None)?
    found
}
```

`check_sender` refuses a bound token without its key, and a proof with a token that is bound to none. Then look at `found.scope`. A token that was revoked still passes until it expires; only introspection can tell.

## Make a DPoP proof

The other side makes a proof like this. `serotype.rp` does it for you on the provider's endpoints:

```blood
let proof = serotype.core.DpopProof { method: .Get, url: "https://api.example/orders", now_epoch: now, jti, access_token: .Some(access_token) }
let header = proof.sign(.ES256, key)?
```

## PKCE

```blood
let verifier = serotype.core.new_verifier(entropy)?
let challenge = serotype.core.compute_challenge(verifier, .S256)?
serotype.core.verify_pkce(verifier, challenge, .S256)?
```

## What else is here

| Topic | Names |
|---|---|
| Discovery | `ProviderMetadata`, `discovery_url`, `oauth_metadata_url` |
| Claims | `StandardClaims`, `ClaimsRequest` |
| Registration | `ClientMetadata`, `ClientRegistration` |
| Flows | `ResponseType`, `ResponseMode`, `GrantType`, `ClientAuthMethod`, `Prompt` |
| Rules by profile | `SecurityProfile` |
| Resource servers | `verify_jwt_access_token`, `verify_signed_introspection` |
| Logout | `LogoutToken`, `SessionBinding`, `session_state`, `verify_session_state` |
| Waiting for a user | `PollSchedule`, for the device flow and CIBA |
| Errors | `OidcError` for a message that breaks a rule, `OAuthError` for one that may be sent to the other side |

## Session state

These two compute and check the value OpenID Connect Session Management defines:

```blood
let binding = serotype.core.SessionBinding { client_id: "shop", origin: "https://shop.example", op_browser_state: "opaque-cookie-value" }
let state = serotype.core.session_state(binding, "salt-1")
assert serotype.core.verify_session_state(binding, state)
```

The provider in `serotype.op` sends `session_state` and serves `check_session_iframe` when [`enable_session_management`](../op/#session-management) is on. Browsers that block third-party cookies break that mechanism. Use back-channel logout where you can.
