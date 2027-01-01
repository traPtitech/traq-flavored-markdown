# Releasing npm packages and the Go module

This is a maintainer runbook. It records the operational steps for publishing;
it is not required reading for ordinary contributions.

## Release policy

The public npm packages and the root Go module share one release version.

| npm package                                 | Package directory             |
| ------------------------------------------- | ----------------------------- |
| `@traq-flavored-markdown/core`              | `packages/core`               |
| `@traq-flavored-markdown/plugin-commonmark` | `packages/plugins/commonmark` |
| `@traq-flavored-markdown/plugin-extensions` | `packages/plugins/extensions` |
| `@traq-flavored-markdown/plugin-traq`       | `packages/plugins/traq`       |
| `@traq-flavored-markdown/sdk`               | `packages/sdk`                |
| `@traq-flavored-markdown/editor-core`       | `packages/editor/core`        |
| `@traq-flavored-markdown/profile-traq`      | `packages/profiles/traq`      |
| `@traq-flavored-markdown/traq`              | `packages/runtimes/traq`      |
| `@traq-flavored-markdown/editor-traq`       | `packages/editor/traq`        |
| `@traq-flavored-markdown/editor`            | `packages/editor/engine`      |
| `@traq-flavored-markdown/editor-vue`        | `packages/editor/vue`         |

The Go module `github.com/traPtitech/traq-flavored-markdown` uses the repository
tag `v<version>`. It includes `packages/runtimes/traq/go/parser.wasm` alongside
the public packages. Examples and integration tests use private modules.

The workflow synchronizes npm manifests, `bun.lock`, Go requirements and sums,
and `go.work` in its isolated runner. After validation it commits the release
metadata, publishes npm packages, pushes the shared tag, and creates the GitHub
Release. Go major versions above v1 require a versioned module path.

## Prepare and validate

All phases consume the same release plan: npm packages in dependency order,
the shared tag, generated output paths, changed release files, artifacts, and the
source revision. In the workflow, `RELEASE_SOURCE_SHA` keeps that revision stable
through the release metadata commit.
The plan is derived from the workspace descriptor, manifests, and managed output
index. The version parser is shared by npm, Go, and external consumer checks;
stable releases use the `latest` dist-tag and prereleases use `next`.

`--plan` and `--files` inspect local inputs. `--inspect` also reads the npm
registry and remote Git tags without changing them. Local use is optional and
helps investigate a failed workflow.

```sh
bun run release -- v0.1.8 --plan
bun run release -- v0.1.8 --prepare
bun run release -- v0.1.8 --check
bun run release -- v0.1.8 --dry-run
bun run release -- v0.1.8 --inspect
```

`--prepare` updates npm versions and internal peers, `bun.lock`, all internal
Go requirements including the example, and `go.work` replacements. It does not
commit, tag, or publish. The lower-level `tools/workspace/release-go.ts` commands remain
available for isolated module diagnostics. `bun run check` verifies generated
sources and compares the ABI, semantic contract and source fingerprint of the
tracked Go Wasm with a fresh build. Binary hashes can differ across toolchains.
A temporary Go consumer with `GOWORK=off` loads the tracked Wasm, compiles v1,
parses a message, processes an existing document and closes the handles.

## Normal release

From the Actions page, run `Release npm and Go packages` on the default branch.
Select whether to increment `patch`, `minor`, or `major`, then turn off `dry_run`.
Do not run a local build, dry run, `--prepare`, or create a tag.

CI runs the full checks on pull requests and default-branch pushes. The release
workflow pins the triggering SHA and requires its latest default-branch push CI
run to have completed successfully. The verified SHA and CI URL appear in the
workflow summary.

The workflow checks out that pinned source revision, calculates the next stable
SemVer version from its root `package.json`, synchronizes and validates npm and
Go release metadata, and runs `bun run generate` to update bindings and the
bundled Go Wasm. It verifies the generated contract while building the npm
distributions and tests the bundled parser from a separate Go module.
It commits the synchronized manifests,
`bun.lock`, `go.work`, Go sums, and tracked Go Wasm to the default branch with
the message `chore(release): <version>`. It publishes the npm workspaces in
dependency order derived from their manifests, then publishes
the shared tag for that commit. The workflow
then creates a GitHub Release with generated notes. These increment options
produce stable npm releases using the `latest` dist-tag. The global
`package-publish` concurrency group serializes queued releases.

The workflow uses GitHub Actions OIDC and only accepts manual dispatch from the
default branch. A dry run synchronizes and validates metadata, builds the same
artifacts, and packs the npm workspaces on its isolated runner without
committing, tagging, publishing, or creating a GitHub Release.

## Release commit permissions

The workflow verifies CI on the source commit before it generates a new
metadata commit. Only the step that pushes this new commit to `main` uses
the repository's write-enabled deploy key.

- Limit the `release` GitHub environment to the `main` branch and store the
  private key in its `RELEASE_DEPLOY_KEY` secret.
- Register the matching public key under **Settings → Deploy keys** with write
  access. The workflow pins GitHub's Ed25519 host key from the
  [GitHub metadata API](https://api.github.com/meta).
- Allow **Deploy keys** to always bypass the **Main required checks** ruleset.
  This applies to every write-enabled deploy key in the repository. Keep
  deletion and force-push protection in **Main** with an empty bypass list.

The workflow uses `GITHUB_TOKEN` for tags and the GitHub Release, and a
short-lived OIDC identity for npm publishing.

## Trusted publishing

For a new npm name, including a renamed package, first publish under that name
using an npm maintainer account with permission to publish to the scope.
See [publishing scoped public packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/).

Configure a GitHub Actions trusted publisher in the npm settings of each
existing package:

- Organization or user: `traPtitech`
- Repository: `traq-flavored-markdown`
- Workflow filename: `release.yml`
- Environment: `release`
- Allowed action: enable direct `npm publish`; otherwise a new configuration only
  permits staged publishing

Set up the trusted publisher when a workflow release is ready. Complete its
first successful publish within two days to validate the configuration.

## Recover from a partial publication

Run `Release npm and Go packages` on the default branch and enter the full SHA
of the existing `chore(release): <version>` commit in `resume_commit`.
The workflow uses the version from that commit. Its parent must have passed
default-branch push CI, and rebuilding from that parent must reproduce the
release commit's tree. The workflow resumes publication from the existing
release commit. Leave `dry_run` enabled to validate and pack the release, then
turn it off to publish.

To inspect or recover a release locally, check out the exact release commit,
verify the artifacts with `bun run check`, and inspect the remote state before
resuming:

```sh
bun run release -- v0.1.8 --inspect
bun run release -- v0.1.8 --resume
```

`--dry-run`, `--inspect`, `--publish` and `--resume` verify every local npm
archive against the consumer entry points before publication. This includes
packages still pending after an interrupted release.

`--resume` checks every npm version and release tag, skips completed actions,
and publishes only missing packages and tags. A remote tag pointing to a
different commit stops publication. Before publishing pending packages,
`--resume` checks that any local tag awaiting a push points to the release
commit. `--publish` performs the npm portion alone.

The workflow creates the GitHub Release after publication. For a local
recovery, create the GitHub Release if needed. To verify that a fresh Go
consumer can fetch and use the published SDK, run
`bun run check:go-consumer v0.1.8 --remote`.
If the published content needs correction, prepare a new version.

For npm's current settings, see its
[trusted-publishing guide](https://docs.npmjs.com/trusted-publishers/) and
[`npm trust` reference](https://docs.npmjs.com/cli/v11/commands/npm-trust/).
