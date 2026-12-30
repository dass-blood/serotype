---
title: Demo server
description: Run a provider and an application in one process, sign in, and look at every message.
---

`examples/demo_server` is a provider and an application that signs in with it, over real HTTP, in one process.

```sh
git clone https://github.com/dass-blood/serotype
cd serotype
blood pkg fetch
blood run serotype.demo.main
```

```text
serotype demo

  Application   http://127.0.0.1:8080/
  Provider      http://127.0.0.1:8080/op
  Discovery     http://127.0.0.1:8080/op/.well-known/openid-configuration
  Devices       http://127.0.0.1:8080/op/device

  Sign in as    alice / alice-pass
                bob / bob-pass

  RSA key       published in RFC 7515: anybody can sign as this provider

Everything is kept in memory. Press Ctrl-C to stop.
```

Built binaries are on the [releases page](https://github.com/dass-blood/serotype/releases). They are not signed, so macOS and Windows may warn about them.

:::note
The passwords are public. Leave the server on `127.0.0.1`.
:::

## Options

| Option | Default | |
|---|---|---|
| `--host ADDR` | `127.0.0.1` | IPv4 address to listen on |
| `--port PORT` | `8080` | `0` picks a free one |
| `--port-file FILE` | | writes the port here once the server listens |
| `--issuer URL`, `--public-url URL` | `http://HOST:PORT/op` | the provider's URL as a proxy in front serves it, which must have a path |
| `--rsa-key FILE` | | signs RS256 and PS256 with the RSA key in this PEM file |
| `--demo-rsa` | on, for an issuer on loopback | signs them with a published key instead |
| `--allow-registration` | off | lets anybody register clients, and fetches the documents they point to |
| `--fapi2` | off | enforces the FAPI 2.0 Security Profile |
| `--session-management` | off | offers `check_session_iframe` |
| `--client1-redirect URL` | | registers `conformance-1` with this redirect URI |
| `--client1-post-logout URL` | | where it may return to after a logout |
| `--client1-jwks FILE` | | its public keys; needed with `--fapi2`, which has no client secrets |
| `--client2-…` | | the same three for `conformance-2` |

With `blood run`, options go after `--`:

```sh
blood run serotype.demo.main -- --port 9000
```

In a script, take a free port and wait for the file:

```sh
serotype-demo --port 0 --port-file port.txt &
until [ -s port.txt ]; do sleep 0.1; done
curl "http://127.0.0.1:$(cat port.txt)/__health"
```

## Things to try

**Sign in.** Open the application and choose a way to sign in. The first client, `demo-rp`, uses a secret and the code flow with PKCE. The second, `demo-rp-dpop`, pushes its request, authenticates with `private_key_jwt`, and binds its tokens to a DPoP key.

The first client can do the same with `response_mode=form_post`, where the browser posts the answer to the application, and with the hybrid flow, where an ID Token comes along with the code and is checked before the code is redeemed.

**Say no.** On the consent page, press Deny. The application gets `access_denied`.

**Refresh, introspect, log out.** The page after sign-in has a button for each. Signing out also ends the session at the provider, which tells the clients that took part in it through the back channel.

**Be a device.** Ask for a code:

```sh
curl http://127.0.0.1:8080/op/device_authorization \
  -d client_id=demo-device -d scope=openid
```

Open the `verification_uri_complete` in the answer, sign in, press Continue and approve. Then collect the tokens:

```sh
curl http://127.0.0.1:8080/op/token \
  -d grant_type=urn:ietf:params:oauth:grant-type:device_code \
  -d client_id=demo-device -d device_code=THE_DEVICE_CODE
```

Until then the answer is `authorization_pending`.

## Run the Foundation's suite against it

The [conformance suite](https://openid.net/certification/) of the OpenID Foundation needs a provider it can reach over `https`, with an RSA key and two clients. Make a key, put a proxy that ends TLS in front of the demo, and start it with the suite's addresses. `ALIAS` is the alias of your test plan:

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out rsa.pem
serotype-demo --port 8080 --public-url https://op.example/op --rsa-key rsa.pem \
  --client1-redirect https://www.certification.openid.net/test/a/ALIAS/callback \
  --client1-post-logout https://www.certification.openid.net/test/a/ALIAS/post_logout_redirect \
  --client2-redirect https://www.certification.openid.net/test/a/ALIAS/callback \
  --client2-post-logout https://www.certification.openid.net/test/a/ALIAS/post_logout_redirect
```

In the plan, enter the discovery URL, `https://op.example/op/.well-known/openid-configuration`, and the clients:

| | Client 1 | Client 2 |
|---|---|---|
| `client_id` | `conformance-1` | `conformance-2` |
| `client_secret` | `conformance-secret-1-000000000000` | `conformance-secret-2-000000000000` |

- The secrets are 33 bytes long because the suite signs an ID Token with them, and `HS256` needs a key of at least 32.
- Both authenticate with `client_secret_basic`. For a test that uses another method, let the suite register its own clients: add `--allow-registration` and choose dynamic registration in the plan.
- For the Session Management plan add `--session-management`.
- For FAPI 2.0 add `--fapi2`, and `--client1-jwks` and `--client2-jwks` with the public half of the keys you give the suite. The clients then use `private_key_jwt` and DPoP.
- Sign in as `alice` when a test asks for a user. She has every claim of `profile`, `email`, `address` and `phone`.

:::caution
Everything about this provider is public: its passwords, its clients' secrets and its source. Take it down when you are done, and trust none of its tokens.
:::

The suite has been run against a deployment of the provider with these two clients, for seven plans, some of them in part. [Conformance](../../reference/conformance/#the-foundations-suite) has the results. serotype is not certified, and nothing has been submitted for certification. If the suite finds something for you, please [open an issue](https://github.com/dass-blood/serotype/issues).

## Routes

| Path | |
|---|---|
| `/` | the application |
| `/rp/login`, `/rp/login/dpop` | start a sign-in with either client; `?prompt=login` asks for the password again |
| `/rp/login/form-post`, `/rp/login/hybrid` | the first client with form post, and with `code id_token` |
| `/rp/callback` | where the provider sends the browser, or has it post to |
| `/rp/refresh`, `/rp/introspect`, `/rp/logout` | what the buttons do |
| `/rp/backchannel-logout`, `/rp/logged-out` | where a logout arrives |
| `/op/...` | the provider; [its endpoints](../../modules/op/#endpoints) |
| `/__health` | says `ok` |

## Read the source

| File | |
|---|---|
| `setup.blood` | keys, users and the three clients |
| `conformance.blood` | the clients and the RSA key for the Foundation's suite |
| `rp_app.blood` | the application |
| `serve.blood` | one `http` server for both sides |
| `main.blood` | the command line |
