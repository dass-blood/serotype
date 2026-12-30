---
title: Architecture
description: How serotype keeps the protocol apart from sockets and storage, what its packages depend on, and how to put your own database under the provider.
---

serotype separates what OpenID Connect says from how bytes move and where state lives. The protocol packages take values and return values. Everything else plugs in around them.

## Packages

```text
             serotype.jose            JWS, JWE, JWK, JWT, PEM
                   |
             serotype.core            messages and rules both sides share
              /         \
    serotype.rp         serotype.op   the client, the provider
              \         /
             serotype.web             both on http, with pages
                   |
      demo server, conformance tests
```

An arrow down means "is used by". `rp` and `op` do not depend on each other, except that `op` runs some of its tests against `rp`. The only packages from outside are Blood's own `tls`, for cryptographic primitives, and `http`, and under `serotype.web` also `web` and `web.http` from [blood-web](https://github.com/anomalyco/blood-web), pinned to a commit.

## Values in, values out

Every protocol function follows the same rules:

- **HTTP is data.** `serotype.core.HttpRequest` and `HttpResponse` hold a method, a URL, headers and a body. The functions of `serotype.rp` build requests and read responses. `server.handle` of `serotype.op` reads a request and builds a response.
- **Time is a parameter.** `now` is seconds since 1970. No protocol function reads a clock.
- **Randomness is a parameter.** `entropy` is at least 32 fresh random bytes. States, nonces, codes, tokens and identifiers are derived from it, so a test can fix them. Reusing it in production would repeat them.
- **Failures are typed.** `serotype.jose.Error`, `serotype.core.OidcError`, `serotype.core.OAuthError`, `serotype.rp.Error` and `serotype.op.StoreError` say what went wrong. An `OAuthError` is one that may be sent to the other side.

This is why the conformance tests can run a client against a provider from registration to logout with no port open, and why the packages fit any HTTP server.

## The provider as a state machine

Some requests cannot be answered at once: the user has to sign in, or agree, or confirm. `server.handle(req, session_id, now, entropy)` therefore returns an `Outcome`:

| Outcome | What the application does | How it goes on |
|---|---|---|
| `Respond` | sends the response | done |
| `Failed` | sends the response and logs `why`; a store or a key failed | done |
| `NeedsLogin` | keeps `pending`, lets the user sign in, saves a `Session` | `complete_authorization` |
| `NeedsConsent` | keeps `pending`, shows what the client asks for | `grant_consent` or `deny_authorization` |
| `NeedsLogoutConfirmation` | asks whether to sign out | `confirm_logout` |
| `LoggedOut` | sends the response, and the back-channel requests to the clients | done |
| `BackchannelStarted` | sends the response, asks the user on their own device | `approve_ciba_request` or `deny_ciba_request` |
| `NeedsDocuments` | fetches the client's `jwks_uri` or `sector_identifier_uri` | `complete_registration` |

`pending` has passed every check that does not need the user. Keep it on the server, under a random name in a cookie. In a form field a user could change it.

The functions that continue return an `Outcome` again, because after signing in a user may still have to agree. Device codes are approved outside this loop: `find_device_request`, then `approve_device_code` or `deny_device_code`.

With `enable_session_management` the provider also has to know the browser state of OpenID Connect Session Management. The functions ending in `_with`, `handle_with`, `complete_authorization_with` and `grant_consent_with`, take it next to the session, in a `BrowserState`.

`serotype.web.OpApp` is this loop, written out for Blood's `http`.

## Storage ports

The provider keeps state in four services, which an application can implement over its own database:

| Port | Holds |
|---|---|
| `ClientStore` | registered clients |
| `GrantStore` | codes, access and refresh tokens, pushed requests, device and CIBA requests, seen `jti` values |
| `SessionStore` | browser sessions, which clients took part in them, consents |
| `UserStore` | users, and whom a pairwise subject stands for |

`serotype.op.Ports` bundles the four. `serotype.op.Ports.Memory` implements them in the memory of the process:

```blood
let state = serotype.op.MemoryState.new(MAP_KEY)
provide { serotype.op.Ports.Memory((move state).shared()), std.Log.Null } {
    // The provider runs in here.
}
```

It is complete, and enough for tests, a demo or a tool on one machine. A restart forgets everything, and two processes do not share it.

To bring your own, write a layer per service. Provided inside the memory ports, a layer replaces only its own service, so you can move one at a time. `MAP_KEY` is the process's `std.crypto.SipKey`:

