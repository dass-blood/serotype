---
title: serotype.web
description: Run the provider on Blood's http with login, consent, device and logout pages, and let the client make its own calls.
---

The other packages on Blood's `http`. It has two independent parts: `OpApp` for a provider, and functions for a client.

## The provider

`OpApp` serves every endpoint, and the pages in between: login, consent, device code and logout.

```blood
let app = serotype.web.OpApp.new(server, serotype.web.OpOptions { password_cost: cost }, std.Redacted.new(std.sys.Random.bytes(32)?))
defer app.release()
let (srv, handle) = http.BoundServer.bind(http.ServerConfig { port: 9000 })?
defer handle.release()
provide { serotype.web.OpExchange(app), http.Ticker.None, http.SseHub.None, http.PipeLane.None, http.WorkerLane.None } { (move srv).run()? }
```

This is the end of [a complete program](../../guides/provider/). There are three ways in:

- `OpExchange(app)`, a layer, for a server that is nothing but a provider. `OpWorker(app)` goes with it, for [worker threads](#worker-threads).
- `app.add_routes(mut builder, first_id)`, `app.serves(path)` and `app.handle(req, body)`, inside an `http.Exchange` of your own.
- `app.answer(req)`, for a request that is already a `serotype.core.HttpRequest`.

`OpApp` is a counted handle: `share` it with each task that uses it, and `release` each.

### Options

| Field of `OpOptions` | Default | |
|---|---|---|
| `password_cost` | 19 MiB, 2 passes | what your passwords were hashed with, so that an unknown name takes as long |
| `session_ttl_secs` | 28 800 | |
| `page_ttl_secs` | 600 | how long a user may take on a page |
| `max_attempts`, `attempt_window_secs` | 10, 300 | failed sign-ins per user name, and wrong device codes per user |
| `password_acr` | none | the `acr` a password is worth |
| `fetch_documents` | `false` | fetches the `jwks_uri` of clients that register themselves. The addresses are theirs to choose; see [outgoing requests](#outgoing-requests) |
| `client_cert_header` | `.None` | the header in which a proxy passes on a [client certificate](#behind-a-proxy) |
| `cookie_prefix` | `serotype` | give each provider on a host its own |

### Worker threads

Everything but the stylesheet, discovery, WebFinger, the key set and the page of Session Management is marked for worker threads: hashing a password is slow on purpose, and an RSA signature takes a while as well. With `http.WorkerLane.None` all of it runs on the thread that serves, one request after the other. With `http.WorkerLane.FromPool(pool)` and a task that runs the pool over `OpWorker(app)`, a slow request holds up nobody. [The guide](../../guides/provider/#serve-with-worker-threads) has the code.

### Messages to clients

Back-channel logout and CIBA notifications are requests from the provider to a client. `OpApp` queues them, and `app.run_outbox()` delivers them until `app.close()`. Run it in a task of its own. Without it they are never sent. Without `app.close()` the task never ends.

### Outgoing requests

`run_outbox` posts to addresses clients registered, whether or not `fetch_documents` is on. The `http.Client` it uses must refuse private addresses. `http.Client.Host` does. For a client you put together yourself there are two parts:

- `GuardedLookup(allow_loopback)`, a layer for `http.HostLookup` that never answers with a loopback, private or link-local address. With `true` it lets loopback through and nothing else.
- `guarded_policy(allow_loopback)`, the configuration of `http.ClientFetch` that goes with it.

```blood
provide { serotype.web.GuardedLookup(false), http.ClientFetch(serotype.web.guarded_policy(false)) } {
    app.run_outbox()
}
```

A provider on your own machine whose clients are on it too needs `true` in both places.

### Sessions

The browser has a random session cookie, and `SessionStore` gets only `hash_session_cookie` of it. Use the same function to find a user's session from your own code. Signing in again keeps the session and its clients, and changes only when and how the user signed in.

With `enable_session_management` in the provider's configuration, `OpApp` also keeps the cookie that mechanism needs and changes it at every sign-in and sign-out.

### CIBA

How a user is reached and approves a request on their phone is up to you. `app.pending_ciba()` lists what waits, and `app.decide_ciba(...)` answers it in the user's name.

### Behind a proxy

For mutual TLS a proxy has to end TLS, verify the client certificate and pass it on in a header. Say which:

```blood
let options = serotype.web.OpOptions { client_cert_header: .PemUrlEncoded("X-Client-Cert") }
```

`.PemUrlEncoded(name)` reads what nginx and Envoy write, `.DerBase64(name)` the `Client-Cert` of RFC 9440 and what HAProxy writes. A header that holds anything but one certificate, or is there twice, is refused with 400.

:::caution
Whoever can write that header can be any client that authenticates with a certificate. The proxy must remove it from every request that comes in, and nothing but the proxy may reach this server. [Security](../../reference/security/#client-certificates-from-a-proxy) has the details.
:::

`app.handle_with_cert(req, body, cert)` is for a certificate you got some other way.

## The client

Each function makes the call and checks the answer. They need `http.Client`. Those that send a DPoP proof try once more if the server asks for a nonce.

| Function | |
|---|---|
| `fetch_discovery`, `fetch_webfinger`, `fetch_jwks` | what the provider publishes |
| `start_authorization` | the URL for the browser, after PAR if that is on |
| `accept_callback` | checks what the browser brings back |
| `exchange_code`, `refresh_tokens` | tokens |
| `fetch_userinfo` | claims |
| `introspect_token`, `revoke_token` | |
| `start_device_authorization`, `poll_device_token` | device flow |
| `start_ciba`, `poll_ciba_token` | CIBA |
| `register_client` | dynamic registration |

The [Relying Party guide](../../guides/relying-party/) shows them in use.

## Small helpers

`core_request`, `http_response`, `client_request` and `core_response` convert between `http` and `serotype.core`. `set_cookie`, `clear_cookie`, `read_cookie` and `hash_session_cookie` handle cookies, `csrf_token` and `check_csrf_token` forms, and `now_secs` the time.
