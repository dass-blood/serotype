---
title: Sign users in
description: Add OpenID Connect sign-in to a Blood web application with serotype.web, from discovery to logout.
---

This guide adds sign-in to a web application that runs on Blood's `http`. You need a client registered at some provider: its identifier, its secret and its redirect URI. [The demo server](../demo-server/) has all of this in a running program.

## Configure and discover

Once, when the application starts:

```blood
/// Everything a site keeps between requests. One per process, behind a lock.
priv struct Login { config: serotype.rp.Config, meta: serotype.core.ProviderMetadata, cache: serotype.rp.JwksCache }

priv fn discover(map_key: std.crypto.SipKey, secret: std.Redacted<str>) -> Login needs { http.Client } fails { serotype.rp.Error, http.ClientError } {
    let config = serotype.rp.Config.new("shop", "https://shop.example/callback", map_key)
    config.client_secret = .Some(secret.clone())
    config.allowed_id_token_algs = [.ES256]
    config.default_scopes = ["openid", "profile", "email"]
    let meta = serotype.web.fetch_discovery(config, "https://op.example")?
    Login { config, meta, cache: serotype.rp.JwksCache.new() }
}
```

The provider's own document says where its endpoints are. `fetch_discovery` refuses one that names a different issuer than you asked for.

## Start

When a user clicks "Sign in", make the URL and remember the transaction:

```blood
priv fn begin(login: Login) -> (str, serotype.rp.AuthTransaction) needs { std.sys.Clock, std.sys.Random, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno } {
    let options = serotype.rp.AuthStartOptions {}
    let (url, tx) = serotype.web.start_authorization(login.config, login.meta, options, serotype.web.now_secs(), std.sys.Random.bytes(32)?)?
    (url, tx)
}
```

Keep `tx` on the server under a random name, put that name in a cookie with `serotype.web.set_cookie`, and redirect to `url`. `AuthStartOptions` has the rest of what a request can say: `scopes`, `prompt`, `max_age`, `login_hint`, `acr_values`, `claims` and more.

## Finish

The provider sends the browser to your redirect URI. Take the transaction out of the store first, so that it serves once, and then:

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

`serotype.web.core_request(req, body, origin, .None)` makes the `HttpRequest` out of the one `http` gives you. Once this returns, start a session of your own. Identify the user by `id_token.iss` and `id_token.sub` together. An email address can change hands, and `email_verified` is only as good as the provider's word.

If the user said no, `accept_callback` fails with `serotype.rp.Error.Provider`, and the code in it is `access_denied`.

## Refresh

Ask for the scope `offline_access` to get a refresh token. The client's registration has to include it, and the `refresh_token` grant.

```blood
priv fn renew(mut login: Login, original: serotype.rp.VerifiedIdToken, refresh_token: std.Redacted<str>) -> serotype.rp.TokenExchangeResult needs { std.sys.Clock, std.sys.Random, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno } {
    let now = serotype.web.now_secs()
    let tokens = serotype.web.refresh_tokens(login.config, login.meta, mut login.cache, original, refresh_token, [], .None, now, std.sys.Random.bytes(32)?)?
    tokens
}
```

`original` is the ID Token from the sign-in; a refreshed one must be about the same user. If the response has a new refresh token, store it before anything else, and forget the old one: a serotype provider takes its use for theft. If the response has none, keep the one you have. That is how a provider in FAPI 2.0 mode answers for tokens bound to a key.

## Log out

End your own session first. Then send the browser to the provider, so that its session ends too:

```blood
priv fn leave(login: Login, id_token: serotype.rp.VerifiedIdToken) -> str fails { serotype.rp.Error } {
    let state = "a-random-value"
    let url = serotype.rp.build_logout_url(login.config, login.meta, .Some(id_token.clone()), .Some("https://shop.example/bye"), .Some(state))?
    url
}
```

Make `state` random and compare it when the browser comes back.