```blood
/// Users from a directory of your own; everything else stays in memory.
priv layer StaffDirectory(domain: str): serotype.op.UserStore {
    fn find_user(sub: str) -> Option<serotype.op.UserRecord> { staff(sub, domain) }
    fn find_login(login: str) -> Option<serotype.op.UserRecord> { staff(login, domain) }
    fn find_hint_token(_token: str, _now: i64) -> Option<serotype.op.UserRecord> { .None }
    fn save_subject(_subject: str, _sub: str) {}
    fn find_subject(_subject: str) -> Option<str> { .None }
}

priv fn staff(name: str, domain: str) -> Option<serotype.op.UserRecord> {
    if name != "ada" && name != "grace" { return .None }
    let claims = serotype.core.StandardClaims.new(name, MAP_KEY)
    claims.email = .Some("$name@$domain")
    .Some(serotype.op.UserRecord { sub: name.clone(), username: name.clone(), claims })
}
```

```blood
provide { serotype.op.Ports.Memory((move state).shared()) } {
    provide { StaffDirectory("example.com") } {
        // The provider runs in here, with every other port in memory.
    }
}
```

This one forgets pairwise subjects, so it is only good while every client has `subject_type` `public`.

What an implementation has to get right:

- **Each operation is atomic.** `use_code`, `use_refresh`, `use_pushed`, `consume_jti` and `end_session` decide who was first. Two requests with the same code must not both hear `true`. In SQL that is one `UPDATE ... WHERE used = false` and its row count, not a `SELECT` followed by an `UPDATE`.
- **`StoreError` means "could not answer".** Never report it as `false` or `.None`: a database that is down would then look like a token that was never revoked, or a `jti` that was never seen.
- **Revocation sticks.** After `revoke_grant(id, until)`, `save_access` and `save_refresh` for that grant return `false` until `until`. Otherwise a request that was under way would leave a live token behind.
- **Used codes and refresh tokens stay for a while.** Seeing one again is how theft is noticed. `keep_until` and `expires_at` say when it can go, and `prune(now)` removes it.
- **A new sign-in changes only the sign-in.** `update_session_auth` replaces the time, `acr`, `amr` and expiry of a session and leaves its clients alone. Written as "read the session, change it, save it", it would lose a client that joins at that moment, and that client would never hear of the logout. It returns `false` when the session is gone.
- **A deleted client leaves nothing behind.** `revoke_client_consents` forgets what every user allowed it, so that a later client with the same name has to ask again.
- **Expired sessions go.** Call `prune_sessions(now)` where you call `GrantStore.prune(now)`. `serotype.web.OpApp` does both once a minute.

The keys the provider hands to `GrantStore` for codes, tokens and handles are SHA-256 hashes, so a copy of that table is no use to a thief. `serotype.web` does the same for sessions: a `session_id` is `hash_session_cookie` of the cookie, and the cookie itself is known to the browser alone. If you write your own pages, name your sessions the same way. Clients only ever see a `sid` derived from the name.

## Capabilities

Blood makes a package say which powers it needs, and a program approve them. serotype keeps them small:

| Package | Declares | Why |
|---|---|---|
| `jose` | `.Fs`, `.Random` | `.Fs` comes with `tls`, which can load certificates from disk; `.Random` is for `random_entropy` alone |
| `core`, `rp`, `op` | `.Fs`, `.Random` | inherited from `jose`; they use neither |
| `web` | `.Clock`, `.Fs`, `.Net`, `.Process`, `.Random`, `.Scheduler` | what `http` needs; the clock and the randomness are also its own |

In function signatures it is stricter. Apart from `random_entropy`, nothing in `jose`, `core` or `rp` has a `needs` clause for a system service, and `op` asks only for its ports. A function that could reach the network would say so in its type.

A program that depends on these packages from Git has to repeat the powers in its own manifest. [Installation](../../installation/) has it ready to copy.

## Where to look

| Question | File |
|---|---|
| What does a token have to satisfy? | `pkg/jose/src/jwt.blood`, `pkg/rp/src/id_token.blood` |
| How is an authorization request checked? | `pkg/op/src/authorize.blood` |
| Which rules does a security profile switch on? | `SecurityProfile` in `pkg/core/src/types.blood` |
| What does the provider store? | `pkg/op/src/ports.blood` |
| How do the pages work? | `pkg/web/src/op_server.blood`, `pkg/web/src/pages.blood` |
| Which addresses may the program connect to? | `pkg/web/src/guard.blood` |
