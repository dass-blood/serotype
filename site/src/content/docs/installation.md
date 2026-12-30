---
title: Installation
description: Add serotype to package.blood, with the grants Blood asks for.
---

You need [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26) and Clang, which Blood links with. serotype has no C code. On Windows you also need the Visual Studio C++ build tools.

## Both sides, without the web layer

Leave out `serotype.op` or `serotype.rp` if you need only one:

```blood
Package {
    name: "signin"
    entry: "signin.main"
    deps: [
        Dep { name: "serotype.jose", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/jose" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.core", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/core" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.rp", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/rp" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.op", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/op" }, caps: [.Fs, .Random] }
    ]
    grants: [
        Grant { via: ["serotype.jose", "tls"], caps: [.Fs] }
    ]
}
```

## With `serotype.web`

This also needs Blood's `http`, and `serotype.web` needs the powers of a server and a client:

```blood
Package {
    name: "login"
    entry: "login.main"
    deps: [
        Dep { name: "serotype.jose", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/jose" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.core", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/core" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.rp", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/rp" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.op", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/op" }, caps: [.Fs, .Random] }
        Dep { name: "serotype.web", source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/web" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    grants: [
        Grant { via: ["serotype.jose", "tls"], caps: [.Fs] }
        Grant { via: ["http", "schedule"], caps: [.Clock] }
        Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
        Grant { via: ["serotype.web", "web.http"], caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
}
```

Then, in both cases:

```sh
blood pkg lock
blood check
```

`package.lock` pins the commits. Commit it.

## What the entries mean

**`caps`** are the powers a package may use. The protocol packages open no file. `.Fs` is there because Blood's `tls`, which has the cryptographic primitives, can load certificates from disk. `.Random` is there for one function, `serotype.jose.random_entropy`.

**`grants`** approve powers for packages further down. Blood does not let a dependency pass its powers on quietly. Without the entry, `blood pkg lock` stops with "authority approval required".

**One `Dep` for each package you name.** If your code says `serotype.core.HttpRequest`, then `serotype.core` has to be listed, even though `serotype.rp` already depends on it.

## A client that names nothing but `serotype.rp`

With a single dependency, the powers of the packages below it are granted instead:

```blood
Package {
    name: "app"
    deps: [
        Dep {
            name: "serotype.rp"
            source: .Git { url: "https://github.com/dass-blood/serotype.git", tag: "v0.1.0", path: "pkg/rp" }
            caps: [.Fs, .Random]
        }
    ]
    grants: [
        Grant { via: ["serotype.rp", "serotype.core"], caps: [.Fs, .Random] }
        Grant { via: ["serotype.rp", "serotype.jose"], caps: [.Fs, .Random] }
        Grant { via: ["serotype.rp", "serotype.jose", "tls"], caps: [.Fs] }
    ]
}
```

This stops being enough as soon as you write `serotype.core` or `serotype.jose` anywhere.

## If it does not check

| Message | Reason |
|---|---|
| `authority approval required` | An entry in `grants` is missing. The message names the path. |
| `rejected service_wiring: serotype.jose.random_entropy needs std.sys.Random` | `.Random` is missing in `caps`. |
| `undeclared_dep` | Your code names a package that is not in `deps`. |
| `ambiguous_provider` | Two layers in one `provide` bring the same service. `http.Client.Host` already includes `std.sys.Host`. |
