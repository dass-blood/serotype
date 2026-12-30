---
name: serotype
description: Add OpenID Connect to a Blood program with dass-blood/serotype, as a client that signs users in or as the provider they sign in at. Covers discovery, code flow with PKCE, PAR, DPoP, device flow, CIBA, logout, JWT, JWE and FAPI 2.0. Use when a Blood project needs login, OAuth tokens, an identity provider, or JOSE keys and tokens.
---

# serotype

OpenID Connect for Blood 0.0.26. Pre-alpha and unaudited: say so to the user before it goes near production.

Docs: <https://dass-blood.github.io/serotype/>. Doc comments in `pkg/*/src/*.blood` say what each function expects.

## Choose packages

| You need | Take |
|---|---|
| Sign users in, on Blood's `http` | `jose`, `core`, `rp`, `op`, `web` |
| Sign users in, with your own HTTP calls | `jose`, `core`, `rp` |
| Be a provider, with pages included | `jose`, `core`, `rp`, `op`, `web` |
| Be a provider, with your own pages and server | `jose`, `core`, `op` |
| JWT, JWE, JWK only | `jose` |

`serotype.web` depends on both `rp` and `op`, so they always come with it.

## Manifest

Without `serotype.web`; leave out what you do not use:

```blood
Package {
    name: "signin"
    entry: "signin.main"
    deps: [
        Dep { name: "serotype.jose", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/jose" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.core", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/core" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.rp", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/rp" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.op", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/op" }, caps: [.Fs, .Random] }
    ]
    grants: [
        Grant { via: ["serotype.jose", "tls"], caps: [.Fs] }
    ]
}
```

With `serotype.web`:

```blood
deps: [
    Dep { name: "serotype.jose", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/jose" }, caps: [.Fs, .Random] }
    Dep { name: "serotype.core", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/core" }, caps: [.Fs, .Random] }
    Dep { name: "serotype.rp", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/rp" }, caps: [.Fs, .Random] }
    Dep { name: "serotype.op", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/op" }, caps: [.Fs, .Random] }
    Dep { name: "serotype.web", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.0", path: "pkg/web" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
]
grants: [
    Grant { via: ["serotype.jose", "tls"], caps: [.Fs] }
    Grant { via: ["http", "schedule"], caps: [.Clock] }
    Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
    Grant { via: ["serotype.web", "web.http"], caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
]
```

Then `blood pkg lock`. Rules that trip people up:

- A package whose names you write must be a `Dep`, or the check fails with `undeclared_dep`.
- `grants` belong in the root manifest. Without them locking stops with "authority approval required".
- `.Fs` on `jose`, `core`, `rp` and `op` is inherited from Blood's `tls`, and `.Random` from `serotype.jose.random_entropy`. They read no files. Leaving either out fails with `service_wiring`.

## Conventions

- `now: i64` is seconds since 1970. `serotype.web.now_secs()` gives it, or `std.sys.Clock.wall().ns / 1_000_000_000`.
- `entropy: [u8]` is at least 32 fresh random bytes per call: `std.sys.Random.bytes(32)?`. Never reuse it. Use fixed bytes only in tests.
- `map_key: std.crypto.SipKey` is drawn once per process: `std.crypto.SipKey.random()?`.
- Secrets are `std.Redacted<...>`. Wrap with `std.Redacted.new(x)`.
- Protocol functions do no I/O. HTTP is `serotype.core.HttpRequest` and `serotype.core.HttpResponse`.

## Client

Configuration and discovery, once per process:

```blood
priv fn discover(map_key: std.crypto.SipKey, secret: std.Redacted<str>) -> Login needs { http.Client } fails { serotype.rp.Error, http.ClientError } {
    let config = serotype.rp.Config.new("shop", "https://shop.example/callback", map_key)
    config.client_secret = .Some(secret.clone())
    config.allowed_id_token_algs = [.ES256]
    config.default_scopes = ["openid", "profile", "email"]
    let meta = serotype.web.fetch_discovery(config, "https://op.example")?
    Login { config, meta, cache: serotype.rp.JwksCache.new() }
}
```