## Hear of a logout elsewhere

If the client registered a `backchannel_logout_uri`, the provider calls it when the user signs out anywhere:

```blood
/// The request to the `backchannel_logout_uri`. `seen` lives as long as the process.
priv fn told_to_log_out(login: Login, mut seen: serotype.rp.JtiReplayCache, req: serotype.core.HttpRequest, now: i64) -> serotype.core.HttpResponse {
    let checked = try { serotype.rp.verify_backchannel_logout(login.config, login.meta, login.cache.jwks, mut seen, req, now)? }
    match checked {
        .Ok(subject) => {
            end_sessions(subject)
            serotype.rp.logout_response(.None)
        }
        .Err(e) => serotype.rp.logout_response(.Some(e.clone()))
    }
}
```

`seen` is `serotype.rp.JtiReplayCache.new(map_key, capacity)`. Make one when the application starts, not one for each request. `subject` has a `sid`, a `sub` or both. Store the `sid` of each ID Token with your session, so you can find it.

## Check a token at an API

An API that receives an access token asks the provider about it. It is a client too, with its own identifier and secret, registered with `introspects_all`:

```blood
/// What an API does with a token it is handed.
priv fn may_read_orders(api: Login, token: std.Redacted<str>) -> bool needs { std.sys.Clock, std.sys.Random, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno } {
    let reference = serotype.core.TokenReference { token: token.clone() }
    let found = serotype.web.introspect_token(api.config, api.meta, reference, serotype.web.now_secs(), std.sys.Random.bytes(32)?)?
    found.active && " ${found.scope ?? ""} ".contains(" orders ")
}
```

If `cnf` in the answer has a `jkt`, the token is bound to a key, and the API must [check a DPoP proof](../../modules/core/#a-resource-server-with-dpop) as well.

To have the answer signed, for a record that the provider said so, use `build_signed_introspection_request` and `verify_signed_introspection_response` from `serotype.rp`. The API needs `introspection_signed_response_alg` in its registration for an algorithm other than the default. If the provider hands out JWT access tokens, the API can [check them by itself](../../modules/core/#a-resource-server-with-jwt-access-tokens).

## Devices without a browser

A program on a terminal or a television asks for a code, shows it, and waits:

```blood
priv fn device(mut login: Login) -> Option<serotype.rp.TokenExchangeResult> needs { std.sys.Clock, std.sys.Random, std.sys.Stdio, http.Client } fails { serotype.rp.Error, http.ClientError, std.os.Errno, serotype.core.OAuthError } {
    let started = serotype.web.start_device_authorization(login.config, login.meta, ["openid"], serotype.web.now_secs(), std.sys.Random.bytes(32)?)?
    std.sys.Stdio.eprintln("Open ${started.verification_uri} and enter ${started.user_code}")
    let schedule = serotype.core.PollSchedule.new(started.interval, started.expires_in, serotype.web.now_secs())
    loop {
        let now = serotype.web.now_secs()
        std.sys.Clock.sleep(std.time.seconds(schedule.next_at - now))
        match serotype.web.poll_device_token(login.config, login.meta, mut login.cache, started.device_code, serotype.web.now_secs(), std.sys.Random.bytes(32)?)? {
            .Authorized(tokens) => return .Some(tokens.clone())
            .AuthorizationPending => schedule.wait(serotype.core.OAuthError.new(.AuthorizationPending, ""), serotype.web.now_secs())?
            .SlowDown => schedule.wait(serotype.core.OAuthError.new(.SlowDown, ""), serotype.web.now_secs())?
            .ExpiredToken | .AccessDenied => return .None
        }
    }
}
```

`PollSchedule` keeps to the interval the provider asked for, and gives up when the code has expired.

## Without `serotype.web`

The same steps are in [`serotype.rp`](../../modules/rp/) as functions that make no calls. The [quick start](../../quickstart/) uses them.
