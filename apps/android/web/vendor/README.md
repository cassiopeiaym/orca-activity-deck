# Android Orca runtime bundle

`orca-runtime-web.mjs` packages the Orca v1.4.281 browser cryptography and runtime envelope. It uses upstream `parsePairingCode`, `createPairedE2EEClientHandshake`, `WEB_PAIRED_E2EE_PRIMITIVES`, and `RuntimeRpcEnvelopeSchema`. The corresponding files in the [upstream tree](https://github.com/stablyai/orca/tree/v1.4.281) are under `src/shared/remote-runtime/{pairing,e2ee,rpc}` and `src/renderer/src/web/runtime/security`.

To regenerate, make a temporary entry that re-exports the four symbols from that tag, set the `@` alias to `src/renderer/src`, and bundle with esbuild 0.28.2 using `--platform=browser --format=esm --target=chrome100 --minify --legal-comments=eof`. Install `@noble/hashes@1.8.0`, `tweetnacl@1.0.3` and `zod@4.6.7` in the temporary module root. Licenses ship in the APK under `assets/licenses/`.