Start, keeping the transaction in the browser's server-side session:

```blood
priv fn begin(login: Login) -> (str, serotype.rp.AuthTransaction) needs { std.sys.Clock, std.sys.Random, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno } {
    let options = serotype.rp.AuthStartOptions {}
    let (url, tx) = serotype.web.start_authorization(login.config, login.meta, options, serotype.web.now_secs(), std.sys.Random.bytes(32)?)?
    (url, tx)
}
```

Finish. Delete the stored transaction first, so that it serves once:

```blood
/// `req` is the browser's request to the redirect URI, `tx` what `begin` stored for this browser.
priv fn finish(mut login: Login, tx: serotype.rp.AuthTransaction, req: serotype.core.HttpRequest) -> (serotype.rp.TokenExchangeResult, serotype.core.StandardClaims) needs { std.sys.Clock, std.sys.Random, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno } {
    let now = serotype.web.now_secs()
    let front = serotype.web.accept_callback(login.config, login.meta, mut login.cache, tx, .Request(req.clone()), now)?
    let tokens = serotype.web.exchange_code(login.config, login.meta, mut login.cache, tx, front.code ?? "", .None, now, std.sys.Random.bytes(32)?)?
    let .Some(id_token) = tokens.id_token else { fail .NotAllowed("the provider sent no ID Token") }
    let user = serotype.web.fetch_userinfo(login.config, login.meta, mut login.cache, tokens.access_token, id_token.sub, tokens.dpop_nonce, now, std.sys.Random.bytes(32)?)?
    (tokens, user)
}
```

`allowed_id_token_algs` starts with every asymmetric algorithm. Set it to what the client registered.

Without `serotype.web` the same steps are pairs of a builder and a checker in `serotype.rp`: `build_authorization_request`, `verify_authorization_callback`, `build_token_exchange_request`, `verify_token_response`, `build_userinfo_request`, `verify_userinfo_response`. On `serotype.rp.Error.UseDpopNonce(nonce)` build the same request again with that nonce, once.

## Provider

The short way is `serotype.web.OpApp`: `OpApp.new(server, options, csrf_key)`, then either the layer `serotype.web.OpExchange(app)` for a server that is only a provider, or `app.add_routes(mut builder, first_id)` with `app.serves(path)` and `app.handle(req, body)` inside your own `http.Exchange`.

Serve it on worker threads, with a task for the outbox. Without `run_outbox` back-channel logout and CIBA notifications are never delivered; without `app.close()` and `pool.close()` the tasks never end:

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

`main` provides the rest. `GuardedLookup` keeps the provider, which posts to addresses clients chose, out of the private network. Pass `true` in both places only when clients run on loopback:

```blood
provide { std.sys.Host, std.tasks.PoolTasks, std.Log.Null, serotype.web.GuardedLookup(false), http.ClientFetch(serotype.web.guarded_policy(false)) } { run()? }
```

With your own pages, match on what `handle` returns:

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

Continue after a page with `complete_authorization`, `grant_consent`, `deny_authorization`, `confirm_logout` or `complete_registration`. Keep `pending` on the server, never in a form field. `session_id` is a hash of the session cookie, `serotype.web.hash_session_cookie(cookie)`, never the cookie.

Options on `serotype.op.Config`: `refresh_token_rotation`, `access_token_format = .Jwt` with `access_token_audiences` (RFC 9068), `enable_session_management`, `mtls_origin`. Signed introspection responses (RFC 9701) need no option.

Clients are saved, not configured:

```blood
let secret = std.Redacted.new("a-secret-of-at-least-32-characters")
let client = serotype.op.RegisteredClient.new(server, "shop", .Some(secret), metadata)?
serotype.op.ClientStore.save_client(client)?
```

