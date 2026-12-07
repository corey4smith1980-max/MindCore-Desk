# Agent Client Windows Build — Sidecar Requirement

## Build pipeline (agentBuildWorker.js)
- Worker runs as ROOT (mindcore-desk-console service), env from /etc/mindcore-desk/build.env.
- Sets HOME=/home/$BUILD_USER, CARGO_HOME=/home/$BUILD_USER/.cargo, CARGO_TARGET_DIR=/var/cache/mindcore-desk-build.
- Materializes work dir = $CARGO_TARGET_DIR/work/<hash>/ by copying SOURCE_ROOT (only mindcore-desk-agent-client), SKIP: node_modules,target,dist,.git. Writes src-tauri/resources/branding.json.
- Worker only stores last 8KB stderr tail in DB error_message — real rustc/build.rs error often scrolls off. To get true error: reproduce build manually as root with build.env, log to file, grep.
- windows profile: runner=cargo-xwin, target=x86_64-pc-windows-msvc, bundles=nsis, bundleSubdir=nsis, ext=.exe.
- cargo-xwin requires rustup target x86_64-pc-windows-msvc (NOT gnu). Uses rust-lld for lld-link, symlinks clang-cl→/usr/bin/clang in ~/.cache/cargo-xwin (created by root; non-root $BUILD_USER can't overwrite → "Failed to setup clang-cl symlink / Permission denied"). Run worker-context builds as root.

## Sidecar (Phase 55) — KEY GOTCHA
- tauri.conf.json externalBin: ["binaries/mindcore-desk-agent"] → Tauri requires binaries/mindcore-desk-agent-<triple>[.exe] to EXIST at build time.
- build.rs build_go_sidecar() cross-builds Go agent ONLY if sibling source <repo>/mindcore-desk-agent exists (two levels up from src-tauri). In worker work-dir the sibling is ABSENT → "[sidecar] mindcore-desk-agent not found — skipping Go build".
- Therefore the sidecar binary MUST be pre-staged (git-tracked) in mindcore-desk-agent-client/src-tauri/binaries/. Linux one was committed; Windows one was MISSING → windows build failed: "resource path binaries/mindcore-desk-agent-x86_64-pc-windows-msvc.exe doesn't exist".
- FIX: cross-build `cd mindcore-desk-agent && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -ldflags '-s -w' -o ../mindcore-desk-agent-client/src-tauri/binaries/mindcore-desk-agent-x86_64-pc-windows-msvc.exe .` Commit it + scp to prod agent-source binaries/.
- For new target triples, pre-stage the matching sidecar binary the same way.
