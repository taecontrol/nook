# Verification

Run `pnpm verify` on Linux from the repository root with the pinned Node and pnpm versions. It stops on the first failure, in this order:

| Command | What it proves |
| --- | --- |
| `pnpm verify:style` | Biome formatting, recommended lint rules, and import order. |
| `pnpm verify:ui` | The web app composes shadcn/ui with theme tokens, static known classes, and the approved component composition rules. |
| `pnpm verify:comments` | No TypeScript or JavaScript file has more comments than the lower of its entries in `scripts/lint/comment-baseline.json` here and on `origin/main`; a file with fewer fails until its entry is lowered, an entry for a deleted file fails, and a lint disable directive fails, so the baseline only shrinks. |
| `pnpm verify:types` | TypeScript checks the app, contract, tooling, and tests. |
| `pnpm verify:complexity` | Classic cyclomatic complexity is at most eight for each authored function. |
| `pnpm verify:migrations` | D1 migrations replay on an empty, already-migrated, and populated previous schema; drift, edited published migrations, and explicit transactions fail. |
| `pnpm test:coverage` | Vitest tests Node policies, the built Worker under workerd, the CLI as real Node processes with private Secret Service, and the web app in Chromium; then `e2e run --strict-cache` runs the deterministic owner journey with zero retries. |
| `pnpm verify:crap` | Complete, current execution evidence gives each scoped function a CRAP score at most eight. |
| `pnpm build` | Vite builds the SPA and esbuild bundles the Worker for workerd and the CLI for Node 26. |
| `pnpm verify:load-time` | The production first screens and navigation fit fixed load-time budgets on a 4G phone network. |

On macOS, `pnpm verify` and `pnpm test:coverage` without `--macos-cli`,
including `--shard=I/10`, refuse before starting host isolation, building,
running verification stages, or changing coverage evidence. Run the full
check on Linux or push and let CI decide. Native macOS suites run only in
CI's `macos-cli` job. Narrow `pnpm test <files>` commands and individual
`verify:*` stages remain available on macOS.

`pnpm test` builds the production target before running Vitest. A narrow run such as `pnpm test tests/worker.test.ts` uses the same HTTP target. After `pnpm test`, `pnpm test:journey` runs the journey against that target, with the same allowlisted environment and host-resource tripwire; strict cache replay and zero retries stay mandatory. `pnpm test:coverage` prepares its own separately instrumented build and needs no prior build. The complete test, coverage, verification, and load-time commands also keep their build, E2E, and browser subprocesses inside the isolation lifecycle.

On Linux desktops where the user systemd manager adopts orphaned processes,
run the unchanged gate inside a private PID namespace. The teardown fixtures
expect an adopted child to have parent PID 1; the user manager otherwise adopts
it under its host PID. This invocation preserves the current UID and adds
process isolation without changing any check:

```sh
unshare --user --map-current-user --pid --fork --mount-proc \
  --kill-child --forward-signals pnpm verify
```

All local identities, signing keys, and issuer responses are synthetic. Linux CLI tests require Node 26.13, `bubblewrap` (`bwrap`), `dbus-run-session`, `dbus-send`, `gnome-keyring-daemon`, and `secret-tool`. CI installs `bubblewrap`, `gnome-keyring`, `libsecret-tools`, and `dbus` in the test jobs. Each CLI fixture creates private HOME/XDG directories, including XDG_DATA_HOME for the encrypted keyring files, and a private bus with no service activation directories, asserts that its address differs from the inherited bus, and unlocks a real isolated keyring before launching the CLI. The daemon runs with `--foreground` alongside `--unlock --components=secrets`: the fixture waits for stdout EOF after initialization, then requires a real store/lookup/clear probe. The background launcher exits before initialization, so its exit is insufficient. Daemon streams are discarded. PATH shims record opener URLs and secret-tool argv, then delegate to the real binaries; the bus-identity shim delegates to the real dbus-send; values travel only over stdin. Missing-service tests deliberately omit the daemon. Fixtures reject bus overrides before every child, clean failed setup, stop the owned daemon and children before removing HOME, and kill any remaining private process group; shutdown has a bounded force-kill fallback. A concurrent fixture regression proves that inherited XDG data remains untouched. The runtime reads asset routing and compatibility settings from `wrangler.jsonc`, binds only to `127.0.0.1`, and takes explicit test bindings. Test port leases stay above Fetch's blocked-port range and outside Linux's ephemeral range. No test reads production credentials or contacts a Cloudflare account. Coverage endpoints and counters exist only in the test build.