## Storage

`provide { serotype.op.Ports.Memory((move state).shared()) } { ... }` keeps everything in one process. It is complete, but a restart signs everyone out and two processes do not share it.

For a database, write layers for `ClientStore`, `GrantStore`, `SessionStore` and `UserStore` from `serotype.op`. Provide one over the memory ports to replace only that one. Requirements:

- `use_code`, `use_refresh`, `use_pushed` and `consume_jti` decide races. Do each as one atomic statement that says whether it won.
- `StoreError` means "could not answer". Never turn it into `false` or `.None`.
- `save_access` and `save_refresh` must refuse once `revoke_grant` has run for that grant.
- `update_session_auth` changes how and when a user signed in, in one statement, and leaves the clients of the session alone. It returns `false` if the session is gone.
- `revoke_client_consents(client_id)` forgets what every user allowed that client.
- Call `GrantStore.prune(now)` and `SessionStore.prune_sessions(now)` from time to time. `OpApp` does.

## FAPI 2.0

Set `security_profile = .Fapi2` on both configurations. The client also needs `auth_method = .PrivateKeyJwt`, a `client_signing_key`, a `dpop_key`, and `allowed_id_token_algs` from PS256, ES256 and EdDSA. PAR is then used by itself. The provider then refuses every token request without a DPoP proof or a client certificate. `Config.validate()` reports what is missing.

## Demo

In a checkout of the repository:

```sh
blood run serotype.demo.main -- --port 8080
```

`alice` / `alice-pass`, `bob` / `bob-pass`. The provider is at `/op`, the application at `/`. `--port 0 --port-file FILE` suits scripts: wait for the file, then read the port. `--fapi2`, `--allow-registration`, `--session-management`, `--public-url URL`, `--rsa-key FILE` and `--client1-redirect URL` set it up for the OpenID Foundation's conformance suite; `--help` has the rest.

## Traps

- **Replay is the caller's job outside the provider.** `serotype.core.verify_dpop_proof` returns a `jti` and does not remember it. A resource server has to refuse a repeated `(jkt, jti)`. For logout tokens a client keeps one `serotype.rp.JtiReplayCache` for the life of the process; a new one per request accepts everything twice.
- **`http://` is refused.** For local work set `allow_insecure_loopback = true` on both configurations. It covers loopback addresses only.
- **`pairwise_salt` is permanent.** At least 32 bytes, stored like a key. A new one changes every pairwise subject.
- **Refresh tokens rotate.** If the response has a new one, store it before you use anything else from the response. Presenting an old one ends the sign-in everywhere. If it has none, keep the old one: under FAPI 2.0 bound tokens are not replaced.
- **No RSA key generation.** `Jwk.generate` takes `.P256`, `.P384`, `.Ed25519`, `.X25519` or `.Oct(len)`. Load RSA with `Jwk.from_pem`.
- **An ID Token algorithm needs a key.** Left open, `RegisteredClient.new` picks RS256 if the `KeyRing` has an RSA key, or the algorithm of its first key. Naming one it has no key for is refused.
- **No client certificates from Blood's `http.Client`.** Use DPoP to bind tokens. The provider can take certificates from a proxy that ends TLS: `OpOptions.client_cert_header` is `.PemUrlEncoded(name)` or `.DerBase64(name)`. The proxy must remove that header from what clients send, or anyone can be any such client.
- **The provider refuses `response_type=token`.** It sends `session_state` only with `enable_session_management`.
- **Access tokens are opaque by default.** Check them with `serotype.web.introspect_token`. For `.Jwt` ones use `serotype.core.verify_jwt_access_token` and then `check_sender`, not `jwt_verify`.
- **Errors were renamed in 0.2.** `JoseError` is `serotype.jose.Error`, `RpError` is `serotype.rp.Error`.
- **`provide { http.Client.Host }`** already brings `std.sys.Host`. Providing both is `ambiguous_provider`.
