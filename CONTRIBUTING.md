# Contributing to serotype

Bug reports and small fixes are welcome as they are. For a new flow, algorithm or option, open an issue first so we can agree on the shape before you write it. If the bug is a security problem, read [SECURITY.md](SECURITY.md) instead.

## Setup

You need [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26) on your `PATH` and Clang, which Blood links with. CI uses Clang 19 on Linux. On Windows you also need the Visual Studio C++ build tools.

```sh
git clone https://github.com/dass-blood/serotype
cd serotype
blood pkg fetch
```

| Path | What is there |
|---|---|
| `pkg/jose/` | JWS, JWE, JWK, JWT and PEM keys |
| `pkg/core/` | messages and rules both sides share |
| `pkg/rp/` | the client |
| `pkg/op/` | the provider and its storage ports |
| `pkg/web/` | both on `http`, with the provider's pages |
| `examples/demo_server/` | a provider and an application in one process |
| `tests/conformance/` | the OpenID Foundation's plans and attacks, against the public API |
| `docs/` | [architecture](docs/architecture.md), [specifications](docs/specifications.md), [security](docs/security.md) |
| `skills/serotype/` | the reference for coding agents |
| `site/` | the [documentation site](https://dass-blood.github.io/serotype/) |

## Checks

Run these from the root. They cover all seven packages.

```sh
blood check --all-errors
blood lint
blood test
```

There are 484 tests, and the unit tests are next to the code in `*_tests.blood`. While working on one:

```sh
blood test -k "PKCE"
```

Run one Blood build at a time in a checkout: a second one cancels the first.

To see a change in a browser, run `blood run serotype.demo.main` and open <http://127.0.0.1:8080/>.

CI runs the same three steps on Linux x86-64 and arm64, macOS arm64 and Windows x86-64, then builds the demo and starts it. It does not start for a change to documentation alone.

### Powers of a package

`blood check` in this workspace does not notice when a package needs a power that a program depending on it from outside has to grant. If you change what a package calls in `std.sys`, or its `caps`, also check it from outside: make a small package that depends on yours, with the manifest from [Installation](https://dass-blood.github.io/serotype/installation/), and run `blood check` there.

### The site

`docs/architecture.md`, `docs/specifications.md` and `docs/security.md` each have a copy on the site, so a change to one needs the same change there. To build the site, with Node 24:

```sh
cd site
npm ci
npm run build
```

Code in the README and the docs should compile. Try it in a package of its own before you paste it.

## Adding to the protocol

Some habits keep this library testable and hard to misuse. [Architecture](docs/architecture.md) explains them.

- Protocol code does no I/O. The time comes in as `now`, randomness as `entropy`, HTTP as `serotype.core.HttpRequest` and `HttpResponse`. Only `serotype.web` calls out.
- Cite the section of the specification next to the rule it asks for.
- Refuse by default. A message with a duplicate parameter, an unknown `crit` or an algorithm that is not on the caller's list is an error, not a guess.
- Secrets are `std.Redacted`. They must not reach an error, a log or a `Debug` output.
- An error to a client says what the client did wrong. What went wrong inside goes into `Outcome.Failed.why`.
- A new check at the provider needs a test that shows the attack failing. Put it in `tests/conformance/src/security_adversarial_tests.blood` if it takes both sides.
- Storage questions that decide a race are one atomic operation of a port that answers `bool`, never a read followed by a write.

The keys in the test files were made for the tests and protect nothing. Do not add others that do.

### A new version of Blood

CI installs Blood from its release archive and compares it with a SHA-256 digest written down in `.github/actions/setup-blood/action.yml`. A version without digests there is refused. To move to another one, add the digest of each of its four archives in the same pull request, taken from a download you have checked.

## Pull requests

- [ ] `blood check --all-errors` and `blood lint` report nothing
- [ ] `blood test` passes
- [ ] new behaviour has a test that fails without the change
- [ ] the README, `docs/`, the site and `skills/serotype/SKILL.md` match the code
- [ ] nothing from `build/` or `site/dist/` is committed

Keep a pull request to one change. Write the commit subject as an instruction ("Refuse empty audiences") and use the body for the reason, if it is not obvious.

## Releases

For maintainers. Set `version` in the seven `package.blood` files, update the tag in the manifests the README, the site and the skill show, merge, then push a matching tag such as `v0.2.0`. The release workflow runs CI, builds the demo server for the four systems, and publishes the archives with `SHA256SUMS.txt`. Starting it by hand on a branch builds the archives without publishing.
