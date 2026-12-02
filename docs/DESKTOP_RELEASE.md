# Desktop alpha releases

The desktop release targets are Windows x64 (NSIS installer and portable ZIP), Linux x64 (DEB and AppImage), and Apple Silicon (experimental macOS DMG). The app includes both native Rust executables. Users install neither Rust nor Python for procedural or native neural terrain generation.

## Release each version with GitHub Actions

From a clean checkout, choose the next version and update its release notes:

```sh
node web/scripts/v2_version.mjs 0.3.1
# Edit docs/DESKTOP_RELEASE_NOTES.md for this version.
node web/scripts/v2_version.mjs --check
git add rust/desktop-v2/Cargo.toml rust/desktop-v2/Cargo.lock rust/desktop-v2/tauri.conf.json docs/DESKTOP_RELEASE_NOTES.md
git commit -m "chore(release): desktop 0.3.1"
git push origin HEAD
git tag desktop-v0.3.1
git push origin desktop-v0.3.1
```

The `Desktop V2 release` workflow validates that the tag matches Tauri, Cargo and Cargo.lock, builds on each target OS, tests the native commands and web integrations, recreates the model files from immutable upstream inputs, and checks the packaged resources. It publishes a GitHub prerelease only after all three platform jobs succeed and all artifact checksums pass. A draft is used while uploading, so incomplete uploads are not advertised. The app's existing update checker includes these prereleases.

To build a candidate without publishing, select **Actions → Desktop V2 release → Run workflow**, select the candidate branch, and run it with the default `desktop` target. Download the four artifacts for Windows, Linux, macOS and the shared neural models. Manual runs do not publish a release or tag. The committed workflow must be on the default branch before it appears in the Actions menu.

For a macOS-only candidate, select the `macos-arm64` target. The job checks the DMG checksum and app signature, copies the app from the mounted image, and exercises its WKWebView with a fresh profile. It checks native procedural generation, WebGL map rendering and tilt, project export/import, native neural inference with verified weights, and service shutdown. GPU checks that cannot run on the hosted VM appear as skipped in the job summary. Use `macos-arm64-hardware` for qualification on an Apple Silicon Mac with an interactive login and a self-hosted Actions runner labelled `magna-desktop`. Both GPU checks must pass on that target. The public DMG is signed ad hoc and distributed without Apple notarization.

Keep release tags immutable. If a build fails before publication, fix the branch, bump the version and push a new tag. Re-running a failed job is appropriate for a transient infrastructure error. If draft publication was interrupted after creating the draft, delete only that incomplete draft before rerunning the release job; do not overwrite a published release.

No signing secrets are needed for the unsigned alpha. The workflow uses GitHub's repository-scoped token; only the publication job has `contents: write`. The checked-in Rust toolchain, Cargo and npm lockfiles, Tauri CLI version, upstream source commit, uv checksum and model hashes pin the release inputs. CI records the source commit in each platform's metadata.

## Neural models

`rust/models/neural-earth/desktop-profile.json` specifies the exact supported runtime source commit and the three model files. `web/scripts/v2_neural_release.mjs` downloads the pinned coarse4 and decoder64 checkpoints from the existing Hugging Face distribution, prepares them in Rust, assembles the original packed B75 release bytes, and refuses any output that differs from the supported SHA-256 hashes. Model preparation needs neither a GPU nor Python.

CI attaches `coarse.safetensors`, `base.nf4` and `decoder.safetensors` to the same release as the installers, alongside the model profile, checksums and teacher license. The app downloads them over HTTPS from its own version's release. Each file is streamed to a temporary file, checked for exact size and SHA-256, then committed to the persistent user data directory. An interrupted or corrupt file is downloaded again; completed verified files are reused. Existing models are reverified before inference starts. Sharing the profile directory across app versions avoids downloading unchanged weights again.

The app does not download models at startup. Users can select **Settings → Native neural terrain → Download terrain models**, or start a native neural terrain generation. Progress and errors appear in Settings and generation progress. The service starts on a dynamically allocated loopback port and is stopped with the application. Missing models do not prevent procedural generation.

The 99 MB native climatic base (`native3-base99m-v1`) uses `native-mp-gaussian3-4-v1`, which the current packed-base Rust loader does not understand. Do not advertise it as an installable profile until loading and actual terrain generation pass with its required coarse and decoder networks. Browser caches, Python checkpoints and native model directories are distinct.

## Verification

GitHub-hosted runners have no qualified inference GPU. CI verifies compilation, input validation, transfer integrity, packaging and the Windows app's procedural startup/shutdown. A successful CI run alone does not certify GPU inference or every Linux distribution. Record the actual hardware and package checks in the release notes when qualifying a release.

Useful local checks:

```sh
cd web
npm run typecheck
npx vitest run tests/v2/desktopNeural.test.ts tests/neuralModels.test.ts tests/v2DesktopUpdates.test.ts tests/v2Platform.test.ts
node scripts/v2_portable_test.mjs
node scripts/v2_version.mjs --check
```

After building on Windows, `node scripts/v2_desktop_check.mjs --binary=<absolute-path-to-exe>` opens only that packaged executable with isolated user data, verifies the native procedural backend and optional-module absence, and checks that the owned service stops after closing the window. Run it against the extracted portable package as well when qualifying that package.

For a fresh native neural test, use a separate `MAGNA_RUNTIME_DATA` directory. Download the three model files from the app, generate terrain, close the app, disable network access, reopen with the same directory and generate again. A new generation must have finite heights and valid physical resolution/extent metadata. Test save/reopen and exports using this same candidate app. Preserve user projects and environments during upgrade and uninstallation tests.

## Local packaging

Follow `rust/desktop-v2/README.md` for the general build prerequisites. The sibling `../infinite_map` checkout must contain `native/neural-earth` and `tools/wasm` at the commit in `desktop-profile.json`. CI retrieves this commit automatically. Run `npm ci`, `npm run prepare:v2` and `npm run app:v2:build` from `web/` on the target OS. Models are separate release assets and are intentionally excluded from the desktop frontend bundle.

The Windows installer embeds the offline WebView2 installer. The portable ZIP requires an existing WebView2 runtime and stores data in the user's profile. Linux packages retain an OS/library compatibility baseline; AppImage is not a guarantee of compatibility with every Linux system.

Both Windows packages use the same WebView2 user data folder at `%LOCALAPPDATA%\community.magna-urbis.v2.desktop`. Keep this identifier and path stable across releases to retain the ANGLE and Dawn caches. V2 shows **Preparing graphics** while it links missing default terrain programs in idle time. It records each completed program in the WebView2 profile by backend and display quality. The app, WebView2, installed driver versions and active adapter identify the cache.

On Windows, the app requests ANGLE Vulkan in WebView2 to compile the map's
ground shaders faster. Startup checks the active WebGL2 renderer. If hardware
Vulkan is unavailable, the app reopens WebView2 with its default backend
(usually Direct3D 11), using the same profile. The file
`webview2-default-backend` in the WebView2 user data folder remembers this
choice. Close the app and remove the file to retry Vulkan after updating the
driver or WebView2. Check the active renderer with `?debug=display`. The web
app, WebKitGTK on Linux and WKWebView on macOS use their platform defaults.

When qualifying Windows, check that preparation starts with a fresh WebView2 profile, waits during foreground renders, resumes unfinished programs after an interruption and skips a completed sweep on reopen. Repeat after an upgrade and after switching display quality and backend. Software graphics and WebGL2 without parallel shader compile support skip preparation.
