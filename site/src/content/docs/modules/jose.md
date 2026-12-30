---
title: serotype.jose
description: Sign, verify, encrypt and decrypt JOSE tokens in Blood, and load, generate and publish keys.
---

JWS, JWE, JWK and JWT. The other packages use it for every token, and it works on its own.

## Sign and verify a JWT

```blood
let now = NOW
let key = serotype.jose.Jwk.generate(.P256, serotype.jose.random_entropy()?)?.with_thumbprint_kid()
let claims = serotype.jose.JsonWriter.new()
claims.str("iss", "https://op.example")
claims.str("aud", "api")
claims.int("exp", now + 300)
let header = serotype.jose.JwsHeader { alg: .ES256, typ: .Some("at+jwt"), kid: key.kid.clone() }
let token = serotype.jose.jwt_sign(header, claims.finish(), key)?

let published = serotype.jose.Jwks.new([key.to_public()?])
let policy = serotype.jose.JwtValidationPolicy {
    allowed_algs: [.ES256]
    now_epoch: now
    required_typ: .Some("at+jwt")
    expected_issuer: .Some("https://op.example")
    expected_audience: .Some("api")
}
let verified = serotype.jose.jwt_verify(token, published, policy)?
assert verified.claims.iss == .Some("https://op.example")
```

`allowed_algs` has no default. The verifier decides which algorithms it takes, never the token. `required_typ`, `expected_issuer` and `expected_audience` are optional in the type and rarely should be in your code.

`jws_sign_compact` and `jws_verify_compact` do the same for a payload that is not a set of claims. Detached payloads (RFC 7797) are supported too.

## Encrypt and decrypt

```blood
let recipient = serotype.jose.Jwk.generate(.P256, serotype.jose.random_entropy()?)?
let header = serotype.jose.JweHeader { alg: .EcdhEsA256KW, enc: .A256GCM }
let sealed = serotype.jose.jwe_encrypt_compact(header, std.bytes.of_str("hello"), recipient.to_public()?, serotype.jose.random_entropy()?)?

let policy = serotype.jose.JwePolicy { allowed_algs: [.EcdhEsA256KW], allowed_encs: [.A256GCM] }
let opened = serotype.jose.jwe_decrypt_compact(sealed, recipient, policy)?
assert opened.plaintext.to_str()? == "hello"
```

`jwt_encrypt` signs and then encrypts, and `jwt_decrypt_verify` undoes both. Compression is refused unless the policy allows it.

## Keys

| Function | |
|---|---|
| `Jwk.generate(kind, entropy)` | makes a key: `.P256`, `.P384`, `.Ed25519`, `.X25519` or `.Oct(len)` |
| `Jwk.from_pem(text)` | reads a private key in PKCS#8, PKCS#1 or SEC 1, without a passphrase |
| `Jwk.parse(json)` | reads one key as JSON |
| `key.to_public()` | drops the private half |
| `key.with_thumbprint_kid()` | names the key by its RFC 7638 thumbprint |
| `Jwks.new(keys)`, `Jwks.parse(json)` | a key set |
| `set.to_public_json()` | the document for a `jwks_uri`; private members never appear in it |

RSA keys cannot be generated here. Make one with `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048` and load it. Private key operations with it are [blinded](../../reference/security/#rsa):

```blood
let key = serotype.jose.Jwk.from_pem(pem)?.with_thumbprint_kid()
let document = serotype.jose.Jwks.new([key]).to_public_json()?
```

## Randomness

`random_entropy()` returns bytes for any `entropy` parameter. It is the only function of the package that needs a service, `std.sys.Random`. `std.sys.Random.bytes(32)?` does as well.

## Errors

`serotype.jose.Error` says which check failed: `AlgNotAllowed`, `InvalidType`, `WeakKey`, `InvalidKey`, `MalformedJson`, `MalformedToken` and so on. The exception is `DecryptionFailed`, which never says why.

The supported algorithms are in the [specification tables](../../reference/specifications/#signatures).
