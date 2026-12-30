![serotype: Both sides of OpenID Connect](assets/banner.png)

[![CI](https://github.com/dass-blood/serotype/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dass-blood/serotype/actions/workflows/ci.yml)
[![Blood scan](https://github.com/dass-blood/serotype/actions/workflows/blood-scan.yml/badge.svg?branch=main)](https://github.com/dass-blood/serotype/actions/workflows/blood-scan.yml)
[![Docs](https://img.shields.io/badge/docs-dass--blood.github.io-743745)](https://dass-blood.github.io/serotype/)
[![Latest release](https://img.shields.io/github/v/release/dass-blood/serotype?display_name=tag)](https://github.com/dass-blood/serotype/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Blood 0.0.26](https://img.shields.io/badge/blood-0.0.26-b3202a)](https://github.com/anomalyco/blood/releases/tag/v0.0.26)
[![BloodPkg](https://bloodpkg.org/badge/dass-blood/serotype.svg)](https://bloodpkg.org/pkg/dass-blood/serotype/)

# <img src="assets/icon.png" width="36" height="36" align="absmiddle" alt=""> serotype

OpenID Connect for Blood, with Relying Party and OpenID Provider support, JOSE, JWT, JWE, and FAPI 2.0.

The protocol is written as plain functions. A request goes in as a value together with the time and 32 random bytes, and a value comes out: a response to send, a page to show, or a typed error. Sockets, storage and login pages stay outside, so you can put the packages behind any HTTP server and database, and test a whole sign-in without a network.

> [!WARNING]
> Not for production. Blood 0.0.26 is pre-alpha, and the cryptography under this library, Blood's own `std.crypto` and `tls`, is unaudited by its authors' own account. So is serotype. See [Status](#status).

## Packages

Take the ones you need. Each depends only on those above it, apart from `op` and `rp`, which do not know each other.

| Package | Path | What it does | Powers it needs |
|---|---|---|---|
| `serotype.jose` | `pkg/jose` | JWS, JWE, JWK, JWT and PEM keys | `.Fs`, `.Random` |
| `serotype.core` | `pkg/core` | The messages and rules both sides share: metadata, claims, PKCE, DPoP, client authentication, JAR, PAR, JARM, logout | `.Fs`, `.Random` |
| `serotype.rp` | `pkg/rp` | The client. Builds requests and checks what comes back | `.Fs`, `.Random` |
| `serotype.op` | `pkg/op` | The provider. Answers every endpoint, over storage ports you can implement | `.Fs`, `.Random` |
| `serotype.web` | `pkg/web` | Both on Blood's `http`: a mountable provider with login, consent, device and logout pages, and a client that does its own calls | those of `http` |
| `serotype.demo` | `examples/demo_server` | A provider and an application in one process | |
| `serotype.conformance` | `tests/conformance` | The OpenID Foundation's test plans and a set of attacks, as Blood tests | |

`jose`, `core`, `rp` and `op` open no file and no socket. They inherit `.Fs` from `tls`, which can load certificates, and `.Random` from one convenience function, `serotype.jose.random_entropy`.

## Install

There is nothing to install but Blood 0.0.26. Add the packages to `package.blood`. This is for a program that uses both sides without the web layer:

```blood
Package {
    name: "signin"
    entry: "signin.main"
    deps: [
        Dep { name: "serotype.jose", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.1", path: "pkg/jose" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.core", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.1", path: "pkg/core" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.rp", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.1", path: "pkg/rp" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.op", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.2.1", path: "pkg/op" }, caps: [.Fs, .Random] }
    ]
    grants: [
        Grant { via: ["serotype.jose", "tls"], caps: [.Fs] }
    ]
}
```

Then run `blood pkg lock`. List every package whose names you write, and keep the `grants` entry: Blood refuses to lock a dependency whose own dependency needs a power you have not approved. [Installation](https://dass-blood.github.io/serotype/installation/) has the manifests for a client alone and for `serotype.web`.

## Sign users in

With `serotype.web`, which makes the calls for you. Here `login` holds the configuration, the provider's metadata and a cache of its keys. Send the browser to the URL and keep the transaction in its session:

```blood
priv fn begin(login: Login) -> (str, serotype.rp.AuthTransaction) needs { std.sys.Clock, std.sys.Random, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno } {
    let options = serotype.rp.AuthStartOptions {}
    let (url, tx) = serotype.web.start_authorization(login.config, login.meta, options, serotype.web.now_secs(), std.sys.Random.bytes(32)?)?
    (url, tx)
}
```

When the browser comes back, check the response, redeem the code and ask who it is:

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

By then the state, nonce, `iss`, PKCE verifier, signature, audience, `azp`, times and hashes have been checked, and UserInfo is about the same subject as the ID Token. The [Relying Party guide](https://dass-blood.github.io/serotype/guides/relying-party/) covers discovery, refresh, logout and the calls without `serotype.web`.

## Be the provider

`server.handle` answers any request to the provider, or tells you what it needs first:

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

If you do not want to write the pages, `serotype.web.OpApp` has them, along with sessions, CSRF tokens and rate limits. The [provider guide](https://dass-blood.github.io/serotype/guides/provider/) has a complete program of thirty lines.

The [quick start](https://dass-blood.github.io/serotype/quickstart/) runs both sides against each other in memory.

## Demo server

```sh
git clone https://github.com/dass-blood/serotype
cd serotype
blood pkg fetch
blood run serotype.demo.main
```

Open <http://127.0.0.1:8080/> and sign in as `alice` with `alice-pass`, or `bob` with `bob-pass`. One process serves the provider under `/op` and an application that signs in with it over real HTTP. The application shows the tokens it got and can refresh, introspect and log out, front and back channel. It can also use form post or the hybrid flow, and a second client does the same with PAR, `private_key_jwt` and DPoP.

| Option | Default | |
|---|---|---|
| `--host ADDR` | `127.0.0.1` | IPv4 address to listen on |
| `--port PORT` | `8080` | `0` picks a free one |
| `--port-file FILE` | | writes the port here once the server listens |
| `--issuer URL`, `--public-url URL` | `http://HOST:PORT/op` | the provider's URL, as a proxy in front serves it; it must have a path |
| `--rsa-key FILE` | a published key, on loopback only | PEM key for RS256 and PS256 |
| `--fapi2` | off | enforces the FAPI 2.0 Security Profile |
| `--allow-registration` | off | lets anybody register clients |
| `--session-management` | off | offers `check_session_iframe` |
| `--client1-redirect URL`, `--client2-redirect URL` | | registers a client for the OpenID Foundation's suite |

Options go after `--`: `blood run serotype.demo.main -- --port 9000`. `--help` lists all of them, and the [demo guide](https://dass-blood.github.io/serotype/guides/demo-server/#run-the-foundations-suite-against-it) shows how to point the Foundation's conformance suite at it. The [releases](https://github.com/dass-blood/serotype/releases) have built binaries of it. Its passwords are public and its state is gone when it stops.

## Specifications and flows

| Specification | Client | Provider | |
|---|---|---|---|
| OpenID Connect Core 1.0 | yes | yes | code, implicit and hybrid; see the note on `token` |
| Discovery 1.0, WebFinger, RFC 8414 metadata | yes | yes | |
| Dynamic Registration 1.0, RFC 7591, RFC 7592 | yes | yes | off by default at the provider |
| Form Post Response Mode | yes | yes | |
| JARM | yes | yes | `jwt`, `query.jwt`, `fragment.jwt`, `form_post.jwt` |
| JAR, RFC 9101 | yes | yes | request objects by value or through PAR, signed or also encrypted |
| PAR, RFC 9126 | yes | yes | |
| PKCE, RFC 7636 | yes | yes | S256 only |
| DPoP, RFC 9449 | yes | yes | with server nonces and `dpop_jkt` |
| Mutual TLS, RFC 8705 | limited | limited | see Status |
| Issuer identification, RFC 9207 | yes | yes | |
| Introspection, RFC 7662 and RFC 9701 | yes | yes | JSON, or a signed response |
| JWT access tokens, RFC 9068 | as a resource server | yes | off by default |
| Revocation, RFC 7009 | yes | yes | |
| Device Authorization, RFC 8628 | yes | yes | |
| CIBA Core 1.0 | yes | yes | poll, ping and push |
| RP-Initiated, Front-Channel and Back-Channel Logout 1.0 | yes | yes | |
| Session Management 1.0 | limited | yes | off by default; the client gets `session_state`, and the page that polls is yours |
| JOSE, RFC 7515 to 7519, 7638, 8037, 8725, 3394 | yes | yes | compact serialization |
| FAPI 2.0 Security Profile | yes | yes | |

`serotype.core` knows all seven response types. The provider offers six of them: `code`, `id_token`, `id_token token`, `code id_token`, `code token` and `code id_token token`. It refuses a bare `token`, which is OAuth without OpenID Connect and returns nothing that says who the user is.

[Specifications](docs/specifications.md) lists every algorithm, authentication method and grant, and what is left out.

## Status

v0.2, built against Blood 0.0.26. Expect to need a matching version of serotype when you upgrade Blood.

What to know before you rely on it:

- **Nobody has audited it.** Blood says of `std.crypto` and `tls` that they are early, unaudited and not for production. `serotype.jose` adds code of its own where Blood has none: RSA with a private key, AES-CBC, AES key wrap and reading PEM. RSA is blinded, but nobody has measured what it leaks.
- **It is not certified.** `tests/conformance` follows the OpenID Foundation's plans for Basic, Implicit, Hybrid, Form Post, Config, Dynamic, logout and FAPI 2.0. They were written here from the published plans. The Foundation's own suite has been run too, on a machine of our own against 0.2.0: Config, Basic and RP-Initiated Logout in full, and parts of Form Post Basic, Implicit, Hybrid and FAPI 2.0 Security Profile Final (`private_key_jwt`, DPoP and PAR). [What came out](https://dass-blood.github.io/serotype/reference/conformance/#the-foundations-suite) is not a certification, and nothing has been submitted for one.
- **No RSA key generation.** `Jwk.generate` makes P-256, P-384, Ed25519, X25519 and symmetric keys. Make RSA keys elsewhere and load them with `Jwk.from_pem`.
- **Mutual TLS needs help on both sides.** Blood's `http.Client` cannot present a client certificate, so a client has to bring its own HTTP client. Blood's TLS server does not ask for one, so the provider has to be behind a proxy that ends TLS and passes the certificate on in a header. That proxy must [remove the header from what clients send](docs/security.md#client-certificates-from-a-proxy).
- **The provider connects to addresses its clients choose**, for back-channel logout and CIBA. Give it an `http.Client` that [refuses private addresses](docs/security.md#requests-the-provider-makes).
- **0.2 renames things.** `JoseError` is now `serotype.jose.Error` and `RpError` is `serotype.rp.Error`. `SessionStore` has three new methods, so a storage layer of your own needs them: `update_session_auth`, `revoke_client_consents` and `prune_sessions`.

[Security](docs/security.md) has the threat model. [SECURITY.md](SECURITY.md) says how to report a problem.

484 tests cover the seven packages. 95 of them run client and provider against each other through the plans above, and 18 of those try an attack.

## For coding agents

`npx skills add dass-blood/serotype` installs [`skills/serotype/SKILL.md`](skills/serotype/SKILL.md), a short reference for choosing packages, wiring them up and avoiding the known traps.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the checks, and [docs/architecture.md](docs/architecture.md) the design.

MIT, see [LICENSE](LICENSE).
