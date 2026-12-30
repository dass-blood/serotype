---
title: serotype.op
description: The provider side of OpenID Connect, one function for every endpoint, over storage ports.
---

The OpenID Provider. `server.handle` takes any request to it and returns what to do: usually a response, sometimes a page to show first. It does no I/O itself. State goes through four ports.

[`serotype.web`](../web/) wraps it with pages and cookies. Use this package directly for your own pages, or another HTTP server.

## Set it up

```blood
let keys = serotype.op.KeyRing.new([current, ed], [previous], [opener])?
let config = serotype.op.Config.new("https://op.example", pairwise_salt, MAP_KEY)
let server = serotype.op.Server.new(config, keys)?
let state = serotype.op.MemoryState.new(MAP_KEY)
```

`KeyRing.new(signing, retired, decryption)` takes the keys that sign, those that no longer sign but still verify, and those clients may encrypt request objects to. There can be several signing keys, of different types, and each client gets tokens signed with the algorithm it registered. To rotate a key, put the new one in the first list and the old one in the second until the last token it signed has expired.

`MAP_KEY`, the third argument of `Config.new`, keys internal hash tables: `std.crypto.SipKey.random()?`, once per process. The second is `pairwise_salt`, at least 32 secret bytes. Store it and never change it, or users with pairwise subjects become strangers to their clients.

## Answer requests

```blood
priv fn respond(server: serotype.op.Server, req: serotype.core.HttpRequest, session_id: Option<str>, now: i64, entropy: [u8]) -> serotype.core.HttpResponse needs { serotype.op.Ports, std.Log } {
    match server.handle(req, session_id, now, entropy) {
        .Respond(response) => response
        .Failed { response, why } => {
            std.Log.error("provider failed", [.Str("why", why)])
            response
        }
        .NeedsLogin(pending) => show_login(pending)
        .NeedsConsent(pending) => show_consent(pending)
        .NeedsLogoutConfirmation(pending) => show_sign_out(pending)
        .LoggedOut { response, backchannel } => {
            deliver_later(backchannel)
            response
        }
        .BackchannelStarted { response, request } => {
            notify_user(request)
            response
        }
        .NeedsDocuments(_) => serotype.core.OAuthError.new(.InvalidClientMetadata, "send jwks, not jwks_uri").to_response()
    }
}
```

The functions this calls are yours. [Architecture](../../development/architecture/#the-provider-as-a-state-machine) lists how each outcome continues.

`session_id` is what the browser's session cookie says, `req.url` the absolute URL below the issuer.

## Register clients

```blood
let metadata = serotype.core.ClientMetadata {
    client_name: .Some("Shop")
    redirect_uris: ["https://shop.example/callback"]
    grant_types: ["authorization_code", "refresh_token"]
    response_types: ["code"]
    scope: .Some("openid profile email offline_access")
    token_endpoint_auth_method: .Some("client_secret_basic")
    id_token_signed_response_alg: .Some("ES256")
    post_logout_redirect_uris: ["https://shop.example/bye"]
    backchannel_logout_uri: .Some("https://shop.example/backchannel-logout")
    backchannel_logout_session_required: .Some(true)
}
let secret = std.Redacted.new("a-secret-of-at-least-32-characters")
let client = serotype.op.RegisteredClient.new(server, "shop", .Some(secret), metadata)?
serotype.op.ClientStore.save_client(client)?
```

`RegisteredClient.new` checks everything the specifications demand of the metadata. Two fields are for clients of your own: `skip_consent`, and `introspects_all` for a resource server that checks tokens given to any client.

To let clients register themselves, set `config.allow_dynamic_registration = true`, and `initial_access_token` unless anybody may.

## Configuration

| Field | Default | |
|---|---|---|
| `security_profile` | `.Standard` | applies to every client |
| `code_ttl_secs`, `par_ttl_secs` | 60 | |
| `access_token_ttl_secs`, `id_token_ttl_secs` | 3600 | |
| `refresh_token_ttl_secs` | 2 592 000 | 30 days from the first token; rotation does not extend it |
| `device_code_ttl_secs` | 600 | |
| `ciba_ttl_secs` | 300 | |
| `require_dpop_nonce` | `false` | |
| `scopes_supported`, `acr_values_supported` | the standard scopes, none | |
| `paths` | see below | |

## Endpoints

Below the issuer: `/authorize`, `/par`, `/token`, `/userinfo`, `/jwks`, `/register`, `/introspect`, `/revoke`, `/device_authorization`, `/bc-authorize`, `/logout` and `/.well-known/openid-configuration`. WebFinger is at the root of the host, as its specification wants. `config.paths` renames the endpoints.

## Storage

`Ports.Memory` keeps everything in the process:

```blood
let state = serotype.op.MemoryState.new(MAP_KEY).shared()
provide { serotype.op.Ports.Memory(state) } {
    // ...
}
```

[Storage ports](../../development/architecture/#storage-ports) says how to use a database, and what an implementation must guarantee.

## Passwords

`PasswordVerifier.new(password, salt, cost)` makes an Argon2id hash, with 19 MiB and two passes by default. It is there for the login page of `serotype.web` and for yours. Users can also sign in some other way: all the provider wants is a `Session`.
