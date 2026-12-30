---
title: Run a provider
description: An OpenID Provider with login and consent pages on Blood's http, what to change for real use, and how to write your own pages.
---

## A complete provider

With the [manifest for `serotype.web`](../../installation/#with-serotypeweb) and `entry: "login.main"`, this is all of it:

```blood
/// A provider on http://127.0.0.1:9000, with its state in memory.
namespace login

pub fn main() fails { std.sys.IoError, std.os.Errno, http.RouteConflict, serotype.jose.Error, serotype.core.OidcError, serotype.core.OAuthError, serotype.op.StoreError } {
    provide { http.Client.Host, std.Log.Null } { run()? }
}

priv fn run() needs { std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Random, std.Log, http.Client } fails { std.sys.IoError, std.os.Errno, http.RouteConflict, serotype.jose.Error, serotype.core.OidcError, serotype.core.OAuthError, serotype.op.StoreError } {
    let map_key = std.crypto.SipKey.random()?
    let config = serotype.op.Config.new("http://127.0.0.1:9000", std.Redacted.new(std.sys.Random.bytes(32)?), map_key)
    config.allow_insecure_loopback = true
    let signing_key = serotype.jose.Jwk.generate(.P256, std.sys.Random.bytes(32)?)?
    let server = serotype.op.Server.new(config, serotype.op.KeyRing.new([signing_key], [], [])?)?

    let cost = serotype.op.PasswordCost {}
    let password = serotype.op.PasswordVerifier.new(std.Redacted.new("correct horse"), std.sys.Random.bytes(16)?, cost)?
    let state = serotype.op.MemoryState.new(map_key)
    state.add_user(serotype.op.UserRecord { sub: "user-1", username: "ada", password: .Some(password), claims: serotype.core.StandardClaims.new("user-1", map_key) })

    provide { serotype.op.Ports.Memory((move state).shared()) } {
        let shop = serotype.core.ClientMetadata { client_name: .Some("Shop"), redirect_uris: ["http://127.0.0.1:3000/callback"] }
        serotype.op.ClientStore.save_client(serotype.op.RegisteredClient.new(server, "shop", .Some(std.Redacted.new("a-secret-of-at-least-32-characters")), shop)?)?

        let app = serotype.web.OpApp.new(server, serotype.web.OpOptions { password_cost: cost }, std.Redacted.new(std.sys.Random.bytes(32)?))
        defer app.release()
        let (srv, handle) = http.BoundServer.bind(http.ServerConfig { port: 9000 })?
        defer handle.release()
        provide { serotype.web.OpExchange(app), http.Ticker.None, http.SseHub.None, http.PipeLane.None, http.WorkerLane.None } { (move srv).run()? }
    }
}
```

Run it and look at what it publishes:

```sh
blood run
curl http://127.0.0.1:9000/.well-known/openid-configuration
```

Your application is the client `shop`. Its redirect URI is `http://127.0.0.1:3000/callback`, and `ada` signs in with `correct horse`.

## Before it is more than a trial

The program above forgets everything when it stops. For anything longer-lived:

1. **Keep the keys.** Generate the signing key once and store it. `key.to_private_json()` writes it, `Jwk.parse` reads it. The same goes for the 32 bytes of the pairwise salt.
2. **Use `https`.** Give the `https` address as the issuer and drop `allow_insecure_loopback`. The issuer is in every token, so choose one you can keep.
3. **Use a database.** Replace the memory ports, one service at a time if you like. See [Storage ports](../../development/architecture/#storage-ports).
4. **Read secrets from outside.** Client secrets and keys do not belong in the source.
5. **Log.** `std.Log.Null` throws away the reason when a store fails. Provide a real logger.
6. **Use threads, and deliver messages.** The program above answers one request after the other, and never sends the logout tokens and CIBA notifications it queues. The next section does both.

Remember that [the cryptography is unaudited](../../reference/security/).

## Serve with worker threads

In `run`, put `serve(app)?` in place of the three lines after `defer app.release()`, and add:

```blood
/// Serves on port 9000 with eight worker threads, and one more task for the messages to clients.
priv fn serve(app: serotype.web.OpApp) needs { serotype.op.Ports, std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Random, std.tasks.Tasks, std.Log, http.Client } fails { std.sys.IoError, http.RouteConflict, http.WorkerLimitExceeded } {
    let pool = http.WorkerPool.new(http.WorkerConfig { workers: 8 })?
    defer pool.release()
    let (srv, handle) = http.BoundServer.bind(http.ServerConfig { port: 9000 })?
    defer handle.release()
    scope {
        let workers = fork { provide { serotype.web.OpWorker(app), http.SseHub.None } { pool.run() } }
        defer std.tasks.Task.join_ok(move workers)
        let post = fork { app.run_outbox() }
        defer std.tasks.Task.join_ok(move post)
        // These run first. Without them the two tasks would never end.
        defer pool.close()
        defer app.close()
        provide { serotype.web.OpExchange(app), http.Ticker.None, http.SseHub.None, http.PipeLane.None, http.WorkerLane.FromPool(pool) } { (move srv).run()? }
    }
}
```

`run` then needs `std.tasks.Tasks` as well, both `run` and `main` can fail with `http.WorkerLimitExceeded`, and `main` provides `std.tasks.PoolTasks`. That is also the place to choose an `http.Client` that keeps the provider out of your own network, because [clients choose where its messages go](../../reference/security/#requests-the-provider-makes):

```blood
provide { std.sys.Host, std.tasks.PoolTasks, std.Log.Null, serotype.web.GuardedLookup(false), http.ClientFetch(serotype.web.guarded_policy(false)) } { run()? }
```

With `true` in both places it may also connect to your own machine, for clients you run there while developing. Nothing else that is private is let through.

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

- A client without a secret, such as a mobile app, has `token_endpoint_auth_method: .Some("none")` and must use PKCE.
- `client.skip_consent = true` is for your own applications.
- `server` is the `serotype.op.Server` from before.
- To let others register themselves, set `config.allow_dynamic_registration = true` before `Server.new`, and an `initial_access_token` unless anyone may.

## Inside a larger server

`OpExchange` answers every request as the provider. In an application with other routes, give the issuer a path, such as `https://example.com/op`, and call `app.add_routes` and `app.handle` from your own `http.Exchange`. The demo server does this in `examples/demo_server/src/serve.blood`.

WebFinger stays at the root of the host: `/.well-known/webfinger`.

## Your own pages

To replace the pages altogether, call `serotype.op` yourself and match on the outcome:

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

When a user has signed in, save a `serotype.op.Session` and call `complete_authorization` with the pending request. It may answer with `NeedsConsent`, so treat its result like that of `handle`. [Architecture](../../development/architecture/#the-provider-as-a-state-machine) has the whole table.

Name the session after a hash of the cookie, `serotype.web.hash_session_cookie(cookie)` or a SHA-256 of your own, not after the cookie itself. When a user signs in again, call `SessionStore.update_session_auth` instead of saving the session anew, so that a client that joins it at that moment is not lost.

Three more things the pages of `serotype.web` do, and yours should:

- keep `pending` on the server, and only a random name for it in the browser
- put a CSRF token in every form, bound to the browser and the action
- limit how often one user name may be tried
