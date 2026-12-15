# #358: the 3DS spike app in an emulator (smoke run)

Done 2026-12-15 in a cloud session. Approach 1 of the budget of 3 worked: Azahar under Xvfb with Mesa's software OpenGL (llvmpipe). No other approach was tried.

## What runs
`ports/3ds/smoke.sh` (after `ports/3ds/build.sh`):

1. Downloads the pinned emulator and checks its SHA-256 (`ports/3ds/pins.env`), then unpacks the AppImage (no FUSE in a container).
2. Reads libctru's 8×8 console font out of `libctru.a` in the pinned toolchain image (SHA-256 pinned too).
3. Builds the pattern variant (`build.sh host-pattern`).
4. Runs three checks. Each starts Xvfb and the emulator with a fresh profile and an empty virtual SD card, presses the emulator's screenshot key (Ctrl+P, through `xdotool`) every 2 s for up to 60 s, and passes as soon as one screenshot passes. The screenshot is the emulator's default layout at native size: 400×480, top screen at (0,0), bottom screen at (40,240).

| Check | App | Assertion |
|---|---|---|
| no-disc | `ff7-3ds-spike.3dsx` (the device build) | All 30 lines of the bottom screen, read back as text, equal the no-disc screen: title, "No disc image found.", the two paths, "START: quit", and nothing else. The virtual SD card then holds exactly `ff7-3ds/`, `ff7-3ds/system/`, `ff7-3ds/saves/` and `ff7-3ds/core.log`. |
| pattern-rgb565 | `ff7-3ds-spike-pattern.3dsx` | The bottom screen says "Test pattern (#358)" and "RGB565 320 x 240". All 96,000 top-screen pixels match the expected picture within 6 levels per channel. |
| pattern-xrgb8888 | the same, with the SD marker file `ff7-3ds/pattern-xrgb8888` | The same, with "XRGB8888 320 x 240": the app's other blit path. |

The pattern is 320×240, centred in 400×240 with black borders: eight 40-pixel bars (red, green, blue, white, yellow, cyan, magenta, and grey 0x8410, which has only the top bit of each RGB565 field set), a black 16×16 square near the top-left corner and a white one near the bottom-right. The source rows are 352 pixels wide with magenta padding, so a blit that ignores `pitch` shows magenta. The tolerance of 6 covers how an emulator widens 5 and 6 bits to 8; any two pattern colours differ by at least 123 in some channel.

The text is read by matching each 8×8 cell against the font exactly; a cell that matches no glyph fails the line.

## Results (measured here)
Emulator: Azahar 2127.1.1, `GL_RENDERER: llvmpipe (LLVM 20.1.2, 256 bits)`, OpenGL 4.5 core, Mesa 25.2.8, Ubuntu 24.04.

| Run | Result |
|---|---|
| `ports/3ds/smoke.sh` on the current app (`ff7-3ds-spike.3dsx` sha256 `3b711090…e85ff`, as on main) | 3 of 3 pass, exit 0 |
| `SMOKE_PLANT=swap-rb` | no-disc passes; both pattern checks fail: "38144 of 96000 top-screen pixels differ from the test pattern: red and blue are swapped; first at (40,0): got rgb(0,0,255), expected rgb(255,0,0)". Exit 1 |
| `SMOKE_PLANT=flip-y` | both pattern checks fail: "1024 of 96000 … the picture is upside down". Exit 1 |
| `SMOKE_PLANT=early-exit` | all three fail: "the emulator took no screenshot (is the app running?)". Exit 1 |
| `SMOKE_PLANT=sd-path` (`ff7_3ds` for `ff7-3ds`) | no-disc fails: `bottom screen line 6 is "in sdmc:/ff7_3ds/"`; pattern-xrgb8888 fails because the marker file is not found. Exit 1 |

The default build is unchanged by this work: the test pattern is behind `#ifdef SPIKE_TEST_PATTERN`, and `build.sh host` gives the same SHA-256 as on main. Tier 1 tests for the checker and the planter (synthetic images, no emulator) are in `ports/3ds/host/test/smoke-check.test.mjs`.

## What the run shows
In this emulator:
- the `.3dsx` loads and starts, and reaches its first screen without a crash (this now includes #357's preset loading and `ndspInit` call, which run before that screen);
- the bottom-screen console prints the expected text;
- the app's SD paths are created where the owner's checklist says;
- the top-screen blit (both pixel formats) puts red, green and blue in the right channels, the right way up, not mirrored, centred, and honours `pitch`.

## What it does not show
- **Nothing about a real 3DS.** An emulator pass is not a device pass; "nothing has run on a 3DS" stays true.
- **Speed.** No timing from an emulator on a cloud CPU means anything for the device.
- **The dynarec.** The no-disc and pattern paths never call `retro_init`, so the core does not run at all. The pattern build links none of the core (the linker drops it: 145,512 bytes).
- **The Luma3DS probe.** Azahar answers `svcGetSystemInfo(0x10000, 0)` with an error ("unknown GetSystemInfo type=0x10000" in its log), as a stock kernel would. Whether Luma3DS answers it, and whether the dynarec then works, is still a device question.
- **The picture format on hardware.** The check holds for Azahar's model of the RGB565 top framebuffer. That model is long established, but it is still a model.
- **Scaled pictures.** Only 320×240 is tested. The paths for pictures wider than 400 or taller than 240 are not.
- **Booting anything through the core** (the issue's optional item 4). Not attempted: it needs a PS1 program on the virtual SD card, and no disc image is used here.
- **Audio output, input mapping, the running stats screen, the CSV log, memory cards, presets changed while running.** None is reached without a disc.
- **The first-screen contents of the top screen in the no-disc run.** Not asserted (the app draws nothing there).

## jsbench in the emulator (one-off, not part of smoke.sh)
`ports/3ds/build.sh jsbench` (#359; sha256 `5e8db262…441a3`) was booted once in the same emulator. It wrote `sdmc:/ff7-3ds/jsbench.txt` on the virtual SD card: QuickJS 2026-06-04, 25 modules, 358,906 bytes of JS, 7 fixture files; conformance 100/100; `result: PASS`; exit code 0. Its timings (load 183.9 ms, `mode` 444.4 µs/call, overlay sample 1938.5 µs/call, executor step 94.6 µs/call, total 2728.3 ms) are emulator timings and say nothing about the device. Screenshots of its bottom screen read back as blank; that was not looked into, so its on-screen output is unverified. The report file is the evidence.

## Notes for whoever runs it next
- The emulator ignores SIGTERM here, so the script sends SIGKILL after 3 s.
- The emulator's update check is turned off in the profile the script writes (it would call `api.github.com`, which the session proxy refuses; the refusal is harmless).
- Qt's `offscreen` platform plugin is not in the AppImage (only `xcb` and Wayland), so a virtual X display is needed.
- Cloud sessions lacked `libopengl0`, `libegl1` and `xdotool`; `SMOKE_INSTALL_DEPS=1` installs them from the Ubuntu mirrors.
- A CI job for this is not included (`.github/` is a protected path); it would be a separate `needs-owner` PR.
