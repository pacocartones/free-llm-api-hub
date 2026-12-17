# MCP release setup

The [product checklist](mcp-productization.md) defines the distribution promises and
the host checks repeated for each release. This is the maintainer procedure for external setup and release.
The [workflow](../.github/workflows/release-mcp.yml) and
[guard](../scripts/check-mcp-release.sh) are the executable source of truth.

## Package and validation

`packages/mcp` is a public-ready npm package named `free-llm-api-hub-mcp`. Its
`mcpName` is `io.github.pacocartones/free-llm-api-hub`; the matching npm entry in
`server.json` uses stdio. Neither metadata nor a successful schema check establishes
publication or ownership. The vendored schema is from the official `$schema` URL;
refresh it with the manifest URL when the Registry changes its format.

Before release, from the repository root:

```bash
npm --prefix packages/mcp ci --ignore-scripts
npm --prefix packages/mcp test
npm --prefix packages/mcp run test:pack
npm --prefix packages/mcp run validate:server-json
node --test scripts/release-mcp.test.mjs
npm test
npm run check
```

The pack test installs a real archive in a temporary consumer directory and speaks
MCP to its installed CLI using public fixtures. It needs npm registry access for
dependencies, but no keys or provider account. Every tool in the README's
[tool table](../packages/mcp/README.md#tools) is read-only.
The package README has current checkout and version-pinned npm configuration for
Codex, Claude and VS Code; do not claim host certification from SDK-only tests.

## External controls to recheck before each release

Only the maintainers named in [governance](../GOVERNANCE.md) decide releases. Do not
add publisher accounts or change repository permissions as part of this procedure.

1. **npm ownership.** Confirm the maintainer's npm account, its ownership of
   `free-llm-api-hub-mcp` and 2FA. List the published versions with
   `npm view free-llm-api-hub-mcp versions --registry=https://registry.npmjs.org/`:
   the version you release must not be there yet, unless only its Registry stage is
   missing (see [Release and recovery](#release-and-recovery)). The first version came
   from the one-time [First publication bootstrap](#first-publication-bootstrap) below, now
   done; later versions come from `release-mcp.yml`.
2. **GitHub environment.** Check that the `release-mcp` environment has **LeonMAG as
   a required reviewer** and prevent self-review. Restrict deployments to the intended
   `mcp-v*` tags and protect tag creation using repository rulesets. Maintain the
   mandatory LeonMAG PR review before merging release changes. Referencing the
   environment in YAML does not configure these protections. Do not release if the
   repository plan cannot enforce the required review.
3. **npm trusted publisher.** In package Settings → Trusted publishing, check that the
   trusted publisher is GitHub Actions with owner `pacocartones`, repository `free-llm-api-hub`, workflow filename
   `release-mcp.yml` (filename only), environment `release-mcp`. The workflow uses
   direct `npm publish`, so its trusted connection must permit that action. No
   `NPM_TOKEN`/`NODE_AUTH_TOKEN` secret is needed or referenced. Use GitHub-hosted
   runners and an npm/Node combination meeting the
   [official prerequisites](https://docs.npmjs.com/trusted-publishers/). If the
   connection has to be added again, add it close to release: npm expires an unused new
   connection after two days. Check that npm settings still disallow traditional
   publishing tokens and that no obsolete token is left.
4. **Registry identity.** Confirm that GitHub OIDC from this repository can publish
   the `io.github.pacocartones/` namespace. `package.json.mcpName` must match the
   manifest and the public npm artifact. Check the official
   [authentication](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx)
   and [GitHub Actions](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/github-actions.mdx)
   guidance. The workflow uses a release-pinned, checksum-verified publisher and
   `login github-oidc`; local schema validation does not test namespace rights.
5. **Explicit enablement.** A release runs only while the repository Actions variable
   `NPM_PUBLISH_ENABLED` is exactly `true` (its current value is under Settings → Secrets and
   variables → Actions → Variables; set it to `false` to stop releases). The guard checks it again in
   the protected publishing job, including failed-job reruns.

## First publication bootstrap

Done: npm configures a trusted publisher only in the settings of a package that exists, so
the first version could not come from `release-mcp.yml`. A one-time, hand-run workflow
published it from `main` in the `release-mcp` environment, with provenance and a short-lived
npm token, behind a guard that refused any version npm already had. That version is on npm;
the workflow, its guard and its test were removed afterwards, and every later version goes
out with `release-mcp.yml`. Nothing here is left to do.

### What the first publication taught us (2026-11-27)

- **Self-review.** With *Prevent self-review* on, the account that started the run cannot approve it. If the owner starts the run, either the second reviewer (LeonMAG) approves it, or *Prevent self-review* is switched off for that run with the owner's OK and switched back on right after. The same applies to the `mcp-vX.Y.Z` tag runs of `release-mcp.yml` when the owner pushes the tag.
- **Staged publishing.** A granular token created with "publish and stage" sends the version to npm's **staged publishing**: npm shows a provisional `0.0.0-stage` and holds the real version until the package owner approves it on npmjs.com. Until then, a workflow step that verifies what was published fails. That is expected: after the owner approves, verify by hand (`npm view free-llm-api-hub-mcp versions`, the provenance attestation and `npm audit signatures`) and re-run the verification if needed.
- **Environment branch policy.** The bootstrap ran on `main`, so `release-mcp` allowed `main` for that run only; it accepts deployments only from `mcp-v*` tags again (see [SECURITY.md](../SECURITY.md#release-tag-integrity-and-follow-up-settings)).

## Release and recovery

After mandatory review and merge, choose an unused version and align package,
lockfile and manifest versions in a reviewed change. A maintainer may then push its
matching `mcp-vX.Y.Z` tag at the intended commit on main. This guide does not create
tags or publish anything automatically.

The test job has no OIDC permission. It builds and exercises the tarball, then uploads
it as an artifact. Only the environment-protected publish job has `contents: read`
and `id-token: write`; it downloads that exact artifact and publishes with lifecycle
scripts disabled and provenance enabled. No test or dependency lifecycle script is
run with publishing identity. A signature check of the installed public version runs
before the Registry metadata is submitted.

Verify the npm version, contents, provenance/signatures and Registry entry after the
run. Registry publication is metadata indexing, not marketplace acceptance or an
extension release. If npm succeeds and Registry fails, inspect the failed stage and
rerun the job: exact-version checks skip the npm version already present. Existing
HTTP 200 responses alone do not prove artifact integrity. For propagation delays,
inspect registry state before retrying; never delete or overwrite a published version
just to rerun. Set the enablement variable to false to stop subsequent attempts.
