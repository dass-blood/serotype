---
title: Quick start
description: A provider and a client in one program of about seventy lines, doing a complete sign-in in memory.
---

This program is an OpenID Provider and a Relying Party at once. It goes through discovery, the authorization code flow with PKCE, the token exchange and UserInfo without opening a port. It shows every step a real deployment has, in order.

If you would rather see it in a browser, run [the demo server](../guides/demo-server/).

## The manifest

Make a directory `signin` with this `package.blood`:

```blood
Package {
    name: "signin"
    entry: "signin.main"
    deps: [
        Dep { name: "serotype.jose", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/jose" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.core", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/core" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.rp", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/rp" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.op", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/op" }, caps: [.Fs, .Random] }
    ]
    grants: [
        Grant { via: ["serotype.jose", "tls"], caps: [.Fs] }
    ]
}
```

## The program

And this in `src/signin.blood`:

```blood
/// An OpenID Provider and a Relying Party in one process, exchanging plain values.
namespace signin

priv const ISSUER: str = "https://op.example"
priv const CALLBACK: str = "https://shop.example/callback"

pub fn main() fails { std.sys.IoError, std.os.Errno, serotype.jose.JoseError, serotype.core.OidcError, serotype.core.OAuthError, serotype.op.StoreError, serotype.rp.RpError } {
    provide { std.sys.Host } { run()? }
}

priv fn now() -> i64 needs { std.sys.Clock } { std.sys.Clock.wall().ns / 1_000_000_000 }

/// What goes over the network in a real deployment.
priv fn send(server: serotype.op.Server, req: serotype.core.HttpRequest) -> serotype.core.HttpResponse needs { serotype.op.Ports, std.sys.Clock, std.sys.Random } fails { std.os.Errno } {
    let outcome = server.handle(req, .None, now(), std.sys.Random.bytes(32)?)
    outcome.response() ?? serotype.core.HttpResponse { status: 500 }
}

priv fn run() needs { std.sys.Clock, std.sys.Random, std.sys.Stdio } fails { std.sys.IoError, std.os.Errno, serotype.jose.JoseError, serotype.core.OidcError, serotype.core.OAuthError, serotype.op.StoreError, serotype.rp.RpError } {
    let map_key = std.crypto.SipKey.random()?

    // The provider: a signing key, a user and a client.
    let signing_key = serotype.jose.Jwk.generate(.P256, std.sys.Random.bytes(32)?)?
    let config = serotype.op.Config.new(ISSUER, std.Redacted.new(std.sys.Random.bytes(32)?), map_key)
    let server = serotype.op.Server.new(config, serotype.op.KeyRing.new([signing_key], [], [])?)?

    let claims = serotype.core.StandardClaims.new("user-1", map_key)
    claims.name = .Some("Ada Lovelace")
    let state = serotype.op.MemoryState.new(map_key)
    state.add_user(serotype.op.UserRecord { sub: "user-1", username: "ada", claims })

    provide { serotype.op.Ports.Memory((move state).shared()) } {
        let secret = std.Redacted.new(serotype.jose.base64url_encode(std.sys.Random.bytes(32)?))
        let metadata = serotype.core.ClientMetadata { redirect_uris: [CALLBACK.clone()], scope: .Some("openid profile") }
        serotype.op.ClientStore.save_client(serotype.op.RegisteredClient.new(server, "shop", .Some(secret.clone()), metadata)?)?

        // The client: discovery and keys first.
        let rp = serotype.rp.Config.new("shop", CALLBACK, map_key)
        rp.client_secret = .Some(secret)
        let meta = serotype.rp.accept_discovery_response(rp, ISSUER, send(server, serotype.rp.build_discovery_request(rp, ISSUER)?)?)?
        let cache = serotype.rp.JwksCache.new()
        cache.accept_response(send(server, serotype.rp.build_jwks_request(meta)?)?, now())?

        // It sends the browser to the provider with state, nonce and an S256 challenge.
        let options = serotype.rp.AuthStartOptions { scopes: ["openid", "profile"] }
        let (plan, tx) = serotype.rp.build_authorization_request(rp, meta, options, now(), std.sys.Random.bytes(32)?)?
        let .Redirect(url) = plan else { fail serotype.rp.RpError.NotAllowed("expected a redirect") }

        // The provider's login page would create this session after checking a password.
        serotype.op.SessionStore.save_session(serotype.op.Session { session_id: "s-1", sub: "user-1", auth_time: now(), amr: ["pwd"], expires_at: now() + 3600 })?
        let session: Option<str> = .Some("s-1")
        let outcome = server.handle(serotype.core.HttpRequest.get(url), session, now(), std.sys.Random.bytes(32)?)
        if outcome is .NeedsConsent(pending) {
            outcome = serotype.op.grant_consent(server, pending.clone(), [], session, now(), std.sys.Random.bytes(32)?)
        }
        let back = outcome.response() ?? serotype.core.HttpResponse { status: 500 }

        // The browser returns to the client, which checks the response and redeems the code.
        let callback = serotype.core.HttpRequest.get(back.header("Location")? ?? "")
        let front = serotype.rp.verify_authorization_callback(rp, meta, cache.jwks, tx, .Request(callback), now())?
        let asked = serotype.rp.build_token_exchange_request(rp, meta, tx, front.code ?? "", .None, now(), std.sys.Random.bytes(32)?)?
        let tokens = serotype.rp.verify_token_response(rp, meta, cache.jwks, tx, send(server, asked)?, .None, now())?
        let .Some(id_token) = tokens.id_token else { fail serotype.rp.RpError.NotAllowed("no ID Token") }

        let question = serotype.rp.build_userinfo_request(rp, meta, tokens.access_token, .None, now(), std.sys.Random.bytes(32)?)?
        let user = serotype.rp.verify_userinfo_response(rp, meta, cache.jwks, id_token.sub, send(server, question)?, now())?
        std.sys.Stdio.write_out("signed in: ${id_token.sub}, ${user.name ?? "no name"}, ${id_token.alg}\n")?
    }
}
```

## Run it

```console
$ blood pkg lock
$ blood run
signed in: user-1, Ada Lovelace, ES256
```

## What happened

1. **The provider** got a signing key, a user and a client. `RegisteredClient.new` checked the client's metadata and filled in the defaults.
2. **The client** read the provider's metadata and keys. It refuses metadata that names another issuer.
3. `build_authorization_request` made the URL for the browser, and a transaction with the state, the nonce and the PKCE verifier. A web application keeps that in the user's session.
4. `server.handle` checked the request. The user had a session but had not agreed yet, so it returned `NeedsConsent`, and `grant_consent` went on from there.
5. `verify_authorization_callback` matched the response to the transaction.
6. `verify_token_response` checked the ID Token: signature, issuer, audience, nonce and times.
7. `verify_userinfo_response` made sure the claims are about the same user.

In a real deployment, `send` is an HTTP request, and the session is made by a login page after it has checked a password. `serotype.web` has both.

## Next

- [Sign users in to a web application](../guides/relying-party/)
- [Run a provider with login pages](../guides/provider/)
- [Turn on FAPI 2.0](../guides/fapi2/)
