# oxifoc slides

RustCon 2026 talk about [oxifoc](https://github.com/okhsunrog/oxifoc), built with
[Slidev](https://sli.dev). The demo runs `oxifoc-core`'s `FocDriver` against a
simulated motor in WebAssembly.

Live: <https://okhsunrog.github.io/oxifoc-slides/>

## Build

Needs Rust with the `wasm32-unknown-unknown` target,
[`wasm-pack`](https://github.com/wasm-bindgen/wasm-pack) and Bun.

```sh
bun install
vp run dev                # http://localhost:3030
bun run build:offline     # dist-offline/oxifoc-slides.html, one file, works from file://
cargo test --release --manifest-path wasm/Cargo.toml
```

Presenter view: add `#/presenter/1` to the URL in a second window.

`wasm/Cargo.toml` pins `oxifoc-core` to a git revision; uncomment its `[patch]`
block to build against a local checkout.
