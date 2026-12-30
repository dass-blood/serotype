---
title: FAPI 2.0
description: Turn on the FAPI 2.0 Security Profile at the provider and the client, with PAR, private_key_jwt and DPoP.
---

The FAPI 2.0 Security Profile is OpenID Connect with the weaker choices taken out. In serotype it is one field on each side, `security_profile = .Fapi2`, which makes the rest of the configuration comply or fail.

## The provider

```blood
let config = serotype.op.Config.new("https://op.example", pairwise_salt, map_key)
config.security_profile = .Fapi2
config.require_dpop_nonce = true
let server = serotype.op.Server.new(config, serotype.op.KeyRing.new([op_key], [], [])?)?
```

`op_key` has to be able to sign with PS256, ES256 or EdDSA. The profile applies to every client of this provider. If you have clients that cannot follow it, give them another provider with its own issuer.

## The client's registration

A client has no secret. It registers its public key:

```blood
let public_keys = serotype.jose.Jwks.new([client_key.to_public()?]).to_public_json()?
let metadata = serotype.core.ClientMetadata {
    redirect_uris: ["https://bank.example/callback"]
    grant_types: ["authorization_code", "refresh_token"]
    response_types: ["code"]
    token_endpoint_auth_method: .Some("private_key_jwt")
    id_token_signed_response_alg: .Some("ES256")
    dpop_bound_access_tokens: .Some(true)
    jwks: .Some(serotype.jose.json_object(std.bytes.of_str(public_keys))?)
}
let client = serotype.op.RegisteredClient.new(server, "bank", .None, metadata)?
```

## The client

```blood
let rp = serotype.rp.Config.new("bank", "https://bank.example/callback", map_key)
rp.security_profile = .Fapi2
rp.auth_method = .PrivateKeyJwt
rp.client_signing_key = .Some(client_key)
rp.dpop_key = .Some(dpop_key)
rp.allowed_id_token_algs = [.ES256]
rp.validate()?
```

`client_key` proves who the client is, and `dpop_key` who holds a token. Use two keys. `validate` reports anything the profile does not allow.

From here on the code is the same as [for any sign-in](../relying-party/). `start_authorization` pushes the request by itself, and the token and UserInfo requests carry DPoP proofs.

## What changes

| | Without | With `.Fapi2` |
|---|---|---|
| Response types | six | `code` |
| Authorization request | in the URL | pushed, and refused otherwise |
| PKCE | for public clients | always |
| Client authentication | seven methods | `private_key_jwt`, mutual TLS |
| Audience of an assertion | issuer or endpoint | issuer |
| Access tokens | bearer | bound to a key or certificate |
| Refresh tokens | replaced at every use | kept, if bound to a key |
| Algorithms | the client's choice | PS256, ES256, EdDSA |

Discovery shows only what is left.

## Refresh tokens

The profile wants a provider to leave the refresh tokens of such clients alone, because a response that gets lost would cost the user a new sign-in. So `refresh_token_rotation` is `.PublicOrUnboundOnly` here, and `Server.new` refuses `.Always`. The token response then has no new refresh token; the client keeps the one it has.

## Nonces

With `require_dpop_nonce`, the first proof of a client is refused with a nonce to use. `serotype.web` tries again by itself. With `serotype.rp` alone you get `serotype.rp.Error.UseDpopNonce(nonce)`; build the request once more with it.

## Where it differs from the profile

- **Mutual TLS needs [a proxy](../../reference/security/#client-certificates-from-a-proxy)** in front of the provider, and a client with an HTTP client of its own. DPoP needs neither.
- **It has not been certified.** The [conformance tests](../../reference/conformance/) for FAPI 2.0 are this project's own. Six modules of the Foundation's suite [have been run as well](../../reference/conformance/#the-foundations-suite).
