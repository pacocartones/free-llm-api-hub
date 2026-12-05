# Preparing dataset releases

This is the stable local preparation procedure. Tags pin data; GitHub Releases
and uploaded snapshot assets are separate. A tag does not prove green CI or
owner approval. Never move an existing tag or bulk-publish missing releases.

## With the scripts

For a new release, [RELEASING.md, *Release with the scripts*](../RELEASING.md#release-with-the-scripts)
automates this procedure; the rules it follows are the ones of RELEASING.md and this page:

- `npm run release:pr` (script 1) fetches with the refspec below, works only from
  `refs/remotes/origin/main`, and writes the release pull request with its checklist and notes.
- After the merge, the `snapshot` job of `Tag release` does steps 2 and 3 below for the new tag in CI: a
  checkout of the tagged commit, `npm ci --ignore-scripts`, `npm run check -- --strict`, `npm test`,
  `npm run release-snapshot` and `sha256sum -c SHA256SUMS`. Its tooling commit is the tagged commit itself,
  and its Node version is 24.
- The `draft` job creates a draft release on the existing tag (step 5's notes come from the release pull
  request, with `### Verify` filled from `snapshot.json` and `SHA256SUMS`); it never publishes.
- Step 6 is `scripts/release-publish.sh vX.Y.Z check`, then `publish`, run by the maintainer after the
  owner's OK, recorded in the release pull request.

The steps below stay valid as the fallback, and for any historical tag.

## Fetch official dataset tags

Use a full clone whose `origin` is the official repository. Fetch main and an
explicit, pruned copy of origin tags before either CLI:

```bash
git remote get-url origin
git fetch --no-tags --prune origin \
  "+refs/heads/main:refs/remotes/origin/main" \
  "+refs/tags/*:refs/remotes/origin/tags/*"
```

The separate `refs/remotes/origin/tags/` namespace is the local snapshot of
official origin tags. It must be refreshed using that exact refspec: ordinary
`git fetch --tags` is insufficient. The CLIs never fetch or modify refs themselves.
Arbitrary local `refs/tags/` cannot become a baseline. A candidate must have a
strict dataset SemVer name, match `data/providers.json.version` at its commit,
and belong to fetched `origin/main`. Changelog candidates must also be reachable
from HEAD; the highest coherent version wins. Missing/unusable fetched tags
fail explicitly. This trusts the configured official origin and the last fetch,
not a signature or a live guarantee that the remote has not changed.

## Local, reviewable preparation

1. Fetch as above. Select an existing dataset tag explicitly and record its
   full commit (`git rev-parse refs/remotes/origin/tags/vX.Y.Z^{commit}`). Check its version,
   membership in main and green CI at that exact commit. A current main build is
   not verification of a historical tag.
2. In a separate checkout of that exact commit, run `npm ci --ignore-scripts`,
   then `npm run check -- --strict` and `npm test`, in that order: the build in
   `check` writes the generated files the tests read, which are not committed.
   Review any historical failure rather than replacing historical data with today's build. Do not execute an unreviewed
   historical workflow or grant it credentials.
3. From the reviewed tooling checkout at the repository root, run:

   ```bash
   npm run release-snapshot -- v2.13.0 /tmp/free-llm-api-hub-v2.13.0
   cd /tmp/free-llm-api-hub-v2.13.0
   sha256sum -c SHA256SUMS
   ```

   Choose a new directory: the tool refuses to overwrite one. It resolves a
   fetched origin tag, checks ancestry against fetched `origin/main`, checks the
   dataset version, and reads JSON/schema directly from that immutable commit.
   Dirty working data never becomes a snapshot. It makes no network requests.
   Run from a committed tooling checkout: modifications or staged changes to
   `scripts/release-snapshot.mjs`, `scripts/lib/provider-csv.mjs`,
   `scripts/lib/release-tags.mjs` or `package.json` are rejected. Each required
   generator must be tracked. Unrelated working data is ignored, since the
   snapshot reads its data from the resolved tag commit.

   - `providers.canonical.json`: byte-exact tagged `data/providers.json`.
   - `providers.json`: dataset JSON with `env_key` removed, matching the published
     `providers.json` projection (not the API v1 compatibility projection).
   - `providers.csv`: the existing scalar CSV projection, using the reviewed
     tooling checkout's formatter and columns; nested data remains in JSON and
     formula-like strings retain spreadsheet escaping.
   - `schema.json`: byte-exact tagged canonical schema for the dataset JSON.
   - `snapshot.json`: tag, full data commit, full `toolingCommit`, `nodeVersion`,
     dataset version and file roles.
   - `SHA256SUMS`: sorted SHA-256 hashes of every other asset.

   To reproduce, check out the manifest's `toolingCommit` in a clean full clone,
   use its recorded Node version, fetch official tags as above, and run the same
   command for the recorded tag. Verify the resolved data commit equals the
   manifest's `commit` (do not accept a moved tag), then compare `SHA256SUMS`.
   Both commits and Node version are part of artifact identity; identical data
   prepared by another tooling commit intentionally yields a different manifest.
   Record both commits in the review. Old tags
   can have different schema shapes; independently validate the JSON against
   its tagged schema before approval. Checksums establish byte identity, not
   signatures, provenance or CI success.
4. Reconcile CHANGELOG.md manually. `npm run changelog-draft` starts at the highest
   reachable coherent fetched-origin dataset version, so it intentionally does not reconstruct missing
   historical releases. For a past release review the previous-tag comparison,
   merged PRs and original notes. Cite every user-facing PR and preserve `Thanks
   @user` using the merged PR author, never the author or committer of the merge commit. Do not treat
   git authors as verified GitHub identities. The miner tracks only its explicit
   HISTORY_FIELDS plus additions: removals, other fields and schema changes need
   manual review. Review major-version migration guidance separately.
5. Prepare English notes using `.github/release-template.md`, including the
   exact data commit, canonical JSON hash and `sha256sum -c SHA256SUMS` instructions.
   Have the maintainer review the notes, asset hashes, CI evidence, contributor
   credits and cadence reason (a), (b) or (c) from RELEASING.md.
6. Only after the owner's explicit OK may the maintainer create/publish a GitHub
   Release on the existing tag and upload those reviewed assets. Do not pass an
   automatic tag-creation option. No workflow publishes a release: the `draft`
   job of `Tag release` creates only a draft for a tag it created in the same
   run, and publication stays with the maintainer (`scripts/release-publish.sh`);
   the local tools require no secrets. Never auto-promote old
   tags or silently fill the release gap.
