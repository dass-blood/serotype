---
title: Contributing
description: Set up a checkout of serotype, run the checks, and know what a change needs.
---

The full text is [CONTRIBUTING.md](https://github.com/dass-blood/serotype/blob/main/CONTRIBUTING.md). This is the short version.

## Checks

```sh
git clone https://github.com/dass-blood/serotype
cd serotype
blood pkg fetch
blood check --all-errors
blood lint
blood test
```

You need Blood 0.0.26 and Clang. The checks cover all seven packages. To run part of the tests, use `blood test -k "PKCE"`.

## What a change needs

- A test that fails without it. An attack that takes both sides goes into `tests/conformance/src/security_adversarial_tests.blood`.
- The section of the specification next to a rule that comes from one.
- No I/O outside `serotype.web`. Time and randomness are parameters.
- The README, these pages and the agent skill in step with the code.

For a new flow, algorithm or option, [open an issue](https://github.com/dass-blood/serotype/issues) first.

## This site

It is in `site/` and needs Node 24:

```sh
cd site
npm ci
npm run dev
```

[Architecture](../architecture/), [Specifications](../../reference/specifications/) and [Security](../../reference/security/) are also in `docs/`. Change both.

## Security problems

Do not open a public issue. [SECURITY.md](https://github.com/dass-blood/serotype/blob/main/SECURITY.md) says what to do instead.
