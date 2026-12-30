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

- `OpExchange(app)`, a layer, for a server that is nothing but a provider. `OpWorker(app)` goes with it if you want password hashing on worker threads.
- `app.add_routes(mut builder, first_id)`, `app.serves(path)` and `app.handle(req, body)`, inside an `http.Exchange` of your own.
- `app.answer(req)`, for a request that is already a `serotype.core.HttpRequest`.

`OpApp` is a counted handle: `share` it with each task that uses it, and `release` each.

### Options

| Field of `OpOptions` | Default | |
|---|---|---|
| `password_cost` | 19 MiB, 2 passes | what your passwords were hashed with, so that an unknown name takes as long |
| `session_ttl_secs` | 28 800 | |
| `page_ttl_secs` | 600 | how long a user may take on a page |
| `max_attempts`, `attempt_window_secs` | 10, 300 | failed sign-ins per user name |
| `password_acr` | none | the `acr` a password is worth |
| `fetch_documents` | `false` | fetches the `jwks_uri` of clients that register themselves. The addresses are theirs to choose, so your `http.Client` must refuse private ones |
| `cookie_prefix` | `serotype` | give each provider on a host its own |

### Messages to clients

Back-channel logout and CIBA notifications are requests from the provider to a client. `OpApp` queues them, and `app.run_outbox()` delivers them until `app.close()`. Run it in a task of its own. Without it they are never sent.

### CIBA

How a user is reached and approves a request on their phone is up to you. `app.pending_ciba()` lists what waits, and `app.decide_ciba(...)` answers it in the user's name.

### Behind a proxy

`app.handle_with_cert(req, body, cert)` is for a proxy that ends TLS and has verified a client certificate. Pass on only what the proxy says, and make sure a client cannot send the same header itself.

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

`core_request`, `http_response`, `client_request` and `core_response` convert between `http` and `serotype.core`. `set_cookie`, `clear_cookie` and `read_cookie` handle cookies, `csrf_token` and `check_csrf_token` forms, and `now_secs` the time.
