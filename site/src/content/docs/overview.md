---
title: Overview
description: What serotype is, which of its packages to use, and what state it is in.
---

serotype implements OpenID Connect in Blood, for both parties. A Relying Party is an application that lets users sign in with an account they have elsewhere. An OpenID Provider is that elsewhere.

The protocol is written as plain functions. A request goes in as a value together with the time and 32 random bytes, and a value comes out: a response to send, a page to show, or a typed error. Sockets, storage and login pages stay outside.

:::caution[Not for production]
Blood 0.0.26 is pre-alpha. Its `std.crypto` and `tls`, which do the cryptography here, are unaudited, and so is serotype. It has not been certified by the OpenID Foundation.
:::

## Pick your packages

| Package | What it does | Use it when |
|---|---|---|
| [`serotype.jose`](../modules/jose/) | JWS, JWE, JWK, JWT and PEM keys | you only need tokens and keys |
| [`serotype.core`](../modules/core/) | messages and rules both sides share | always; also for a resource server that checks DPoP proofs |
| [`serotype.rp`](../modules/rp/) | the client: builds requests, checks responses | users sign in to your application |
| [`serotype.op`](../modules/op/) | the provider: answers every endpoint | users sign in at your application |
| [`serotype.web`](../modules/web/) | both on Blood's `http`, with login and consent pages | you want less to write |

`rp` and `op` do not need each other. `web` brings both.

## What works

- Authorization code, implicit and hybrid flows, with PKCE
- Discovery, WebFinger and dynamic registration
- PAR, signed and encrypted request objects, JARM, form post
- DPoP, and mutual TLS behind a proxy
- Refresh and revocation
- Introspection, also with signed responses, and JWT access tokens if you turn them on
- Device flow and CIBA
- Logout started by the client, and through the front and back channel; Session Management if you turn it on
- A FAPI 2.0 mode that enforces the Security Profile on both sides

[Specifications](../reference/specifications/) has the tables, down to each algorithm, and the list of what is missing.

## What to know first

- There is no RSA key generation. Load RSA keys from PEM, or use P-256 or Ed25519.
- Blood's `http.Client` cannot present a client certificate. Bind tokens with DPoP instead.
- The provider connects to addresses its clients choose. Give it an `http.Client` that [refuses private ones](../reference/security/#requests-the-provider-makes).
- Access tokens are opaque unless you ask for JWTs. Resource servers introspect them.
- The provider refuses `response_type=token`.

## Next

[Install it](../installation/), then run [the quick start](../quickstart/) or [the demo server](../guides/demo-server/).