The owner normally develops and verifies on Linux. Native macOS acceptance
stays in CI because allowing local Keychain creation would risk the owner's
real Keychain search list or default keychain to save a rare CI run. The
tripwire detects those changes but never repairs owner resources. This
verification rule is recorded in [#87](https://github.com/taecontrol/nook/issues/87).

The macOS CLI acceptance runs only in CI's `macos-cli` job on a disposable GitHub-hosted `macos-latest` runner, with `pnpm test:coverage --macos-cli=I/2`; `scripts/lib/macos-cli-suites.ts` assigns every macOS suite to exactly one of the two groups, balanced by observed suite time. Only that workflow job sets the allowlisted `NOOK_TEST_MACOS_KEYCHAIN_BOOTSTRAP=github-hosted` opt-in. Without it, fixture setup fails with a message pointing to [#87](https://github.com/taecontrol/nook/issues/87); `CI=true` alone never enables creation. Local creation is forbidden on the owner's Mac. Each fixture creates and resolves a fresh temporary HOME, rejects the real owner HOME, and requires an empty user search list and an absent login keychain before creating `Library/Keychains/login.keychain-db` with an absolute path. Immediately after creation, both login and default keychain must resolve inside HOME before any item command or CLI child. No test changes the search list or default, locks, unlocks, deletes, or moves a keychain. Missing and locked states are reproduced with failing/stalling PATH shims. Every child requires the fixture file to exist and the shims to be first on PATH; `open` never delegates to the real opener. Commands and process groups stop before HOME is removed.

The portable `macos-keyring-policy.test.ts` and `macos-boundary-policy.test.ts` suites run on both platforms. They exercise security-command transcripts, malformed metadata, filesystem errors, the observer's read-only command allowlist, and process-registration failure with generation-safe cleanup. They use injected OS responses and test-owned temporary directories. The macOS job also proves the genuine keychain, lock, and subprocess boundaries in its existing native acceptance suites.

`pnpm test tests/mcp-worker.test.ts tests/mcp-handlers.test.ts tests/mcp-transport.test.ts tests/mcp-web.test.ts` proves the remote bucket tools, grant denial, authentication and Origin ordering, sanitized errors, and both observed client protocol revisions. The fetch driver follows Claude Code 2.1.289's 2026-07-28 discovery and Codex 0.160.0's 2025-06-18 initialization, reading JSON and SSE. The Codex transport test restarts workerd between every step and also calls a tool as the first request of an isolate.

The MCP browser test launches the installed Chromium with its own temporary profile and loopback debugging port, then connects Playwright with `noDefaults`. This preserves native tab visibility, which Playwright's default focus emulation otherwise overrides. It verifies an external MCP creation while the real tab is hidden, then exactly one list request and a nested bucket on return, for both fresh and stale cached data. The fixture closes Chromium and removes its profile. The same test runs locally and in CI without a display server or extra dependency.

Vitest's global host-resource tripwire runs for `pnpm test`, `pnpm test:coverage`, and `pnpm verify`, including CI shards. It resolves the real owner with `os.userInfo().homedir`, fingerprints entry names and kinds beneath the owner's keyring directories, and preserves an explicit absent state. Existing keyring file sizes and mtimes are not compared: legitimate owner applications refresh stored credentials while verification runs. A Codex OAuth refresh was attributed to such a change during diagnosis. Added or removed entries, changed kinds, and a directory appearing or disappearing still fail. The Nook configuration directory also compares sizes and mtimes. Teardown names the changed resource and entries without exposing contents, detects leftover processes with temporary CLI HOME or a run-owned keyring/bus daemon, kills those processes after checking PID identity, and reports them; it never cleans owner resources.

On macOS, the tripwire observes the owner’s `~/Library/Keychains`, Nook config, and HOME-scoped lock directory. It records only entry names/kinds and the read-only `security list-keychains -d user`, `default-keychain -d user`, and `login-keychain` results before and after. Existing keychain size/mtime refreshes pass; search-list/default/login path changes, entry changes, and Nook config/lock writes fail. Process inspection reads only `ps -axo pid=,ppid=,pgid=,uid=,lstart=,comm=`. macOS fixture hosts and CLI children launch detached into separate process groups; each known member's PID, start time, group, UID, and run root PID are recorded under temporary HOME and shared by the run’s workers. Cleanup requires the same UID, a PID/start identity absent from the baseline, and membership in a verified group or descent from the run. A group is verified only while an unchanged registered member survives; a recycled group number never authorizes a signal. Known inherited children register before their launcher exits, preserving ownership after reparenting. A leftover in a recorded group without a surviving identity fails the check without sending a signal. Arguments and environment text never authorize termination. PID, start time, UID, and group are checked again before termination. Each Keychain fixture also mirrors its CLI and spawned command identities into a private journal. A shared process factory creates a pending marker before launch, verifies the live leader's parent and detached group, and retires the marker after registration. A fast command that already exited retires it only when a complete kernel snapshot contains neither its PID nor any member of its group; no signal is sent. Failed registration or an interrupted launcher leaves the marker, and journal readers reject it by name even when it is a directory or symlink. The fixture's close operation selects only verified groups in its journal, stops adopted children, and waits for their disappearance before removing HOME. It never uses the common runner ancestry to close an individual fixture, and preserves HOME when registration, ownership, or termination cannot be proved. Synthetic tests prove path redirection, metadata exclusion, symlink handling, kernel metadata, adopted descendants, misleading argv/environment values, recycled groups, pending registrations, and baseline preservation.

The Linux observer does not contact D-Bus, including private buses, and has no Secret Service fingerprint. In Ubuntu's systemd 255, `busctl get-property` ignored `--auto-start=no` and activated gnome-keyring, creating the owner keyring directory on a fresh runner. Replacing it with a non-activating `Properties.Get` call was also unsafe: during verification on 2026-10-05 at 10:01:34, the owner's gnome-keyring daemon aborted with SIGABRT in its property handler after a client disconnected, consistent with the observer's short timeout. Even read-only calls can harm the service. The filesystem observer cannot detect changes to items inside an existing keyring file; prevention comes from the allowlisted child environments, explicitly unavailable default bus, and private-bus fixtures. A shared bubblewrap launcher now prevents private-keyring hosts, CLI processes, their daemons and shims, and activation-bus daemons and controls from reaching those filesystem resources.

The test runner and every host-touching child use environments built from an explicit allowlist, with temporary HOME and all XDG directories. Parent bus, keyring, credential, display, and arbitrary environment variables do not propagate. An explicit unavailable bus address prevents implicit discovery of the owner's bus; private-keyring fixtures replace it with their own bus. The owner's HOME is rejected as a temporary HOME. `NODE_OPTIONS` is accepted only as an explicit fixture injection; coverage output paths are supplied explicitly. Directory overrides must stay inside temporary HOME, except the documented CLI config fallback. Chromium gets a fresh temporary profile, `--password-store=basic`, `--use-mock-keychain`, `--disable-extensions` (so extensions the host installs system-wide never open tabs), and no owner bus. The E2E engine runs under the same isolated caller environment and uses Playwright's basic/mock defaults. Regression tests inspect the real CLI, daemon and browser launch environments, deliberately mutate a fake owner tree to prove the tripwire fails while same-name keyring metadata refreshes do not, prove filesystem observation cannot activate a reachable synthetic service, and terminate a synthetic orphan.

Every host-touching fixture starts through `tests/support/sandbox.ts`, with no unsandboxed fallback. The sandbox uses `--unshare-user --unshare-pid --unshare-ipc --die-with-parent --new-session --clearenv`, supported by bubblewrap 0.9.0 and later. It sets exactly the allowlisted `testEnvironment` output; `/usr/bin/env --unset=PWD` removes the variable bubblewrap adds before executing the child. Read-only mounts at identical host paths are `/usr`, `/etc`, the resolved Node installation directory, and the repository; `/bin`, `/lib`, `/lib64`, and `/sbin` link into `/usr`. `/proc` and `/dev` are private pseudo-filesystems. `/tmp`, `/home`, and `/run` are empty tmpfs mounts, with an empty owner HOME and `/run/user/<uid>`; only parents of allowlisted mounts appear beneath them. The fixture HOME is bound read-write after the repository, including when `tempRoot` sits within it. libdbus accepts a bus socket path of at most 99 bytes and `sockaddr_un` at most 107, so a HOME too deep for `HOME/bus` or the keyring control socket, such as one beneath a long checkout, keeps both sockets in a short private `/tmp/nook-sockets-*` directory, also bound read-write and removed with the fixture. `HOME/bus` links to that bus, and the private-bus check accepts only the address its HOME designates. Only coverage runs additionally bind `.local/verification/coverage` read-write for CLI execution evidence. Closing the fixture stops its sandbox process group; the PID namespace and `--die-with-parent` stop remaining descendants even after forced termination.

Linux cleanup owns fixture HOME paths registered by its run or beneath its isolated HOME. A foreign run tag defeats apparent ownership, and the daemon ancestry fallback stops at an ancestor tagged for another run. Baseline PID/start generations remain protected.

On Ubuntu 24.04 with restricted unprivileged user namespaces, load the versioned [nook-bwrap AppArmor profile](../../.github/apparmor/nook-bwrap) after installing bubblewrap:

```sh
sudo apparmor_parser -r .github/apparmor/nook-bwrap
```

The profile grants `userns` to `/usr/bin/bwrap`. Ubuntu 26.04 ships and loads its own, stricter `bwrap` profile (`/etc/apparmor.d/bwrap-userns-restrict`), which `sudo aa-status` lists as `bwrap`. It already allows the user namespace and removes all capabilities from the programs bwrap starts. Two profiles attached to `/usr/bin/bwrap` conflict, the kernel attaches neither, and bubblewrap fails with `setting up uid map: Permission denied`. Where `bwrap` is listed, do not load `nook-bwrap`; unload it with `sudo apparmor_parser -R .github/apparmor/nook-bwrap`.

CI's `tests` job runs on `ubuntu-26.04` and relies on the distribution profile; its only privileged command installs packages. Both setups leave the global restriction and Chromium's AppArmor policy intact. Missing bubblewrap or a denied UID map fails setup with installation/profile instructions and removes the fixture HOME; tests never skip or retry outside the sandbox.

The network namespace is shared so the CLI reaches workerd at its actual `127.0.0.1:<port>` origin and retains its abstract-socket session-lock semantics. Consequently, host abstract Unix sockets remain reachable. Neither the observed Omarchy owner bus nor CI uses an abstract D-Bus address; filesystem session-bus sockets remain absent. This is a deliberate limit of the isolation boundary.

Escape probes first use only `stat`/`statfs` metadata to require absent owner keyring/configuration/bus paths and tmpfs mount parents with no unexpected entries. [Linux tmpfs directory sizes](https://github.com/torvalds/linux/blob/master/mm/shmem.c) account for the two dot entries and 20 bytes per child, allowing that check without listing owner paths. A failed gate exits before any write or connection. Positive probes write only to the sandbox's tmpfs and read only a synthetic unbound host sentinel; negative controls expose a synthetic owner tree inside bound fixture HOME and require it to remain unchanged. The existing filesystem tripwire and orphan detector remain active on every run.

Run independent test and verification commands sequentially within one checkout because their build and coverage outputs are shared. Process cleanup is scoped to each run on both platforms. Vitest workers within one invocation share that lifecycle; CI shards use separate machines.

Linux CLI fixtures register their temporary HOME in a private journal for the isolated run before starting any process, including when a test supplies its own temporary root. Cleanup requires a process generation absent from the baseline and rejects a conflicting run tag. A registered HOME still identifies an adopted fixture after its environment tag disappears; the shared `nook-cli-` prefix alone never authorizes a signal. Invalid journal records fail cleanup before it sends signals. Normal workers whose HOME equals the run HOME remain protected. `host-run-ownership.test.ts` proves these distinctions with injected process observations and real, serialized teardown of synthetic runs, including preservation of foreign fixtures and generation checks before termination. Keeping run identities in the journal preserves the short HOME and its private D-Bus socket path.

## Coverage and CRAP

The coverage inventory starts from original TypeScript and TSX, including files no test imports. [coverage.config.json](../../coverage.config.json) defines the scope: CLI, Worker, web, contract, and the Node policy modules in `scripts/lib`. Script entry points are orchestration and are covered by command and workflow acceptance checks; every authored script function still enters the complexity check. Unconfigured executable extensions fail inventory validation.

Unchanged CLI-generated shadcn components and their mobile hook are recorded by SHA-256 in [generated-components.json](generated-components.json). Changing one fails the inventory until it enters authored scope. The generated primitives retain their standard internal styles; authored composition still obeys all six UI rules. Declarations and dependencies do not enter authored coverage.

The grant checklist uses the CLI-generated shadcn Checkbox with the already installed Radix dependency. ItemDescription is authored scope: its `truncate` prop defaults to the original two-line presentation, while Machines disables truncation to display the complete grant. Neither the UI rules nor coverage gates exempt that change.

Istanbul instruments original sources before Node execution, CLI child-process bundling, Worker bundling, and browser compilation. The CLI test entry records its counters at process exit without recording arguments, environment values, or command output. The CLI execution seam is required whenever CLI sources enter the inventory. Coverage artifacts in `.local/verification/coverage/` include a zero baseline, each seam's loaded-module hashes and counters, and a manifest of artifact hashes. Source identity includes app, contract, tooling, tests, documentation, workflows, configuration, and the lockfile, using repository-relative paths so a clean export and a CI shard agree.

CRAP rejects a missing baseline or seam, empty or unexecuted seam observations, stale source, unknown modules, incompatible counter maps or shapes, and altered artifacts. Coverage is the fraction of the function's own statements executed, excluding nested functions. A statement-free function uses its function counter. Classic complexity counts decisions independently for each function. The score is `complexity² × (1 − coverage)³ + complexity`.

CI runs the five static commands, ten `pnpm test:coverage --shard=I/10` jobs, two macOS CLI coverage jobs, and a final job. Each platform job uploads its manifest and artifacts; the final job requires the distinct indexes `1/10` through `10/10`, `macos-1/2` and `macos-2/2`, identical source identities and baselines, and intact artifact hashes before CRAP, build, and the load-time check. Every coverage job retains its fifteen-minute timeout. The timing stage runs alone after test jobs finish. It needs no Cloudflare secrets.

Vitest assigns Linux shards from measured suite times, not its filename hash, which let two slow CLI suites share a shard while others idled ([#93](https://github.com/taecontrol/nook/issues/93)). `vitest.config.ts` gives each file to the shard with the least estimated work, longest first, and every job starts its slowest files first; the macOS groups use the same order. `scripts/lib/test-timings.json` holds each suite's median CI seconds per platform, because macOS-only suites take minutes on macOS and nothing on Linux. A suite missing from the table counts as the median suite, so a new file never breaks sharding; refresh the table after suites grow or split with `node scripts/test-timings.ts <run-id> ...`, using green Verify runs. `tests/test-shards.test.ts` proves every test file lands in exactly one shard.

## Browser evidence and budget

The shell suite renders all five accepted states at 1440×900 and 390×844 in both light and dark. It checks horizontal overflow, card bounds, rendered email line breaks after allowed separators, the enabled Memory and Vault links, mobile Sheet behavior, and the full-email dropdown with the Access logout destination.

Screenshot captures are delivery evidence, not a check. Fidelity to a chosen prototype is judged once, when the change that implements it is delivered: run the matching suite, compare its PNGs with the reference named in that feature's section below, and attach them to the pull request. `pnpm captures` runs every `tests/captures/*.capture.ts` suite with the same build, host isolation, synthetic owner, and genuine Worker/D1 data as `pnpm test`; `pnpm captures tests/captures/vault.capture.ts` runs one. PNGs are written to `.local/verification/screenshots/`. Neither `pnpm verify` nor CI runs the captures, so a suite may need updating before it is used. Behavior that must not regress, such as horizontal overflow at both viewports, uncaught page errors, and loading or failure states, is asserted by the functional suites instead.

The owner journey uses a recorded `agent.act` to create `work/acme`, followed by an exact locator proving nesting inside `work`. Local recording uses the owner's ChatGPT subscription through `e2e/oauth/chatgpt`; credentials are never copied. Committed `.e2e/cache/` recordings replay in CI with `e2e run --strict-cache` and zero retries or model calls. Reports, logs, videos, and failure artifacts stay ignored and are uploaded on CI failure.

`tests/captures/buckets.capture.ts` captures nine states at both viewport sizes, in light and dark: typical, fresh, deep-and-long, loading, load-error, ancestor preview, invalid path, delete confirmation, and after creating `work/acme`. Scenario controls and stubs are test fixtures and never enter the product.

Bucket observers in Buckets, Memory, Vault, and CLI authorization preserve the shared optimistic list while a bucket write is pending. Intent, remount, tab refocus, and authorization recovery defer server reads until the write settles. The Vault and authorization bucket-refresh regressions hold real POST and DELETE requests before they reach the Worker and use native tab visibility changes. Authorization recovery also proves that the Worker rejects a not-yet-created grant, the optimistic choice survives that rejection, and approval succeeds after the bucket is committed. Server-side grant validation remains mandatory.

`pnpm test tests/machines-worker.test.ts tests/machines-cli.test.ts tests/machines-migration.test.ts tests/machines-web.test.ts tests/load-time.test.ts` proves machine management (issue #32, examples E1–E25). The built Worker lists approvals with opaque, credential-independent identifiers, records last use in its authenticating `UPDATE … RETURNING`, and revokes by identifier. Tests prove duplicate-name isolation, idempotent revocation, missing/wrong-owner Access denial, foreign-Origin denial, subtree-grant denial through a restricted principal using the built handler under workerd, and exclusion from the machine bypass. Private diagnostics remain credential-free on genuine D1 failures. The D1 decorator enforces one statement for listing, one for authentication plus last use, and one batch for revocation. The Worker suite brackets each authentication to prove last use falls within its request. Real CLI processes log in through the private Secret Service and prove the exact invalid-token reconnect message after owner revocation; `cli-login.test.ts` and `macos-cli.test.ts` own logout. A migration test upgrades existing duplicate approvals without losing credentials or approval dates; their last use starts as null.

The Machines browser tests seed real D1 approvals and fix Chromium's clock to `2026-10-05T15:00:00Z`. They prove activity grouping and ordering, the exact thirty-day boundary and idle-page regrouping, complete mobile names, confirmation and keyboard focus, truthful pending/success/failure feedback, rollback and retry, and cancellation of stale focus/intent reads across route remounts. Delayed network responses still come from the built Worker; failures use real aborting D1 triggers or an unavailable table. A committed DELETE followed by a lost response proves that an unconfirmed outcome never claims the token still works and can be resolved with an idempotent retry. Migration coverage also inserts using the previous Worker's four-column writer after applying 0004, proving that approvals issued during rollout still acquire independent public ids and remain revocable.

`pnpm captures tests/captures/machines.capture.ts` captures forty viewport PNGs at 1440×900 and 390×844 in light and dark: typical, single-new, empty, many-long, loading, load-error, confirm, revoking, revoked, and revoke-failed (E26). Six supplementary full-page PNGs expose the entire typical mobile list and all many-long rows. The `machines-*` files live in `.local/verification/screenshots/`. Compare layout, grouping, facts, and feedback with the accepted B “Stale first” reference; the reference's scenario selector is excluded from the product. All captures use the synthetic owner, a temporary browser profile, and genuine Worker/D1 data and writes. The reconnect command always uses the runtime's actual origin.

The load-time stage uses Chromium against the uninstrumented production build and the same local runtime with the synthetic owner. A per-context loopback HTTP proxy applies 9 Mbps down and 3 Mbps up across all of the page's connections, with one shared byte scheduler in each direction. It delays forwarding each request by 85 ms, including requests on reused connections; this is a per-request delay, not 85 ms in each direction or only at connection setup. Chromium uses the proxy even for loopback destinations, preserving the app's origin, cookies, and Origin/Host headers. Closing the context or browser stops the listener, pending timers, and both sides of its sockets. Cache remains disabled through DevTools, with no CPU throttling. DevTools network emulation is deliberately unused: it intermittently left Chromium's HTTP/1.1 sockets unread and requests pending after workerd had answered (#101). Each result is the median of five runs. A cold `/cli/authorize` must show the terminal-code field within 1000 ms. A cold `/` must show the signed-in owner's email within 1000 ms; a cold `/buckets` must show outline rows within 1000 ms; a cold `/machines` must show machine rows within 1000 ms. From Home, after hovering Buckets or Machines until intent preloading settles, each navigation must show its rows within 100 ms. On `/audit`, after opening the details of the genuine use that reports an agent session and hovering "Activity in this session" until intent preloading settles, the session filter must show that use as the only entry, with `session` in the URL, within 100 ms. `audit-load-time.test.ts` runs that measurement on the built product and checks, in the page at the moment the clock stops, the URL and the single listed entry. The Machines measurements use a 390×844 viewport, one synthetic approval in D1, and the same fixed network profile. Missing, malformed, or over-budget machine samples fail independently. Constants live in `scripts/lib/load-time.ts`. `load-time.test.ts` drives every measured screen through one table: each accepts its exact budget, fails alone with its own label when over it, rejects missing samples, and prints its own median. Browser marks measure rendered screens across animation frames, excluding automation round trips. Medians, individual samples, and cold-open gzip bytes are printed; bytes are diagnostics and never gate.

Intent navigation tracks requests from before its starting page loads through hover, then requires a fresh 500 ms without active requests before clicking. A previously reached document `networkidle` state cannot satisfy that wait. Completed and failed requests release the tracker, which has a bounded 15 s wait and removes its listeners on exit; the unfinished-preload test injects a 1 s bound. `load-time-browser.test.ts` holds the real bucket preload after Home is already idle and measures the interval from response completion to the navigation click. The 100 ms navigation budget begins at that click and remains unchanged. `phone-network.test.ts` observes per-request latency, aggregate concurrent download/upload bounds, uncached server reads, origin and cookie preservation, and proxy cleanup, including an unfinished response and failed setup.

`tests/captures/cli.capture.ts` captures twelve states at 1440×900 and 390×844 in light, plus pending, approved, and expired in dark. Thirty `cli-authorize-*` PNGs and a mobile brand-focus capture are written to `.local/verification/screenshots/`. The chosen Enter-the-code prototype is the fidelity reference. Checking stays on step one as recommended by the judge; the brand focus ring remains within the mobile viewport and long names wrap below the input. Focus captures disable animations so the ring has settled. `tests/cli-*.test.ts` proves accepted CLI login examples; local evidence does not establish hosted Access behavior.

Session concurrency tests run overlapping real login/logout processes against one private keyring, including different config directories and a held keyring deletion. A Linux abstract socket coordinates credential-changing commands for the same user and actual Secret Service bus ID, obtained by the real `dbus-send`; it carries no credential and disappears on process exit. Private-bus aliases omit guid, escape the path, use a symlink, or add a failed fallback address; each proves the same bus ID before running the CLI. On macOS, real CLI concurrency tests use an empty HOME-scoped `session.lock` opened with `O_EXLOCK | O_NONBLOCK`; another config directory shares that lock. SIGKILL and denied-login tests prove subsequent commands can proceed on both platforms. D1 failure tests use real aborting SQL triggers to prove rollback and retry of creation, approval, exchange, and revocation. Request-time assertions bracket the creation call so a shifted ten-minute deadline cannot pass by preserving only the difference between stored timestamps. Approval retries prove that retrying Deny never grants access, including with an empty machine name.

The race suite decorates the genuine D1 binding used by the built Worker, pausing after reads or before and after atomic batches. It forces overlapping decisions, one-time exchanges, and immutable deadlines passing during delayed writes. Checkpoint observers receive fixed labels only, never SQL, bindings, rows, or credentials. Expiry predicates evaluate the database clock when the write executes. Failure and recovery tests keep command and HTTP diagnostics private even when a credential-leak regression fails.

Worker coverage capture uses Miniflare's runtime-owned HTTP dispatcher before disposal. It does not share the public test-client connection pool. The lifecycle regression forwards a genuine Worker response through a loopback server that closes reused client sockets and proves that capture still records the real counters. A malformed coverage response still fails the run and releases workerd and its port lease. Collection and acceptance requests have no retries.

The Node MCP fixture closes each HTTP/1 POST connection explicitly. A denied request can return before its body is read, after which workerd closes the connection; native Fetch can otherwise reuse that socket before observing the peer shutdown. This race was reproduced on the base revision during CI diagnosis. The fixture preserves the observed MCP headers and payloads, real HTTP responses, and all authentication and Origin assertions, with no retries or timeout exceptions.

## Machine bucket grants

`pnpm test tests/machine-grant-approval.test.ts tests/machine-grant-mcp.test.ts tests/machine-grant-cli.test.ts tests/machine-grant-web.test.ts tests/load-time.test.ts` proves issue #6's automated examples E1–E22 and E24–E32. Approval runs through the real owner API, normalizes and persists roots, rejects malformed, empty and nonexistent grants, and leaves failed requests pending. A checkpoint deletes the selected bucket immediately before the approval batch. The conditional write and existence check share that atomic batch.

The MCP fetch driver points at `/api/machine/mcp` and tests the complete deep-grant operation table, including ancestors, `me`, absent paths and prefix lookalikes. It proves all-bucket equivalence to owner MCP, both observed protocol sequences across fresh isolates, the credential and Origin boundaries, revocation, last use and private D1 failures. Authentication plus last use is one D1 statement; bucket tools reuse the owner's operations and statements.

Real CLI processes use the private Secret Service fixture to prove the single JSON-line helper format, authentication with those headers, empty stdout and stderr guidance on failure, exact grant descriptions, zero HTTP requests from the helper through a counting proxy, and absence of plaintext token files. Synthetic tokens remain inside the fixture and diagnostic assertions never print them. Browser tests use genuine D1 buckets and approvals for selection, parent coverage, all/limited restoration, empty grants, delayed and failed loads, retry retention, stale bucket choices, grant summaries and mobile wrapping. Network delays gate real Worker responses; no scenario selector enters the product.

The load-time stage adds five phone-network samples for code acceptance to the rendered, preloaded approval tree. Its median must be at most 100 ms. Step one requests buckets before lookup; step two uses the same cached query with no extra loading screen. Existing cold-open and navigation limits remain mandatory.

`pnpm captures tests/captures/machine-grant.capture.ts` records the 12 accepted Inline tree scenarios at 1440×900 and 390×844 in light and dark. The `machine-grant-*` viewport and full-page PNGs live in `.local/verification/screenshots/`. Compare them with reference A in `.work/prototypes/machine-grant/candidates/inline-tree/shots/`, accounting for DECISION.md's production corrections. Local synthetic-credential evidence does not establish hosted integration with both real clients.

## Machine access expiry

`machine-expiry-worker.test.ts` exercises all five approval lifetimes and the
D1 approval window, absent/invalid lifetime payloads, every machine HTTP route
and MCP, byte-identical revoked errors, unchanged last use and audit, retained
expired rows, private output and live grants that deny another bucket. Its
boundary probe sets expiry and invokes authentication within a single SQLite
step, where D1's `now` is stable: equality is rejected and one millisecond of
remaining access is accepted. Expiry fixtures use D1-relative writes without
sleeping or replacing the authentication clock.

`machine-expiry-cli.test.ts` uses real CLI processes and private keyrings for
local-time recovery, identity, expired logout and the delivery-base CLI's
released decoding. `machine-expiry-compatibility.test.ts` builds the actual
Worker from `1927803`, including its contract, and exercises it on the current
schema before switching the same database to the new Worker.
`machines-migration.test.ts` upgrades populated previous approvals to NULL
expiry, and `buckets-migrations.test.ts` runs the migration replay/drift verifier.
`machine-expiry-web.test.ts` uses Chromium for the Select, approved expiry,
Expired group, immediate Remove, live confirmation and idle expiry transition.
A timer observer requires a 90-day expiry to be clamped below the signed
32-bit timeout limit. `pnpm captures tests/captures/machine-expiry.capture.ts`
records request, approved, Machines and removed states at both capture sizes
and themes.

Existing exact identity/list/payload assertions add only the new expiry fields,
line and default lifetime. The historical machine-schema fixture replays 0015
alongside its earlier machine migration. Existing access, revocation, privacy,
request-count and timing assertions retain their contracts.

## Editing machine access

The owner saves an approved machine's grant through `PUT /api/machines/:id/grant`
with `{ grant, previous }`. One conditional UPDATE and its classification read
share a D1 batch. A stale writer receives `MachineAccessChanged` and the current
grant; an identical retry succeeds. No migration, token replacement, login, or
audit entry is needed. Authentication reads the updated grant on the next request.
Every requested root must exist, including a descendant covered by a requested
ancestor when normalization collapses the stored grant.

| Examples | Evidence |
| --- | --- |
| E1 | `machine-access-worker.test.ts` preserves identity, credentials, dates, and duplicate-name approvals; `machine-grant-cli.test.ts` proves the next real `whoami`; `machine-grant-mcp.test.ts` proves newly granted writes in both protocols. |
| E2 | The same CLI and MCP suites deny a removed root while retaining the other root. |
| E3–E10 | `machine-access-worker.test.ts` covers normalization, validation at the batch boundary, lost-response retries, stale writers, revocation, owner/Origin boundaries, and credential-free failures and logs; `owner-guards.test.ts` denies a subtree principal before D1. |
| E11–E15 | `machine-access-web.test.ts` covers optimistic rows and stable positions, keyboard focus, every save failure and recovery, disabled/empty drafts, deleted roots, loading retry, and approval/deployment guidance. |
| E11–E12 cache races | `machine-access-cache.test.ts` holds genuine reads and writes to prove machine-action exclusivity, cancellation of stale reads, and immediate application of the successful machine response before recovery can conceal a cache defect. |
| E11–E13, E17 editor recovery | `machine-access-editor.test.ts` proves keyboard intent, stacked phone actions, native body scrolling, All-to-limited and ancestor effects, usable pending focus, early native reopening, and fresh choices after real bucket failures. |
| E16 | `tests/captures/machine-access.capture.ts` captures all eight accepted Side sheet scenarios at 1280×900 and 390×844, including pending writes, outcomes, retries, long names, and stacked phone actions. |
| E17 | The Worker suite enforces one batch; the browser suite proves lazy intent preloading and write-gated refresh; `machine-access-load-time.test.ts` independently observes native frames and visibility to prove that timing waits for a rendered, checked tree and fresh intent-preload quiet. `load-time.test.ts` and `pnpm verify:load-time` enforce five-sample medians for cold Machines (1000 ms), intent navigation (100 ms), and the preloaded checked editor tree (100 ms). |

The `machine-access-*` PNGs live in `.local/verification/screenshots/`. Compare them with
`.work/prototypes/machine-access/selected/screenshots/`; scenario controls and
the prototype's save stub do not enter production. Every write and rejection
comes from the built Worker and genuine D1, under the existing synthetic owner
and temporary Chromium profile.

The bucket list and editor chunk load only on Edit access intent. Access saves
and revokes share the Machines write gate. Sheet adds an explicit `instant`
opening-motion variant for the 100 ms editor budget; its default slide remains
unchanged. Sheet now enters authored coverage rather than the generated inventory.
Confirmed save feedback settles before its recovery list completes. A deleted
stored root is excluded from the live draft, including when the bucket list
refreshes during editing. The current-grant summary scrolls within a bounded
region so long valid grants keep the checked tree and fixed footer reachable.

## Vault storage and discovery

The Vault acceptance suites exercise the built Worker, migrated D1, genuine Access assertions, both observed MCP protocols, real CLI processes, and Chromium. Each runtime receives a random synthetic 32-byte `VAULT_KEY`; no owner credential is read. The private Linux and macOS keyring fixtures remain the CLI boundary, and `vault-cli.test.ts` runs in both platform jobs.

| Examples | Evidence |
| --- | --- |
| E1–E11, E7a, E26 | `vault-worker.test.ts`: independent Node WebCrypto decrypts D1 envelopes; UTF-8 limits, validation, row preservation, versions, bucket emptiness, missing key, owner/Origin boundaries, and private failures. |
| E12–E16 | `vault-mcp.test.ts`: nearest-to-`me` ordering, names-only discovery, both protocols, subtree grants, forbidden-before-existence behavior, and the Nook-only machine HTTP route. |
| E17–E18 | `vault-cli.test.ts`: plain-text listing, usage and reconnect errors, ancestors, an empty installation, and credential exclusion. |
| E19–E22 | `vault-web.test.ts`, `vault-web-recovery.test.ts`, `vault-web-key-change.test.ts`, `vault-web-gc.test.ts`, and `vault-web-manual-refresh.test.ts`: outline and mobile navigation, optimistic confirmed writes, duplicate handling, destructive confirmation, no settled values in DOM/Query/mutation state, invalid drafts, definitive retries, unconfirmed reconciliation against concurrent writers and a disappearing key, cache retention across submissions and navigation, refresh ordering around pending writes, concurrency messages, and Buckets' secret blocker. |
| E23 | `load-time.test.ts` and `pnpm verify:load-time`: mandatory five-sample medians, cold `/vault?bucket=work/acme` within 1000 ms and preloaded Home-to-Vault navigation within 100 ms. |
| E24 | `tests/journeys/owner.e2e.ts`: deterministic locators create a secret and prove that only metadata remains. The existing `agent.act` recording still replays with strict cache and zero retries. |
| E25 | `tests/captures/vault.capture.ts`: 52 viewport PNGs at 1440×900 and 390×844 in both themes, plus four full-page many-long PNGs. |
| E27–E28 | `vault-writes.test.ts`: stable-id replays, D1 failures before/after commit, concurrent writes, deleted-and-recreated names, bucket-delete races, one-batch budgets, and per-operation grant denials before SQL. |

`vault-keyring.test.ts` additionally proves non-extractable keys, raw-byte fingerprints, exact UTF-8 opening, independent AES-GCM decryption, path binding, and fixed errors for unusable envelopes or keys.

The `vault-*` PNGs live in `.local/verification/screenshots/`. Compare them with the chosen A “The tree is the address” reference: typical, fresh, bucket-empty, many-long, loading, load-error, create, create-invalid, create-duplicate, created, replace-confirm, delete-confirm, and write-failed. Captures use genuine Worker/D1 metadata and writes; loading gates a genuine request and load-error uses an unavailable table. The definitive write-failed capture removes the synthetic encryption key and shows `VaultNotConfigured`, preserving the accepted distinction from an unconfirmed storage failure. No scenario selector enters the product, and write feedback has one live region.

After any unconfirmed attempt, every negative response keeps the submission pending until a successful list reconciles the write id against the current version. The key-change regression covers create and replace, both committed and unapplied, then removes the synthetic key before a genuine retry returns `VaultNotConfigured`. The list settles all four states without restoring the key. Genuine conflict and delete-404 retries also stay unconfirmed until listing; an initial definitive failure still rolls back immediately.

The metadata query and metadata-only mutation history remain in the QueryClient until a page reload. This preserves unconfirmed rows and the successful-list revision across a later submission or route unmount. Browser-clock regressions advance beyond the normal five-minute garbage-collection interval, including a failed list after remount, and require a successful list to settle each write. Values are still removed on settlement; the retained history contains only metadata.

UI metadata refresh waits for an active write's response to settle. Intent, route remount, and focus defer their reads, and load-error retry buttons remain disabled while writing. The manual-refresh regression attempts the desktop pane and phone bucket-list buttons while a real write is held, then lets the Worker commit and loses its response. The submission stays unconfirmed until a subsequent successful list reconciles by version. Listing still needs no encryption key, and confirmed writes still refresh their metadata normally.

The load-time stage seeds the representative nine secrets and their buckets in the uninstrumented production target. It uses the existing 9 Mbps/3 Mbps/85 ms profile, cache disabled, five runs, and animation-frame marks for both the loaded outline and secret rows. Vault uses the existing Home/Buckets viewport; the responsive phone journey is verified separately in Chromium. The Home Tools card and sidebar both preload Vault's route and single metadata query on intent. Sample validity and budgets remain fixed and independently enforced.

Local evidence does not establish production foreign-key enforcement or the approximately 85 KiB bound ciphertext parameter in hosted D1.

## Vault import

The import uses the existing owner create endpoint and write-id contract. The
browser suite runs the built SPA and Worker with migrated D1, a synthetic owner
and Vault key, and a temporary Chromium profile. No new endpoint, schema or audit
entry is introduced.

| Examples | Evidence |
| --- | --- |
| E1–E2 | `env-parse.test.ts` checks starting line numbers, redaction and dotenv parity for comments, exports, quoting, multiline values, literal references, CRLF, UTF-8, empty values and the 64 KiB boundary. It preserves duplicate entries and reports unreadable line numbers only. `vault-import-model.test.ts` checks the mixed review; `vault-import-web.test.ts` verifies the resulting values against independent decryption, including a 100-key round trip. |
| E3–E4 | `vault-import-model.test.ts` checks duplicates across all included rows, even when another occurrence has an empty or oversized value or an invalid description, plus exclusion, renaming and the contract's name validator. A row keeps its own blocking reason; otherwise a repeated included name takes precedence over Ready. Browser E3 excludes empty and oversized occurrences through their collision-only checkboxes, then requires only the valid occurrence's value in the single create request and storage. |
| E5 | The model suite checks the UTF-8 value limit, empty values and description validation. The browser suite proves an invalid description blocks only its key and renders the contract message, and a valid 200-character Unicode description reaches storage without native truncation. |
| E6–E8 | Both model and browser suites check bucket changes, the 100-key cap and selection counts, including a disabled Create 0 secrets. |
| E9 | `vault-import-web.test.ts` holds genuine requests to require distinct write ids, at most three requests in flight, optimistic saving rows and exactly one metadata list after settlement. It decrypts the created values and verifies existing secrets stay unchanged. |
| E10–E14 | The browser suite uses a real concurrent writer, aborting D1 triggers and lost responses after genuine Worker commits. It covers automatic and manual retry with the same ids, all three list-reconciled outcomes, a lost list, missing Vault keys and a deleted target bucket. |
| E15 | The browser suite holds requests through closing the Sheet and navigating to Memory and back. It verifies disabled writes, available Reveal, the progress notice and a native leave warning only while keys are pending. `vault-import-privacy-web.test.ts` observes every mutation transition to prove the gate has no gap between keys. |
| E16–E17 | The browser suite inspects the active React fiber tree's hook state (including refs) and props, the DOM, Query cache and mutation state in Review, held in-flight creation and results. No plain imported value may remain; opaque Redacted values are allowed until Done. Back restores the paste, Review clears its plain state again, and Done drops even redacted references. Retry disappears and reopening starts empty. `vault-import-privacy-web.test.ts` proves the privacy probe detects retained text and exact private UUIDs while avoiding accidental matches inside unrelated metadata UUIDs. Negative controls cover text and live Redacted values under ordinary `child`, `alternate`, `return`, `sibling` and `stateNode` properties in refs and the Query cache, with and without React-state inspection; only identified React fibers skip those links. |
| E18–E19 | The browser suite requires no requests before Create, only checked Ready keys in request bodies, no overwrite or delete, and unchanged Audit history. |
| E20 | Delivery captures cover seven states at 1440×900 and 390×844 in light and dark, compared with the accepted Sheet design. This is delivery evidence, not a CI check. |
| E20a | `vault-import-web.test.ts` checks mixed review and partial results at both viewports for horizontal overflow, application console errors and page errors. Deliberately lost HTTP responses remain genuine network failures. |
| E21 | `load-time.test.ts` and `pnpm verify:load-time` retain five-sample medians for cold `/vault` within 1000 ms and navigation after intent within 100 ms under the existing phone-network profile. |

Import mutations retain metadata only. The session keeps redacted values outside
Query and mutation state until Done, including across in-app navigation. Queued
mutations hold the existing write gate continuously while three request slots
advance. Batch writes skip per-key feedback and invalidation; one final metadata
read also reconciles Not confirmed rows through the existing version logic.
The Sheet loads on import intent. Its Progress primitive comes from the official
shadcn new-york-v4 registry. It forwards its value to Radix so `aria-valuenow`
tracks the created percentage, and is maintained in authored coverage.

## Audited command delivery

The issue #5 acceptance suites run the production CLI with the private Linux/macOS keyring, the built Worker with migrated D1, and Chromium with a temporary profile and a fixed clock. No owner account, token, key, bus, or browser profile is used. The macOS job includes `run-cli.test.ts`; only the util-linux `script` TTY case is Linux-only.

| Examples | Evidence |
| --- | --- |
| E1–E9, E28 | `run-cli.test.ts`: exact injected bytes checked by an independent child digest; preserved streams, piped stdin, exit statuses, inherited environment, duplicate-path aliases, TTYs, signal decisions, command resolution and spawn races, validation before keyring access, all-or-nothing failures, reconnect guidance, and no plaintext files or values in argv/output. |
| E7–E8, E10–E15, E28 | `run-worker.test.ts`: authorization before existence/read, successful no-store delivery, atomic audit failure, response held after committed audit, lost-response/new-request independence, bounded input, fingerprint-only encryption errors, owner/machine/Origin boundaries, historical retention, opaque keyset pagination, malformed filters/cursors, fixed private errors, and statement/batch budgets. |
| E16, E28 | `run-worker.test.ts`: real MCP discovery and names-only listing direct agents to `nook run` without exposing values. |
| E17–E24, E28 | `audit-web.test.ts`: ledger ordering and relative/exact times, disclosure links, phone wrapping, URL filters/reload/Back, historical deletion/revocation, loading/empty/error/retry states, pagination during new uses, intent prefetching, cached filters and background refresh. |
| Shared write invariants | `audit-pending-writes.test.ts`: Audit intent, mounting, and focus defer metadata reads during real Vault create/replace/delete, Bucket create/delete, and Machine revocation. Lost Vault responses remain unconfirmed until a successful list reconciles the committed version. |
| E25 | `load-time.test.ts` and `pnpm verify:load-time`: the required five-sample medians under the unchanged 4G profile at 390×844; cold `/audit` within 1000 ms, Home-to-Audit after intent within 100 ms, and the session filter after intent within 100 ms. The stage seeds its entry through the genuine value endpoint with a reported agent session. |
| E26 | `tests/captures/audit.capture.ts`: the 11 accepted scenarios at 1440×900 and 390×844 in light and dark, 44 PNGs from genuine Worker/D1 records. |
| E27 | `tests/journeys/owner.e2e.ts`: a real `nook run` receives its value silently and the owner sees exactly one delivered entry. The entire journey runs with `--strict-cache` and zero retries. |

The `audit-*` PNGs live in `.local/verification/screenshots/`. Compare them with selected prototype A, “The chronological ledger”: typical, fresh, denied-recent, filter-secret, filter-bucket, filter-empty, long-content, many, deleted-revoked, loading, and load-error. Production has no scenario controls or mock API. Capture fixtures write entries through the machine endpoint and assign historical timestamps; loading holds a real request and failure makes the genuine audit table unavailable.

The statement decorator sends only fixed checkpoint labels. One authentication statement precedes at most one read batch and one atomic audit batch. A denied fetch performs no read batch; listing an audit page is one statement. Values remain redacted in the contract and CLI until delivery to the output relay and the child environment. Audit rows have no foreign keys to mutable secrets or machines, so deletion and revocation preserve the recorded facts.

Audit consumes the same guarded metadata hooks as Vault, Buckets, and Machines. The pending-write regressions hold genuine writes before commit, advance the browser clock beyond cache freshness, navigate to Audit, and trigger focus. They require no extra metadata read before settlement. Vault cases then commit and lose all responses, fail metadata refresh, and return to Vault with the submission still unconfirmed; only a successful list may confirm it.

URL search parameters remain plain strings for both Audit and Vault. Browser regressions create and use the valid buckets `1e3`, `false`, and `null` through the owner and machine APIs, then prove direct URLs, selection, and reload preserve the exact path. The valid `all` bucket also remains distinct from the All buckets control.

### Reported agent sessions

Issue #81 uses `agent-session-cli.test.ts` for harness precedence, absent and
invalid claims, private decoy variables, and rejection of reserved secret
mapping names before keyring or HTTP access. The reserved names are
`NOOK_AGENT_SESSION`, `CODEX_SESSION_ID`, `CODEX_THREAD_ID`,
`CLAUDE_CODE_SESSION_ID`, and `CURSOR_CONVERSATION_ID`, in both `--secret`
and `nook.json`. Tests supply these variables explicitly; the runner never
inherits the developer's claims or adjacent secret variables.

`agent-session-contract.test.ts` covers normalization;
`audit-agent-sessions-worker.test.ts` covers malformed payloads, denied uses,
session filters and claimless file entries; `reveal-worker.test.ts` pins the
claimless reveal entry.
`agent-create-retry-cli.test.ts` proves a lost create response retries the
same claim and records one entry. `audit-agent-sessions-migration.test.ts`
runs the previous Worker pinned to `875cd3e` on the new schema, exercises
the new CLI against it, and checks generated claims against the D1 constraints.
The session E18 cases in `audit-web.test.ts` exercise intent prefetching,
landing on the session's entries, bucket preservation, clearing, empty
states and claimless details at phone and desktop sizes. They do not time
the navigation: the load-time stage measures it (issue #166).

### Non-terminal run output masking

Issue #80 runs the built CLI against `runFixture`, with the existing private
Linux/macOS keyrings and real child processes, pipes, regular files and FIFOs.
Only the util-linux PTY examples are Linux-only. Every value is synthetic.

The run suite's spawn preload adds `--import=run-relay-fs-only.ts` only to
Node relays. This guard rejects construction of any output-fd `net.Socket` and
any readable FIFO Socket before it starts polling; fd 3 remains a real control
socket. It replaces the
former FIFO Socket EOF-suppression seam: the relay no longer uses Socket reads
for data or EOF, so suppressing their EOF would exercise nothing. Real `fs.read`,
FIFO bytes, output writes and EOF remain intact. Run cases exercise this guard
on Linux and macOS; the SEA executable and direct TTY fixtures also exercise
unpreloaded entry points.
The guard proves that the Node relay never relies on kqueue for data I/O;
Linux cannot reproduce every macOS scheduling behavior.

| Examples | Evidence |
| --- | --- |
| E1 | `run-cli.test.ts`, “Masking E1”: piped exact replacement and exit 42, explicit stdout/stderr EOF and relay process exit, including a real SEA executable spawning its own relay. |
| E2 | “Masking E2”: one regular file receives all 2,000 alternating stdout/stderr writes in their original order; child fstat also proves both slots share one real FIFO. |
| E3 | “Masking E3”: separate pipes retain plain stdout and masked stderr. |
| E4 | “Masking E4”: two writes 200 ms apart produce one marker. `run-masker.test.ts` checks every byte split, including UTF-8 boundaries. |
| E5 | “Masking E5” and the masker overlap tests: containing values and longer values split after a complete shorter match stay whole. |
| E6 | “Masking E6”: duplicate values select the first sorted path, including aliases of one path. |
| E7 | “Masking E7”: seven Unicode code points pass unchanged; eight are masked. |
| E8 | “Masking E8”: whole multiline bytes are replaced; separately labelled lines remain unchanged. |
| E9 | “Masking E9” and the unchanged inherited-PTY test: three TTYs and unmodified values, with relay startup deliberately refused. |
| E10 | “Masking E10”: a real TTY remains unchanged while redirected stderr is masked. |
| E11 | “Masking E11”: transparent opt-out; repeated flags, a separate value and an equals value fail before keyring, HTTP, Audit or child startup. |
| E12 | “Masking E12”: a real FIFO releases the writer only after the reader receives the unterminated prompt. |
| E13 | “Masking E13”: a binary pipe carries all 256 byte values exactly. |
| E14 | “Masking E14”: a real `yes`/`head -1` pipe closes, the child receives SIGPIPE and run returns 141. A full named-FIFO destination whose reader closes also produces EPIPE, relay exit and child SIGPIPE on Linux and macOS. “Masking E14/E16” closes the output reader after run exits and the token is acknowledged; after the relay observes EPIPE, the background writer's next write must also receive EPIPE, and the relay must exit while that writer remains idle with its fds open. |
| E15 | “Masking E15” and existing native-signal tests: SIGTERM/SIGHUP forwarding, ignored parent SIGINT and preserved child status. |
| E16 | “Masking E16”: a test-controlled FIFO holds a background writer across run's exit, with shared and separate destinations; an exit-time file snapshot proves the flush, later values stay masked, and near-token prefixes survive unchanged. The relay exits after EOF on every stream. A Node background writer changes its shared writer to O_NONBLOCK and fills the FIFO while the first relay read is gated. The token attempt releases that gate; run's exit snapshot must already contain all preceding masked bytes, and the writer's later output stays masked. Padded and unpadded continuous writers also exercise the finite flush boundary. Killing run before its token proves the relay keeps masking until FIFO EOF and releases its held tail then. |
| E17 | “Masking E17”: a single 1 MiB `writeFileSync` includes the value at the end; the reader's exit-time snapshot already contains all bytes with that value masked. After spawn (which can reset inherited stdio flags), the fixture uses Node's stdout handle to set the description shared with the relay to O_NONBLOCK, then releases the child through a FIFO. The paused reader resumes only after a real fs.write EAGAIN. Both output pipes close and the lifecycle observer records the relay's natural exit. A full named-FIFO destination also forces EAGAIN before its reader drains in small chunks; all output must arrive complete and masked. |
| E18 | “Masking E18”: private missing-interpreter spawn failures preserve exit 127 and the diagnostic, with and without opt-out; masked failures write one token per distinct FIFO, close output and exit the relay. Incomplete value responses exercise the same finalizer after values were sent; lost responses close the relay without tokens before delivery. Signal cases also flush an incomplete value prefix and observe relay exit. Lost relay delivery and the relay's fixed protocol-failure diagnostic exclude values. |
| E19 | “Masking E19”: a Node preload refuses only relay startup, either synchronously or through a real failed spawn; the value-request observer and Audit both remain empty and no child starts. An unusable FIFO directory proves the same private, unaudited refusal. |
| E20 | “Masking E20”: a preload observes the real relay's argv and environment; the injected child checks both, including values already in its parent's environment and the flush token, without printing a value. The test requires the FIFO Socket guard in argv and an empty production environment; in coverage runs the instrumented entry adds only the relay coverage path, and the test also requires separate relay execution counters. The SEA round trip exercises the same-executable entry point. |

The relay receives values and a per-run flush token together over fd 3, never
through arguments or environment. The token is `NUL + nook-flush: + 64 lowercase
hex digits + NUL`: 32 random bytes encoded as 77 bytes, below the portable
512-byte PIPE_BUF minimum. For N masked destinations, fds 4 through 3+N are the
only FIFO readers and are blocking. To create each FIFO, the parent opens a
nonblocking reader, the child's writer, a separate blocking token writer, then
its blocking reader, closes the temporary
nonblocking reader and unlinks the path. It closes its remaining readers after
spawning the relay. A shared destination uses one FIFO and the same writer in
both child slots, preserving stdout/stderr order. The token writer has its own
open file description and is never passed to the child, so Node background
writers changing their stdout to O_NONBLOCK cannot change the token writer.

A manual `fs.read` loop is the only FIFO reader from startup through EOF. macOS
kqueue does not reliably report FIFO readability while a large write is blocked,
or FIFO EOF. Exactly one blocking read is in flight per stream; its masked
output must finish writing before the next read starts. A partial read returns
available bytes immediately, so prompts need no newline. EPIPE or another output
error stops forwarding and closes the reader as soon as no read is pending,
preserving child SIGPIPE. A blocked read cannot be cancelled; its callback closes
the fd if stop arrived while it was pending. At most two reads or writes occupy
libuv's default four pool threads, so the relay needs no pool-size override.
All destinations use awaited `fs.write`, with partial writes completed in order
and only one write in flight per destination. EAGAIN retries the remaining bytes
after a backoff from 1 ms up to 50 ms, resetting after progress. This timer only
paces retries of a nonblocking destination; it never decides masking or flush.
There is no output Socket or kqueue dependency, including for named FIFOs.
After forwarding ends, the relay closes only its copy of each destination;
it never shuts down a shared socket, preserving the caller's later diagnostics.

A splitter before each masker retains only a possible token prefix, at most
76 bytes. At the first token it removes the token and sends the preceding and
following bytes from that read through the masker as one continuous input.
Values spanning the token remain masked. It releases the masker's held tail
with `end()` only if that tail still begins before the token's position
(`pendingBytes > after.length`), then acknowledges after those writes complete.
It never reads ahead to resolve a tail: an idle background writer could block
forever. A writer paused mid-value at flush whose rest is absent from that read
is the accepted best-effort gap. A tail entirely after the token stays held for
the next read. EOF releases both held tails, ends output and closes the fd;
EOF or stop before the token also counts as flushed. The relay replies `flushed`
only after every stream has passed its token or ended. No capacity probe,
nonblocking drain, lookahead, timer or implicit flush defines this boundary.
`run-masker.test.ts` proves token detection at every byte split, token removal
and unchanged near-prefix bytes at mismatch and EOF. `run-relay.test.ts` controls
read chunks to prove masking across a token within one read, across reads, and
across a split token whose completing read also contains the value's rest.
It also checks both held-tail cases, partial writes, EAGAIN retries, serialization
and fixed diagnostics with reader closure on EPIPE, other errors or no progress.

The relay's scoped finalizer runs on normal exit, spawn failure, incomplete
value delivery and forwarded signals. After values were sent, it writes the
token once per distinct FIFO through its private blocking writer using awaited
`fs.write`. The event loop and control-EOF path stay live even while that write
blocks. It closes each token writer immediately after its write, closes all
remaining writers on every exit path, waits for `flushed`, then closes control.
EPIPE during token delivery
is silent; control EOF resolves the wait if the relay is gone. Before values
were sent, it closes writers and control without sending tokens. If run dies
without sending its token, control EOF does not flush: the detached relay keeps
masking until every FIFO reaches EOF. Lifecycle checks use output bytes, FIFO
messages and process events, with no sleeps or per-test time budgets. The CLI
starts the relay with an empty environment. In coverage runs, the instrumented
CLI entry that `scripts/test-build.ts` writes wraps `child_process.spawn` and
adds only the `NOOK_CLI_COVERAGE` exit-hook path, with a distinct `-relay.json`
filename, to the relay's launch, so relay counters cannot overwrite the parent's
evidence and the shipped CLI carries no coverage branch.

`run-masker.test.ts` bounds complete-match `Buffer.indexOf` calls by matches
plus values, with one repeated 8-byte value, 19 absent extensions and a 64 KiB
chunk. Each value caches its next match or miss for that chunk, caps native
searches at 16 per replace call and switches to a forward-only KMP scan when
overlaps keep invalidating its cached match. An overlapping-match guard checks
`indexOf` calls against 17 times the value count and prefix-table reads against
four times the value count times the combined buffer length. An overlapping
full-match regression checks the fallback's failure-link seed across chunk
partitions and when all input stays held until final. Fixed-seed random chunk
splits, including 1–3-byte writes, compare the result with an independent
whole-buffer earliest/longest matcher, including cap crossings and held tails.
The tail-search guards bound KMP failure-link reads and bulk-comparison bytes
for 20 values of 65,535 bytes and a 65,536-byte mismatching chunk, and byte and
prefix-table reads against four times the value count times new input bytes
for 20 values sharing a 2,048-byte prefix delivered one byte at a time, and
against four times the value lengths per chunk for 16 ordinary 64 KiB chunks.
All search counters must record work; no guard times the search. Each masker
retains its KMP tail states across pushes and advances them only over new
bytes; a chunk at least as long as a value rescans only its last bytes, since a
held prefix is always shorter than its value. Replacements use failure links to discard consumed prefixes without
rescanning held bytes; final resets every state. Held buffers are still copied
when concatenating each chunk.

### Project secret mappings

Issue #6 is verified at the production CLI boundary in `nook-json-cli.test.ts` and, for invalid project files, `nook-json-invalid-cli.test.ts`, against the built Worker and migrated D1. The Linux bubblewrap fixture and the private macOS keychain fixture accept a command working directory; the CLI starts in that fixture's temporary HOME unless a test supplies a directory. Every project file lives beneath that HOME; no `nook.json` is committed at the repository root. The macOS CLI job includes both suites.

| Examples | Evidence |
| --- | --- |
| E1–E5 | Independent child digests prove exact bytes, exit 42, silence, flag overrides and additions, duplicate-path aliases, parent discovery, nearest-file precedence, real directories entered through symlinks, and prototype-like environment names. Fixed request checkpoints and D1 audit rows prove a single value request, one entry per distinct path, one purpose, and one run ID. |
| E6–E9, E13 | Missing secrets and absent buckets are all named without starting a marker-writing child or auditing delivery. Denied mappings are audited. Invalid-file cases run independently through `run`, `run` with flags, and `check`, and prove matching private diagnostics before any keyring or HTTP access. Empty and absent file guidance, duplicate flags, the post-merge twenty-path boundary, and path guidance for an invalid flag alongside a valid file are exercised. |
| E10–E12 | Metadata checks report healthy, missing, denied, and duplicate mappings, use exact paths rather than ancestor names, and discover the file from subdirectories. They send one listing request per distinct bucket, no value requests, and write no audit entries. Real revocation and storage failures retain the existing session and server guidance. |
| E14 | Every CLI case checks output, errors, individual Worker log messages and complete UTF-8 stdout/stderr streams, keyring argument transcripts, and audit for raw, JSON-escaped, hex, base64, and base64url values and credentials. Whole-stream checks catch multiline values split across log lines; individual-message checks retain escaped-value detection. Pasted value-like paths and malformed JSON are generated privately and never appear in assertion diagnostics. |
| E15 | The real machine MCP description in `run-worker.test.ts` explains that a project's `nook.json` mappings are injected without `--secret`, while retaining the existing flags guidance and metadata-only guarantees. |

The existing statement decorator optionally observes requests through fixed labels only; it never records a body, token, or value. Config discovery and validation are shared by `run` and `check`, and the contract owns path validation and the distinct-path limit. The Worker collects every absent path before decryption or delivery audit. This change adds no endpoint, published JSON Schema, project approval policy, or new architecture invariant.

Runtime binding updates retain the last successful output observers and outbound-service overrides. Real-workerd lifecycle tests emit fixed public stdout/stderr markers before and after an update, replace and explicitly reset the observer, and recover from a failed observer update. These checks keep private log capture active when the metadata-only CLI case removes the decryption key.

Control JSON requests close their HTTP connections so temporary runtimes cannot inherit a stale pooled socket. `runtime-lifecycle.test.ts` forwards real authorization creations and a denial through the existing closing-connection fixture, which rejects socket reuse, and checks their D1 state. This regression protects the fixture transport while retaining the authorization assertions.

## Agent secret creation

Issue #7 runs the built CLI with the existing private Linux/macOS keyring, the built Worker over HTTP, the MCP driver, and Chromium. Every value and identity is synthetic.

| Examples | Evidence |
| --- | --- |
| E1–E8, E10–E11, E14–E20 | `agent-create-cli.test.ts`: exact child digest after create, metadata discovery, one-final-newline behavior, hidden Linux PTY input, realpath cwd, local validation before keyring/HTTP, grant denials, reconnect guidance, and plaintext exclusion. `agent-create-retry-cli.test.ts`: stable UUID/payload retries, timeout/network/503/unknown-5xx handling, owner replacement after a lost response, and unconfirmed negatives. |
| E1, E4–E7, E9, E11–E16, E20 | `agent-create-worker.test.ts`: public metadata with no version/value, independent envelope decryption, denied ancestors and unrelated subtrees before SQL, immutable duplicates, invalid payloads, owner-only mutations, machine capability type, atomic audit failures/replays, private errors/logs, and populated audit migration/index preservation. |
| E20–E21 | `vault-mcp.test.ts` plus creation discovery in `agent-create-worker.test.ts`: names-only results, no secret write tool, and stdin creation guidance in `list_secrets`. |
| E22–E23 | `agent-create-audit.test.ts`: ordered Created/Delivered/Denied entries at phone/desktop widths, creation-only facts, existing bucket/secret filters, activity links, and fresh-state copy, including the reveal mention. Existing Audit browser regressions remain mandatory. |
| E24 | `tests/captures/audit.capture.ts`'s `created` scenario: phone/desktop in both themes, long row content and expanded wrapped details, without overflow. The eight `audit-created-*.png` captures live in `.local/verification/screenshots/`. |

The first acceptance commit ran against the previous production build: missing behavior failed at its public boundary; existing owner-only and discovery protections remained green. `pnpm verify:migrations` also replays the new table rebuild against the previous schema. All checks run through the unchanged `pnpm verify` gate.

## Reveal

Issue #8 runs owner reveal requests against the built Worker under workerd with
real migrated D1, and the web app in Chromium with temporary profiles. Access,
the encryption key, values, IP addresses, and countries are synthetic. The first
HTTP case observes the request facts that Miniflare actually supplies; a fixed
`cf` object keeps every reveal fixture independent of network-fetched geography.

| Examples | Evidence |
| --- | --- |
| E1–E3, E5–E8, E21–E22, E25 | `reveal-web.test.ts`: exact read-only values up to 64 KiB, internal scrolling at both widths, clipboard round-trip and rejected writes, loading, every dismissal, route changes including bucket Back, no value in query/mutation caches or storage, late-response cancellation, intent safety, write guards, and encrypted-value guidance. |
| E4, E9–E20, E23, E26 | `reveal-worker.test.ts`: genuine request facts, exactly one reveal entry, safe missing/key/storage failures, owner/Access/Origin/machine/MCP boundaries, subtree denial before SQL, no-store, log/error/audit/URL privacy, populated previous-schema upgrade, old filters/indexes, and one-read/one-insert budgets. Concurrent reveals and replacement between read and audit preserve the spec's state space. |
| E9–E13 | `reveal-web.test.ts`: deleted secrets, missing/mismatched keys, genuine D1 read/audit failures, explicit retries, and a committed audit followed by a lost response. Each retry is one new request; the client never retries automatically. |
| E24–E26 | `reveal-audit.test.ts`: Revealed/Created/Denied/Delivered chronology at phone and desktop widths, eye icon, Web app source, purpose, exact time, IP/country details, unknown/raw-code fallbacks, and secret/bucket filters. Existing audit suites remain mandatory. |
| E27 | `tests/captures/reveal.capture.ts`: eight states at 1440×900 and 390×844 in light and dark, 32 viewport PNGs and two full-page phone details captures, from genuine reveal requests and D1 audit rows. |
| Budgets | `pnpm verify:load-time` and `load-time.test.ts` retain the five-sample 4G medians: cold opens within 1000 ms and navigation after intent within 100 ms. Reveal code loads only when the owner selects the action. |

The `reveal-*` PNGs live in `.local/verification/screenshots/`. Compare short, long multi-line, revealing, failed,
key-missing, copied, audit-row, and audit-details captures with the chosen
`.work/prototypes/reveal/shots/` reference. The prototype's request stub,
fabricated audit entries, scenario selector, and insecure clipboard fallback
do not enter production. Loading holds a real request; failed captures use an
aborting D1 trigger, and key-missing removes only the synthetic binding.

The shadcn CLI adds Dialog unchanged. Textarea's explicit `secret` variant owns
the prototype's monospace field; Textarea therefore enters authored
coverage instead of the generated inventory. The reveal value stays redacted
through Worker decryption and response encoding, and lives only in the mounted
dialog on the client. Closing or changing routes unmounts it and aborts any
pending request. Copies do not add audit entries.

The new audit table rebuild preserves historical machine facts and indexes,
adds nullable IP/country only for reveals, and enforces each outcome's facts
with a database CHECK. The checkpoint decorator observes fixed labels only,
including the point after a statement commits; it never records SQL, bindings,
rows, or values. A lost response can leave a committed entry, and a retry adds
another: recorded reveals may exceed displayed values, never the reverse.

## Migrations

`migrations/NNNN_name.sql` files are applied in order using Wrangler's SQL splitter and one atomic D1 batch per file, including its `d1_migrations` record. `migrations/schema.sql` is a snapshot, not a migration. The D1 binding's `migrations_pattern` selects only numbered files; a local Wrangler acceptance test proves that it excludes the snapshot and preserves replay. Verification uses fresh Miniflare databases, checks an idempotent replay, and applies the latest file to the previous schema containing a sentinel bucket. Both final normalized schemas must match the snapshot, and the sentinel must remain unchanged. A second migration enforces the reserved `me` invariant at the database boundary.

Fetch `origin/main` before verification: a migration present there cannot change or disappear. SQL errors, schema drift, and `BEGIN TRANSACTION` fail the gate. `pnpm run deploy` ships only the commit `origin`'s `main` points to. Changes reach `main` only through a pull request whose Verify run passed; the command does not repeat Verify, so two pull requests merged close together can deploy without having passed Verify together. It builds, creates the named database if missing, applies remote migrations, then deploys the Worker; `deploy.test.ts` E24 proves that order. Local migration evidence does not claim production execution.

`tests/cli-release.test.ts` proves that `nook version` prints `{"version":"X.Y.Z"}` from `apps/cli/package.json`, the only version source, and that the CLI bundle runs as a Node single executable with no Node on `PATH`. It runs in the Linux shards and the macOS CLI job. Verify's `linux-binary` job (Linux x64) and the `macos-cli` job (macOS arm64) also run `node scripts/release/binary.ts`, the release packaging step, which checks `nook version` under `env -i PATH=/usr/bin:/bin`. `tests/release-archive.test.ts` extracts a release archive with the system `tar` and requires exactly the executable, byte for byte, beside a `sha256sum` checksum. `tests/release-rollback.test.ts` runs the release workflow's own publish and unpublish scripts against a local bare repository with stub `gh` and `ssh`: a failed release deletes the tag it pushed and the release it created, and neither script passes the deploy key in an argument list. The release workflow's own checks are described in [releasing](../releasing.md).


## Memory remember and reader

Issue #10 runs against the migrated production Worker in workerd and real local D1, with synthetic Access assertions and machine tokens. MCP examples run on owner and machine endpoints under both observed protocol revisions; restricted-grant and revocation cases, which always use a machine token, run on the machine endpoint only. Browser tests use temporary Chromium contexts; the refocus case uses the genuine visibility fixture. The existing host-resource tripwire remains active. Memory writes create no Audit entry.

| Example | Test or capture |
| --- | --- |
| E1 | `memory-mcp.test.ts`: exact round trip, compact result, authenticated machine and reported client. |
| E2 | `memory-mcp.test.ts`: User-Agent fallback when the envelope is absent or unusable. |
| E3 | `memory-mcp.test.ts`: absent, malformed, control-character and overlong client reports. |
| E4 | `memory-mcp.test.ts`: owner principal and omitted working directory. |
| E5 | `memory-mcp.test.ts`: lost-response retry preserves id, tags and row counts. |
| E6 | `memory-mcp.test.ts`: ten parallel calls produce one head and version. |
| E7 | `memory-mcp.test.ts`: distinct buckets and one-byte changes remain distinct. |
| E8 | `memory-mcp.test.ts`: write outside the bucket grant is denied without a write. |
| E9 | `memory-mcp.test.ts`: denied, missing and malformed ids share the not-found result; ancestors remain readable. |
| E10 | `memory-mcp.test.ts`: missing bucket creates no rows. |
| E11 | `memory-mcp.test.ts`: exact UTF-8 byte limit, Unicode, NUL, tags and directory boundaries. |
| E12 | `memory-mcp.test.ts`, `mcp-worker.test.ts`: tool descriptions, annotations and the four preserved tools plus get/remember. Search, update and forget add `search`, `update` and `forget`; transport, grant, CLI-header and Vault-reveal tests require the nine-tool inventory. |
| E13 | `memory-mcp.test.ts`: revocation rejects writes and retains machine provenance. |
| E14 | `memory-mcp.test.ts`, `memory-worker.test.ts`: real D1 and corrupt persisted ordering/encoding failures return fixed private errors. |
| E15 | `memory-worker.test.ts`: HTTP/MCP deletion blockers, precedence and direct foreign-key enforcement. |
| E16 | `memory-worker.test.ts`: remember/delete races in either order leave no orphan. |
| E17 | `memory-worker.test.ts`: exact lineage, ordering, compact summaries and excluded siblings/descendants. |
| E18 | `memory-worker.test.ts`: 25/25/25/15 paging with tied dates, a terminal 25-item page, and altered, malformed, noncanonical, cross-bucket and cross-scope cursors. |
| E19 | `memory-worker.test.ts`: bucket-only paging and ordering. |
| E20 | `memory-worker.test.ts`: restricted list/detail/counts authorization and owner-only HTTP routes. |
| E21 | `memory-worker.test.ts`: shared title derivation, including CR, LF, CRLF and a first nonblank line beyond 512 characters. |
| E22 | `memory-web.test.ts`: tree counts, expansion, lineage rows, desktop selection and URL reload. |
| E23 | `memory-web.test.ts`, `memory-reader-regressions.test.ts`: phone list/detail/back flow, unavailable selections, scope, ten tags, maximum bucket paths and code without page overflow. |
| E24 | `memory-web.test.ts`, `memory-reader-regressions.test.ts`: inert HTML, nonclickable image chip, safe links, no external requests, complete long, multiline or formatted headings, plain paragraph semantics and empty-heading recovery. |
| E25 | `memory-web.test.ts`: reported client label, authenticated principal, optional directory and absolute local time. |
| E26 | `memory-web.test.ts`: actual bucket/inherited queries and URL scope. |
| E27 | `memory-web.test.ts`: out-of-lineage detail stays in the Choose a memory state. |
| E28 | `memory-web.test.ts`, `memory-reader-regressions.test.ts`: genuine loading, inherited-only, first-run and D1 error/retry states, including joint list/detail/counts recovery and a counts-only failure; `memory-owner-regressions-web.test.ts` owns the bucket tree retry. |
| E29 | `memory-web.test.ts`, `web.test.ts`: enabled Home/sidebar link, active state and breadcrumb. |
| E30 | `memory-web.test.ts`, `memory-refresh-web.test.ts`, `memory-reader-regressions.test.ts`: hover/focus detail prefetch, real-tab agent-write refresh and preservation of a pending optimistic bucket through refocus. |
| E31 | `load-time.test.ts`, `memory-load-time.test.ts`, `pnpm verify:load-time`: mandatory five-sample Memory budgets, real measurement viewport/destination/first-screen checks, production 4G cold open and intent navigation, with 60 bucket memories. |
| E32 | `tests/captures/memory.capture.ts`: seven states at 1440×900 and 390×844, light/dark, plus full phone detail; desktop detail is the auto-selected work-acme capture. |
| E33 | `memory-mcp.test.ts`, `memory-worker.test.ts`, `memory-web.test.ts`: private denials, failed writes, malformed array/object content under both protocols and endpoints, and console/network behavior. |

`tests/journeys/owner.e2e.ts` additionally remembers through MCP and opens the stored memory using deterministic locators under strict cache replay and zero retries. `memory-worker.test.ts` observes real D1 calls through the existing test checkpoint wrapper: one three-statement batch for remember and duplicate retries, one statement for get, one two-statement batch per list page without per-item reads, and one aggregate statement for counts. Observations contain labels and batch sizes, never SQL, bindings or rows.

Paging cursors are versioned, checksummed Base64url JSON bound to the bucket,
scope and ordering position. The boundary memory may have been forgotten;
HTTP tests forget the last row of page one and traverse the remaining pages
without gaps or duplicates in both scopes. The checksum classifies ordinary
payload alterations as malformed; authorization remains the bucket grant on
every request. Native D1 tests also prove schema constraints and current-version
joins; forgetting proves that deleting a head cascades to its versions.

`memory-update-mcp.test.ts` E13 pins the shared positive integer JSON Schema
for update and forget; update E8 and forget E4 require the identical
missing-version wording. `memory-contract.test.ts` verifies that HTTP
list/search declare no unreachable InvalidMemory error while forget declares
it. Grant-denial tests also omit the update version to prove authorization
still comes first.

The 26 viewport PNGs and two full phone detail PNGs are `memory-*` files in `.local/verification/screenshots/`. The selected hybrid's three independent desktop columns, shared Vault bucket tree, phone push flow, scope toggle, and nonclickable image chip are the visual reference. Captures omit the prototype scenario selector. A plain first heading already shown in full by the detail title is omitted from the body; long, multiline and formatted headings are retained. Long row titles remain available through the link's title attribute.

The load-time stage uses the unchanged 9 Mbps down, 3 Mbps up, 85 ms latency profile at 390×844, cache disabled, without CPU throttling. Cold `/memory?bucket=work/acme` must show real memory rows within 1000 ms. Home-to-Memory navigation after settled hover preloading must show the bucket tree within 100 ms. Two additional reader measurements open memory 100 in `work/acme`, which holds a real attachment: a cold reader open must show its Files count within 1000 ms, and navigation from that memory's list link after settled intent preloading must show it within 100 ms. All four measurements use five animation-frame samples and fail independently when absent, malformed, or over budget. `memory-load-time.test.ts` uses the production harness to check the reader destination, phone viewport and visible Files count as well as the original list/tree screens.

## Memory search

Issue #11 uses the production Worker bundle, migrated D1, and its genuine scheduled handler under Miniflare. The search tool has no protocol- or endpoint-specific code, so its MCP tests run once, on the 2026-07-28 protocol and the machine endpoint; `mcp-transport.test.ts` and `memory-mcp.test.ts` keep both protocol revisions, and owner MCP search runs in `memory-files-mcp.test.ts`, `memory-update-search.test.ts` and `memory-forget-search.test.ts`. Chromium uses the existing temporary-profile launcher and host-resource tripwire. `pnpm verify` needs no Cloudflare account or credential.

| Example | Evidence |
| --- | --- |
| E1–E3 | `memory-search-mcp.test.ts`: recorded cross-language ranking, compact fields without content, exact words, accents, case and prefix matches. |
| E4–E6 | The same MCP suite: D1 lineage and grant enforcement, with a vector index that honors or ignores its filter, missing/forbidden buckets, and all required tags. |
| E7–E10 | The same suite: exact validation messages, hostile FTS text, empty and capped results, sanitized real D1 failure, both meaning failures, and revoked tokens before AI/index calls. |
| E11–E16 | `memory-search-sync.test.ts`: immediate keyword visibility, controlled delayed vectors, failed post-write repair, previous-schema backfill, 50-row Cron budget, model changes, stale/orphan filtering, guarded late writes, and duplicate/concurrent remembers. Every migrated fixture is found by keyword and meaning. |
| E17–E19 | `memory-search-web.test.ts`: exact 250 ms debounce and immediate Enter, URL reload/Back/bucket/scope retention, keyboard movement, reader preservation, highlights/badges, twenty-result cap, genuine loading/error/retry, incomplete/empty/fresh states, and stable column positions at both widths. Phone content flows vertically; desktop column sizes and each fixed header stay unchanged. |
| E20 | The idle browser case observes the real HTTP boundary and requires zero search, embedding and vector requests. `load-time.test.ts` and `verify:load-time` retain the 1000 ms cold-open and 100 ms intent-navigation budgets; `memory-load-time.test.ts` proves the production measurement conditions. |
| E21 | `tests/captures/memory-search-reference.capture.ts`: eleven states × two sizes × two themes, 44 genuine-product PNGs. |
| E22 | `tests/journeys/owner.e2e.ts`: deterministic strict-cache search and opening of the Spanish ancestor memory. |
| E23 | `deploy.test.ts`: the deploy command against a fake Wrangler account, missing index/metadata combinations, idempotent reruns, delayed metadata readiness and timeout without deployment. |
| E24 | Hosted search integration is outside local synthetic-index evidence. |

`tests/fixtures/bge-m3.json.gz` records exact-text embeddings from the authorized bge-m3 experiment. `scripts/record-search-fixtures.ts` is an explicit, separate recording tool and never runs in verification. The strict embedder rejects unrecorded input; `memory-search-stand-ins.test.ts` also proves the observed Vectorize metadata-index timing, upsert replacement, delayed visibility and request limits, including the 20-id get and 100-id delete payloads that Vectorize rejects with code 40007. D1 round trips and AI/index calls are counted without recording SQL or bindings; each D1 trip carries only the names of the tables it reads or writes, so a budget can count one sweep's trips while another sweep runs in the same Cron. Dense 16 KiB content, large bilingual content and six-level paths with valid 32-character segments are included; the strict embedder fails a large memory whose content is cut before embedding, and every Cron embedding call must request input truncation (sync E13), since the stand-in accepts any length.

The MCP and owner HTTP cases also distinguish tag-free prefix and accent
matches, all-tag filtering on keyword hits, duplicate-tag rejection before AI,
the owner-only bucket scope, equal-score date/id ranking, compatibility-width
keyword normalization, the sixteen-term limit, malformed AI responses without
a vector query and malformed Vectorize responses with keyword fallback.
Owner HTTP also preserves all three query-validation messages before any AI
or vector call. The shared contract error registry includes
`InvalidMemorySearch` with its annotated 400 status.
Forgetting requires the native external-content FTS integrity check to pass
after deleting a canonical row. Synchronization cases hold a real embedding
request to require creation and keyword search before indexing completes;
they also inspect workerd's scheduled outcome after a failed upsert.
`memory-search-snippet.test.ts`
requires clipped long-word highlights and Unicode boundaries that preserve
supplementary characters. `memory-refresh-web.test.ts` uses genuine tab
visibility changes and a fixed browser date to require fresh search results
when returning before the cached query expires. The existing counts-unavailable
reader assertion continues to require the loaded-count wording.

`pnpm dev` attaches these local services to Miniflare, using recorded vectors when available and deterministic non-semantic vectors for other text. The journey server passes `--strict-embeddings`. Neither local mode contacts Cloudflare; the decorator and stand-ins stay outside the deployed Worker bundle.

The `memory-search-*.png` files live in `.local/verification/screenshots/`. Compare them with the selected `inline` prototype: fixed list header/summary, three desktop columns, phone Results link, three-line snippets, highlighted exact words and quiet meaning badge. Captures use genuine ranks and counts rather than fabricated results. The degraded state uses `pnpm verify` for real keyword hits; the no-results state uses a not-yet-visible meaning index. Extremes use valid six-level, 32-character paths rather than the prototype's invalid 34-character segment. The scenario selector, request stubs and schema bypass do not enter production.

`scripts/load-time-browser.ts` owns the browser measurement functions used by the production timing command and the measurement-condition tests. The latter run those same functions against the built product, proving the phone viewport, destination URL and visible first screen rather than accepting a finite duration from the wrong route.

## Memory update and history (issue #12)

The first acceptance commit, `1485d89`, adds tests before the implementation.
Its workerd/Chromium run observes 120 expected failures at missing tools,
routes and controls, with the four revoked-token cases already green.
All identities, histories, Access assertions and index services are synthetic;
the existing allowlisted environments, temporary profiles and host-resource
tripwire remain mandatory under `pnpm verify`.

| Examples | Tests or captures |
| --- | --- |
| E1–E8 | `memory-update-mcp.test.ts`: the 2026-07-28 protocol; provenance on both endpoints, every other case once on the machine endpoint (update has no protocol- or endpoint-specific code beyond the principal; `mcp-transport.test.ts` and `memory-mcp.test.ts` keep both protocol revisions), immutable provenance, original creation time, exact tags, no-op retries, intervening writers, byte-checked duplicates, own earlier text, grant denials, and update-specific validation that reaches the shared input check (remember E11 owns the shared content, tag and directory messages and the 16 KiB boundary). Simulated self/other hash collisions return only ServiceUnavailable and never write. Rejected writes compare all version/head/marker facts and run FTS integrity checks. |
| E9–E10 | The same matrix: ten distinct or identical writers append exactly one row; all nine distinct losers receive the changed error. Update/remember in both serialized orders preserve current-content identity. |
| E11–E14 | The same matrix: real aborting triggers in S1 and S2 prove rollback and retry; exact update annotations/descriptions. Revoked tokens fail before any tool runs: `memory-mcp.test.ts` E13 and `machine-grant-mcp.test.ts` own that route check. The tool inventory belongs to `mcp-worker.test.ts` and `reveal-worker.test.ts`; `memory-worker.test.ts` E15 owns the memory deletion guard, which reads heads that update keeps. |
| E15 | `memory-history-worker.test.ts`: the existing D1 checkpoint decorator requires one bucket preflight and one three-statement batch for success, no-op, stale and duplicate outcomes. |
| E16–E19 | `memory-update-search.test.ts`: current keyword postings/snippets/tags, stale meaning candidates filtered through MCP and HTTP while query embeddings remain available, tags-only markers, pre-upsert id/hash filtering across equal-content memories in different buckets, late upsert completion, actual-index repair without search, missing/wrong metadata, settle window, inspection failure and mixed-marker rotating sweeps. Held inspection responses cannot erase a tags-only update or replacement-model acknowledgement. `memory-search-sync.test.ts` proves the shared 50/32 bounds. `memory-model-convergence.test.ts` proves that scheduled inspection, without search, repairs a late previous-model upsert whose response is lost (an acknowledged one leaves an old-model marker that sync E14 repairs), and re-embeds once a vector without a model, whether legacy or from an old Worker mid-deploy, while it keeps serving recall. The real previous Worker, built from `ed1f52b`, keeps model-carrying vectors during deployment ([ADR-0017](../adrs/0017-vectors-carry-their-embedding-model-and-unknown-models-are-re-embedded.md)). `memory-index-batches.test.ts` proves that a model-less corpus of 72 is re-embedded within `ceil(N/50) + 1` crons, at most 50 per cron, and that a failed sweep, embedding or inspection leaves a `memory-sync-failed` log record (#95). |
| E20–E21 | `memory-history-worker.test.ts`: owner history with exact content/provenance, existing version-one rows, invalid and valid paging boundaries, restricted-grant 404s before cursor validation and machine credential boundaries. The browser's thirty-version case traverses history pages. |
| E22 | `memory-history-web.test.ts`, at 1440 px since intent handlers do not depend on width: zero pre-intent history requests, local version count, hover and keyboard preload of both data and the sheet chunk, no diff chunk on intent, and zero extra requests on open. |
| E23–E25 | The same browser suite: shadcn Item rows, ordering, summaries including tag reorder, absolute times, writers, fixed header/internal scrolling, Markdown, arrows, directional source/word diffs and gutters, exactly three lines of fold context, tags-only copy, added/removed tags and disabled version-one comparison. It also covers a fresh history with cached detail; `memory-history-cache-race.test.ts` covers older cached history and held old responses after a newer detail, using genuine tab visibility changes. |
| E26–E27 | The same suite: deep links, reload, Back, every dismissal (overlay at 1440 px, where it is reachable) and restored focus; real delayed reads, row-height skeletons, retry, inherited and version-one memories, and 16 KiB Unicode with six maximum-length segments and long provenance at 390 px. `memory-history-cache-race.test.ts` also jumps between open histories through genuine browser history and proves that local reconciliation belongs to the selected memory. |
| E28 | `memory-history-web.test.ts` observes separate lazy sheet and diff script requests. Existing `memory-load-time.test.ts`, `load-time.test.ts` and `pnpm verify:load-time` retain the five-sample 4G budgets of 1000 ms cold and 100 ms after intent. |
| E29 | `tests/captures/memory-history.capture.ts`: all seven chosen Sheet scenarios and reading/list/version/changes states at 1440×900 and 390×844 in both themes. Loading gates a genuine response; failure injects a service failure. |
| E30 | `tests/journeys/owner.e2e.ts`: real MCP remember/update, current reading content, exactly two history versions with their writers, version-one text with disabled Show changes and "First version, nothing to compare", then the newer arrow to version two and its directional source diff. Deterministic locators run under `pnpm test:journey` after `pnpm test`, with mandatory strict cache replay and zero retries. |
| E31 | Hosted metadata and freshness are outside local synthetic-index evidence. |

The `memory-history-*.png` captures are in
`.local/verification/screenshots/`. Compare
them with the chosen Sheet reference. The scenario picker, stub and LCS
implementation stay outside production. Feed and history share a 25-item
page size. History reads one extra row to detect another page; the contract client follows pages for the
complete newest-first list. Sheet and jsdiff load separately on intent/use.
Badge's added/removed variants and Sheet's stacked layout are authored
components, with no generated-code exemption for the changes.

Vector inspection rotates over settled memories in stable `seq` order before
filtering current markers. Repair cannot shrink the sweep's ordering window.
IDs repaired in that invocation are deferred until a later inspection to
allow asynchronous propagation. The accepted schema and its drift snapshot
remain unchanged.

`memory-storage-bounds.test.ts` deliberately replaces the former 26-version
history characterization with the owner-approved 25-version page, and also
uses an old cursor to prove compatibility. The deterministic history/forget
race in `memory-history-worker.test.ts` pauses after authorization, forgets
through MCP, then requires HTTP 404. A live memory with no older versions
still returns an empty terminal page. `memory-update-search.test.ts` requires
inspection and marker invalidation even when pending embedding repair fails.

The inspection acknowledgement case prepares the replacement-model marker in
real D1; it tests conditional invalidation without claiming a two-deployment
hosted integration. Sweep setup uses explicit scheduled times and advances
the stand-in's asynchronous vector visibility between repair runs, so the assertions do not
depend on the wall-clock rotation window.

The existing 104-memory search corpus also advances vector visibility after
each preparation run. A controlled first inspection window reproduced its
former intermittent setup failure: 150 upserts instead of the asserted 104,
before search began. The same window passes after the fixture repair, with
all original ranking, compact-response, grant and query-budget assertions.

Cache-race evidence waits for fresh history on hover before opening and requires
no extra history read on open. A held old response is followed by a held repair
response; only the skeleton is visible until the known current version arrives.
Each memory owns its Sheet's local reconciliation and diff state, including when
the browser jumps directly between open histories.

## Memory forget (issue #13)

Acceptance commit `a34df26` precedes production changes. The first built-Worker
and Chromium run observed 79 failures at the missing tool, DELETE route and
web controls. Tests use migrated D1 under workerd, the MCP endpoints named
below, genuine synthetic Access identities, temporary browser
profiles and the unchanged host-resource tripwire.

| Examples | Tests or capture evidence |
| --- | --- |
| E1, E3–E6, E9–E12 | `memory-forget-mcp.test.ts`, on the 2026-07-28 protocol with the permanent-forget case on both endpoints and the rest on the machine endpoint: compact result, cascaded history, lists/counts, keyword MATCH and FTS blob purge/integrity, one non-content removal record, sixteen-KiB multibyte content and ten tags, private grant denials before validation, invalid versions, stale rejection, one concurrent winner, retries, a forced losing batch after successful preflight, bucket deletion, real aborting triggers, missing migration, discovery and content-free logs. |
| E2, E7–E8, E13–E16 | `memory-forget-search.test.ts` and the MCP suite: lingering vectors and a held old owner keyword search filtered against final D1 state (MCP shares the same store search), both update orders, new identity after identical remember, delayed deletion visibility, thirty-minute confirmation, inspection and deletion failures, embedding outage independence, a gated late waitUntil upsert and sixty bounded removals read in 20-id gets excluding live ids. Missing migration isolates the sweep while embedding repair succeeds. |
| E10, E17, E24 | `memory-forget-worker.test.ts`: the FTS optimize and final state statements fail after the earlier writes without changing rows or index bytes (the MCP suite aborts the removal insert and head deletion with real triggers), exact owner HTTP outcomes, authenticated foreign-Origin rejection, machine and restricted-grant denial, zero-trip malformed id, one preflight plus one four-statement batch. Search tests observe no index call during either MCP or owner HTTP forget and the sweep's one/two database trips plus bounded inspection/deletion. |
| E18–E22, E24 | `memory-forget-web.test.ts`: row and pane menus, one shared versioned dialog, held real DELETE proving optimistic removal/counts/selection, adjacent focus without scrolling at a 900 px height, list and search entry points, explicit 503 retry, exact detail/history rollback with recovery reads held, preservation of a neighbor history's authoritative 404 during another failed forget, first list/search/Back-detail reads resuming after settlement, real concurrent version four with refreshed History, lost successful responses, read-only recovery of still-live heads, unavailable confirmation reads, failed conflict refresh without offering a stale version, authoritative 404 eviction, inherited-scope transitions, last-memory empty states, keyboard focus/trap/Escape and the phone detail path. |
| E18, E20, E24 cache races | `memory-forget-cache.test.ts`: cached infinite pages, both scopes, search and history, a held old read, browser Back to cached detail/history and real tab refocus during a held write, no guarded background reads, and exact rollback visibility; the forget journey owns the success state. The newly selected neighbor can load while the forgotten id stays blocked. |
| E18 journey | `tests/journeys/owner.e2e.ts`: real remember/update, history and comparison followed by web forgetting, summary, absent row after reopening and 404 history; deterministic locators, strict cache and zero retries. |
| E23 | `tests/captures/memory-forget-visual.capture.ts`: ten accepted hybrid states at 1440×900 light/dark and 390×844 light, thirty production PNGs. |
| E24 load budgets | Unchanged `memory-load-time.test.ts`, `load-time.test.ts` and `pnpm verify:load-time` enforce five-sample 4G cold-open (1000 ms) and intent-navigation (100 ms) budgets. |
| E25 | README, `docs/deployment.md` beside Vault's retention note, and ADR-0015 document permanent/version-guarded forgetting, the thirty-minute settle, D1 free pages without secure_delete, Paid/Free Time Travel retention and the limits of provider erasure. |

The thirty `memory-forget-<state>--<size>-<theme>.png` captures live in
`.local/verification/screenshots/`. States are
pane-menu, row-menu, confirm, forgetting, forgotten, failed, changed, last,
search and inherited. Compare them with the accepted hybrid B+C at prototype
commit `e2f7a5e`, `.work/prototypes/forget-memory/hybrid/`. Production keeps its
three columns and phone flow, shadcn menus/dialog, quiet pending row, neighbor
selection and focus, summary and empty states. Captures use genuine counts,
immutable versions and failures, and omit the prototype's scenario picker.
The failure copy also names the memory, as E20 requires. Data timestamps and
synthetic writer snapshots reflect the test fixture rather than the prototype.
Confirmation captures wait for Cancel's actual autofocus. Search captures use
keyboard selection of the real row menu so that its focus ring is visible.

The accepted always-present FTS optimize statement can compact shadow blobs
on a stale no-op. Its test therefore preserves canonical rows and removal
records and checks unchanged keyword semantics/integrity, rather than
requiring identical physical FTS segment layout. The Origin fixture carries a
valid Access identity so it reaches that guard. The many-memory cache fixture
uses its actual next row (102) and a unique keyword, avoiding the twenty-result
search cap. These correct test preconditions and oracles without changing the
accepted outcome.

Existing exact contract inventories include the owner DELETE route, nine
tools and eleven numbered migrations. The web error-message allowlist now
includes the contract's non-content MemoryChanged message. The existing
five-trip fifty-memory Cron backfill now includes one additional empty
removal-sweep read; its maintained assertion requires exactly six trips and
first proves that the removal table is empty.

Local synthetic-index evidence does not establish hosted deleteByIds call
limits, unknown-id behavior, or propagation timing.

Refine first found a held keyword search returning forgotten snippets and a
lost DELETE response restoring stale detail. Both now have failing-before-fix
runtime regressions. Keyword candidates are revalidated inside the existing
final D1 search batch. The browser reconciles ambiguous delivery with a read,
keeps an unreadable outcome hidden with a read-only Check again, and releases
rollback snapshots after settlement. A failed conflict refresh offers Refresh
memory until a new version is actually read. Captures also retain the summary
count, put alerts at the top of the pane, use a nonselected long search result,
and preserve inherited memories in the bucket-only last-memory scenario.

The second review reproduced a failed forget restoring a neighbor's history
after that history had already returned 404. Rollback now owns only the
subject's detail/history snapshots, preserving newer neighbor state. Mutations
also exposed first reads staying disabled after settlement: callbacks retain
their rendered disabled state as well as checking the live mutation cache, so
list, search and Back-detail observers see the enable transition. These four
production regressions have failing-before-fix and passing-after-fix keepers.

Mutation proof used disposable compiled runtimes in this worktree and the
normal host-isolated test harness. Seventy-two historical executions include
sixty-three killed mutations and nine original/final green results; narrower
maintained keepers now kill the original concurrency, detail/history rollback
and first-load gate evidence gaps. Two independent UI-discrimination limits
remain explicit: retaining only history is hidden by the evicted detail, and
default focus preserves scroll in the tested window. Production
still evicts history and uses preventScroll; source review confirms both,
without claiming that those individual lines have independent browser proof.

## Memory files (issue #67)

Acceptance commit `8f8c75d` precedes production changes. The first seven-file
run observed 105 failures, including missing file routes, metadata, migrations
and the CLI command. After fixture corrections and added cases, the acceptance
ledger recorded 113 expected failures and three passes: two harness probes and
the existing no-files reader. The full gate stopped at the missing migrations
after style, UI, types and complexity passed.

Memory file storage is exercised against the built Worker, real local D1 and
R2, and both owner/machine MCP endpoints on protocol 2026-07-28 (the MCP
transport, memory and machine-grant suites keep 2025-06-18) by
`memory-files-worker.test.ts`, `memory-files-mcp.test.ts`,
`memory-files-faults.test.ts`, `memory-files-audit.test.ts`,
`memory-files-migrations.test.ts` and `memory-files-sweep.test.ts`. CLI and Files drawer acceptance use the existing
isolated process/browser fixtures. Checkpoints observe labels only. The test
clock supplies request start and sweep time; publication evaluates its clock
predicate in the real D1 batch, with SQLite wall time substituted only by the
test wrapper.

| Example | Tests or capture evidence |
| --- | --- |
| E1 | `memory-files-cli.test.ts`, `memory-files-worker.test.ts`: real CLI attach, basename, exact JSON and digest, unchanged text version/time and authenticated Audit provenance. |
| E2 | The same suites: unchanged retry, one object, no extra audit or provenance write. |
| E3 | The CLI and Worker suites: replacement reports both digests, removes the old key and leaves one row; `memory-files-mcp.test.ts` projects exactly the current row per name in get. |
| E4 | `memory-files-cli.test.ts`, `memory-files-worker.test.ts`: a byte-identical 25 MiB real CLI round trip through the Worker with its declared length and digest, one-byte-over local refusal before HTTP, and Worker 413/411 gates before reading the body. |
| E5 | The Worker suite: exact quota guidance, no failed row/object/audit, and smaller replacement at the limit; the CLI relays the exact guidance. Quota fixtures seed metadata rather than upload a GiB. |
| E6 | The CLI, Worker and MCP suites: basename, 255/256 UTF-8 byte boundaries, byte-exact Unicode, empty files, separators, lone surrogates and CLI/MCP dot-name refusal; the Worker checks NUL and every C0/C1 control. HTTP normalization is documented below. |
| E7 | `memory-files-faults.test.ts`: both controlled publication orders for different bytes; identical concurrent bytes yield created/unchanged, one object and original provenance. |
| E8 | The same suite: both commit orders share the live quota guard; exactly one name publishes and the loser leaves no object or audit. |
| E9 | The same suite: both attach/forget orders and forget between authorization and pre-read; no dangling file row or residual object. |
| E10 | The same suite: post-put interruption, strict ten-minute publication boundary, sixty-minute sweep grace, ambiguous committed batch and unchanged retry; audit and publication stay atomic across a clock boundary within the batch. |
| E11 | `memory-files-cli.test.ts`, `memory-files-worker.test.ts`: readable-but-unwritable denial, unreadable/missing masking, revoked credentials and no stored side effects. |
| E12 | `memory-files-cli.test.ts`: authenticated `whoami` succeeds against the actual previous Worker before its missing file routes produce the specific unsupported-files guidance. |
| E13 | The same suite: another synthetic machine downloads into another directory, verifies SHA-256, emits only absolute-path metadata and appears in Audit. |
| E14 | The Worker suite: canRead permits ancestors and me; it and the CLI suite give unreadable and absent memories the same refusal with no audit or bytes. |
| E15 | `memory-files-cli.test.ts`: existing file/directory/symlink refusal before HTTP, explicit output path, no overwrite and no stdout bytes. |
| E16 | The same suite and `memory-files-transfer-cli.test.ts`: corruption/truncation cleanup, publication-time EEXIST, temporary-entry substitution before/during publication, signal cleanup and stalled-transfer cleanup. |
| E17 | `memory-files-cli.test.ts`, `memory-files-worker.test.ts`: missing name is File not found; a referenced missing R2 object is 503 and retains its row. |
| E18 | `memory-files-mcp.test.ts`: all get files by name, at most ten compact search files with exact counts, empty metadata, unchanged owner feed, and no extra D1 trip in keyword-only or available-meaning search. |
| E19 | The same suite: byte-free CLI guidance, destructive/non-idempotent guarded detach, and deployment inventory equal to real tools/list; the exact ten-tool inventory stays in the MCP discovery suites. |
| E20 | The same suite: current/stale digest detach with its exact result, object/audit facts, not-found retry and grant denials. |
| E21 | The same suite: all five successful lifecycle transitions, real CLI attach/download/replace, and canary absence from MCP, HTTP errors, CLI output/stderr, public/raw Audit and Worker logs. |
| E22 | `memory-files-worker.test.ts`, `memory-files-mcp.test.ts`, `memory-files-faults.test.ts`: owner forget removes three files and multiple versions in one batch, audits each, permits bucket deletion, rolls back on audit failure and sweeps failed inline deletes; MCP forget attributes each file audit to its endpoint. |
| E23 | The Worker suite: a genuinely stale forget version preserves all file rows, objects and audit facts. |
| E24 | `memory-files-web.test.ts`, `memory-files-recovery-web.test.ts`: Files/History controls, responsive label/tooltip, newest-first metadata and Details, no Files control once the last file is gone, cached intent preload, keyboard focus and reload/Back. |
| E25 | The same suites: Unicode owner download and IP/country audit, pending peer locks, named 404 with fresh detail/removal, 503 retry, late results across navigation/remounts and coordination with pending forget. |
| E26 | `memory-files-worker.test.ts`, `memory-files-web.test.ts`: attachment security headers for an HTML file, HEAD 405 without audit, owner/machine authentication boundaries and restricted-grant masking; owner downloads save a file without leaving the page. |
| E27 | `memory-files-audit.test.ts`, `memory-files-migrations.test.ts`: all five outcomes in API/Chromium, descendant filter (API), mixed Vault/file pagination, retained Vault facts, correct actors and file/mixed labels. |
| E28 | `tests/captures/memory-files-owner.capture.ts`: sixty production reader/sheet/Details/scroll-end PNGs for prototype C, described below. |
| E29 | `memory-files-web.test.ts`: separate intent-loaded Files script. `memory-load-time.test.ts` proves the added production reader measurements open the memory holding the attachment and render its Files count. `load-time.test.ts` and `pnpm verify:load-time` require their five-sample 4G medians (1000 ms cold, 100 ms after intent), alongside all existing measurements. |
| E30 | `memory-files-migrations.test.ts`, `pnpm verify:migrations`: empty/migrated/populated schema replay, complete Vault audit preservation and bucket backfill from the pre-file schema, previous-writer trigger, and actual previous-Worker forget refusing attached files with 503. |
| E31 | Local evidence does not establish a hosted cross-machine 25 MiB digest match, real R2 provisioning, or edge-supplied download Audit IP/country. |

`tests/captures/memory-files-owner.capture.ts` produces sixty production PNGs under
`.local/verification/screenshots/memory-files-*.png`: reader and Files sheet
for one-pdf, many-files, long-name, download-pending, download-missing and
download-unavailable, at 1440×900 and 390×844 in light and dark. Many-files and
long-name also capture Details; many-files captures the end of the independently
scrolling list. Every capture checks horizontal overflow. D1/R2 hold real
synthetic files with matching sizes and digests. Pending gates a real request,
missing detaches through MCP, and unavailable removes only the R2 object.
Compare each state, viewport and theme with the matching reader, files,
Details or result screen in `.work/design/attachments/selected-c/screens/`.
The prototype's scenario selector never enters production. CI distributes the complete corpus across ten Linux shards with three workers per runner.
The six-shard run reached 918 s in shard 2, dominated by existing CLI and capture
suites, so ten shards leave margin inside the unchanged fifteen-minute limit.
Coverage merging requires all ten Linux manifests plus macOS, with distinct
indexes and the same source. All checks and timeouts remain in force.

The compatible file Worker and CLI suites share one Worker per file, and MCP
shares one per endpoint. Before every example the fixtures clear
file, memory, machine-token, audit and removal rows, R2 keys and search state.
CLI cases and distinct synthetic machines keep separate private HOME/keyrings;
E13 downloads from a genuinely separate fixture. Fault-configured runtimes
remain independent. The complete C0/C1 HTTP oracle still checks every byte
and the encoded slash, with immediate per-code diagnostics on failure.
Path/header-only rejection examples send zero-length uploads: Miniflare/workerd
closes connections with unread request bodies, which can reset a subsequent
keep-alive request. E4's 411/413 probes instead leave the upload unfinished and
destroy each owned socket after reading its response, preserving proof that
the Worker rejects before reading. Bucket-grant denial examples keep their
nonempty inputs because that path consumes the body before authorization.
Production validation and body limits are unchanged. No transfer deadline is
removed; the later prune described below removed replayed assertions and the
2025-06-18 file-suite replay.

Refine added 21 regressions with red-before/green-after evidence, then one
additional stale-preload regression. `memory-files-transfer-cli.test.ts` runs
real sandboxed CLI processes on Linux and in the disposable macOS jobs. It
replaces a download's temporary entry during a held stream and immediately
before the actual hard link, checks that SIGINT and SIGTERM await partial-file
cleanup, and refuses a FIFO with no writer before HTTP. Slow uploads and
downloads must progress beyond the old ten-second total limit and retain
their exact digest; stalled transfers must report inactivity separately from
corruption. Integrity failures and stalled downloads leave neither a
destination nor a temporary file. These tests use the real ten-second idle
limit, with no test-only product setting; throttled transfers take about
thirteen seconds each, plus the stalled-transfer waits. The existing file CLI
suite retains overwrite, truncation, authorization and 25 MiB boundary checks.

The owner Files drawer is exercised by `memory-files-web.test.ts` and
`memory-files-recovery-web.test.ts`: intent-only script loading, cached detail,
newest-first metadata, Unicode browser downloads, blob URLs retained through
the first second and eventually revoked under a controlled clock, pending peer locks across
closing/reopening and A→B→A navigation, delivery of a late 404 result to a
remounted drawer, missing-file refresh of the original memory after navigation,
refresh coordination with pending forget, refresh failure, unavailable-object
retry, keyboard focus and URL reload/Back.
The preload regression holds a genuine detail response after D1 has read the
file, detaches it through MCP, and releases that old response only after the
download returns 404. It requires a subsequent detail read and removal of the
last row and Files control. Chromium's existing fixed-clock seam advances
staleness by 30,001 ms without a real thirty-second wait.

`memory-files-sweep.test.ts` walks more than 1000 real objects across Cron
invocations, recovers a rejected persisted cursor, and holds a genuine
embedding call while Cron independently lists R2 and deletes old garbage.
`file-operation-statements.test.ts` also rejects a saved position without
"cursor" in its error, requires the next invocation to collect old garbage,
and keeps the saved position when the `FILES` binding is missing.
`deploy.test.ts` drives the deploy command's bucket provisioning with
synthetic command responses. Audit uses its existing rows and disclosures
for all five file outcomes; its file suite covers Vault pagination and
descendant filtering plus file-only and mixed activity column/region labels.
Vault-only labels and captures remain unchanged. The MCP suite also compares
the deployment guide's tool inventory with a real tools/list response.

Existing exact MCP inventories grow from nine to ten tools (`detach`), and
the numbered migration inventory grows from eleven to thirteen
(`0012_memory_files.sql`, `0013_audit_file_entries.sql`). Exact get results add
`files: []`; compact MCP search keys add `files` and `fileCount`. The owner
feed stays unchanged. `memory-forget-worker.test.ts` requires one preflight
plus one six-statement batch rather than four statements, with rollback
injection moving from indexes 2/3 to 4/5. The file audit insert and file-row
delete precede head deletion. Complete Cron D1 inventories add the file
sweep's cursor read/persist: `memory-forget-search.test.ts` changes 3→5 before
settle and 4→6 after settle; `memory-search-sync.test.ts` changes 6→8 for
backfill. Existing memory-index counts and bounds remain unchanged.

`routes-worker.test.ts` adds owner `GET /api/memories/:id/files/:name` and
machine `PUT`/`GET /api/machine/memories/:id/files/:name`. `vault-cli.test.ts`
adds attach/download to root usage. `http-error-status.test.ts` adds
`InvalidFile:400`, `FileNotFound:404`, `FileChanged:409`, `FileTooLarge:413`
and `FileQuotaExceeded:409`; the 400-tag allowlist adds only `InvalidFile`,
and the web public-message allowlist adds only `FileNotFound`.
`reveal-worker.test.ts` adds `audit_entries_bucket` to the current-schema
index inventory while retaining all previous indexes. Historical migration
fixtures prove their original rows/indexes before applying 0013 and calling
the current Worker.

The E27 source assertion now attributes the fixture's owner MCP detach and
owner HTTP forget to the owner, with null machine names; attach, replace and
download retain LG16. The original unconditional LG16 assertion misstated
those authenticated callers. E24 requires Files and History adjacency in the
DOM at both sizes, but same-row/left-to-right geometry only on desktop: the
accepted C phone reader wraps History onto the next line. These correct the
oracles to match the fixtures and selected prototype. Stale-forget fixtures
create version two before rejecting version one; History selectors include
its count, NUL is checked over HTTP rather than impossible argv, and download
cleanup inspects its own destination directory rather than keyring HOME.
Refine added regressions without changing existing acceptance assertions.

The accepted transport deviation for E6 is that raw HTTP `.` and `..` file
segments, literal or percent-encoded, normalize before file validation and
answer 404. CLI and JSON MCP refuse dot names with `InvalidFile`; invalid
names that reach HTTP validation still receive `InvalidFile` and store
nothing. Hosted E31 remains separate from local Miniflare evidence.

A later prune removed replays of a stronger keeper: Worker name rows repeated
by the C0/C1 loop, the Worker 25 MiB round trip (the CLI moves 25 MiB through
the Worker), CLI quota and ancestor replays, the 2025-06-18 MCP replay and
endpoint-independent MCP repeats, the harness self-tests, the E29 browser
samples without a budget, the attachment-only migration check, and drawer
cases repeated by A→B→A navigation. Each removal was proven by a production
mutation that a remaining test turns red. It also strengthened weak oracles:
the CLI client provenance, the 256-byte refusal message, dangling-symlink
refusal, the exact detach result and messages, and the clock-crossing
publication outcome.
## Self-hosted installation

`worker.test.ts` installation E5–E7 drives the built Worker under workerd
with a synthetic Access issuer. Each rejection keeps its original status
and byte-identical body, writes exactly one public reason, and keeps the
assertion, claim values, configured values, and query string out of captured
logs. Valid and synthetic local owners emit no rejection. The malformed
assertion fixture uses random hexadecimal bytes so its text cannot collide
with the public `malformed-assertion` reason; E6's assertion is unchanged.
The log observer waits for the Worker's newline-terminated output, which
workerd may split across chunks or flush after the response, and requires
exactly one line across its stdout and stderr, so raw JWKS errors cannot escape the check by omitting the event
name. A loopback HTTP issuer either returns a failure body containing synthetic
private values or closes the socket before sending a response. The latter
exercises a real fetch rejection: throwing from Miniflare's JavaScript outbound
callback instead produces an HTTP 500 and never reaches the network-error
handler. Both cases recover on the next fetch. HTTP failure-body logging is
rejected by the private-value check.

`configuration.test.ts` E8 requires observability while its existing E5
still forbids installation identifiers. Automatic invocation logs are disabled
to avoid full request URLs; custom rejection logs remain enabled.
A separate E6 configuration check requires invocation logs to stay disabled,
including when removing that setting would restore the platform default.
`deploy.test.ts` E9 runs the deploy command with fake Wrangler responses,
proving name-only missing-secret notices, advisory list failures whose
errors stay hidden, and no secret check after a failed deployment. Wrangler
4.147.0's locked implementation and its [command documentation](https://developers.cloudflare.com/workers/wrangler/commands/workers/#secret-list)
confirm `--format json` lists name/type records without values.

The installation guide is reviewed against E10; the operations
reference and README fulfill E11. Existing MCP inventory and access-guidance
tests now read `docs/install.md`; their assertions are unchanged. E1–E4
require a real Cloudflare installation and are not claimed by local verification.

### Owner approval

Issue #82 slice 1 is exercised through the built Worker, migrated local D1,
and the real CLI in a private keyring. `owner-approval-worker.test.ts` covers
E1–E30's marks, inheritance, grant-first decisions, remembered subsets,
retry keys, windows, limits and cleanup. It also proves both commit orders
for owner decisions and withdrawal (each is one batch, so committing them in
turn is the overlap), and holds a D1 checkpoint to prove that a mark or grant
committed between the read and delivery defeats it.
For #131, the new-mark cases approve an attempt requesting two paths while
only one is marked, then mark the second path. Both once and 1-hour approvals
receive HTTP 410 `ApprovalExpired { reason: 'changed' }` while still valid,
without values, state changes or delivery audit rows. Expired windows keep
reason `expired` even after the same mark change.
`owner-approval-invariants.test.ts` holds D1 checkpoint boundaries to prove
that a competing attempt, a withdrawal or a mark committed after a remembered
or approved read defeats delivery.
Unmarked runs retain one authentication statement, one read batch and one
audit batch. A capable CLI's retry payload is checked in that read batch,
even after the last mark is removed.

`owner-approval-cli.test.ts` proves that a run needing approval returns at
once with exit 75, the link and the attempt id on stderr, starts no command
and leaves its request pending (ADR-0022). The run given `--approval` waits
under the same request, the exact injected bytes and child's exit status
survive, remembered approval is silent across agent sessions, and real
SIGINT/SIGTERM withdraw before exiting 130/143. A fake server proves the
first pending answer is asked once and never withdrawn. Fake HTTP failures
prove that retries begin only after a pending response and keep the same
attempt. `approval-wait.test.ts` uses Effect TestClock for the ten-minute
local deadline, retry pacing and the three-second withdrawal bound.
The real CLI also receives SIGINT and SIGTERM while its first values request
is held. The fake server releases its answer only after the CLI prints
`Cancelling the run…` on stderr, proving it has handled the signal without
a timed sleep. A late pending answer is withdrawn; a late values answer is
discarded. Both exit 130/143 without starting a command. TestClock proves
that a stalled first answer gets at most three more seconds and that no
withdrawal is sent without a known request id. With no id, the CLI prints
`The run was cancelled. Nothing was delivered.` An undecided request left
on the server expires after the usual ten minutes.
The changed-coverage fake-server cases check the first answer and the wait
loop: both exit 75, start no command, and print exactly
`The secrets that need approval changed while you waited. Run again without --approval to ask again.`
The server's `expired` and `withdrawn` answers retain their existing message.

`owner-approval-migration.test.ts` runs the previous Worker's actual source
against migration 0016 and checks its audit inserts, claims and indexes.
`owner-approval-released-cli.test.ts` executes v0.3.2's actual error-mapping
functions. It also bundles the actual v0.6.0 CLI with its own released contract
and runs it in a private keyring against a synthetic server. For `changed`,
it prints `The approval request expired. Run again to ask again.` on stderr
and exits 75, both on the first answer and after a pending response.
`owner-approval-audit-web.test.ts` renders every new event in
Chromium and proves the existing bucket and secret filters, owner IP and
country, and approval id and duration details. All values and identities are
synthetic. Approval pages and Vault controls belong to slice 2 (#120).
