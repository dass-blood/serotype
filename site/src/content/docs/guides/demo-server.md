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
| `--issuer URL` | `http://HOST:PORT/op` | the provider's URL, which must have a path |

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

## Routes

| Path | |
|---|---|
| `/` | the application |
| `/rp/login`, `/rp/login/dpop` | start a sign-in with either client; `?prompt=login` asks for the password again |
| `/rp/callback` | where the provider sends the browser |
| `/rp/refresh`, `/rp/introspect`, `/rp/logout` | what the buttons do |
| `/rp/backchannel-logout`, `/rp/logged-out` | where a logout arrives |
| `/op/...` | the provider; [its endpoints](../../modules/op/#endpoints) |
| `/__health` | says `ok` |

## Read the source

| File | |
|---|---|
| `setup.blood` | keys, users and the three clients |
| `serve.blood` | one `http` server for both sides |
| `main.blood` | the command line |
