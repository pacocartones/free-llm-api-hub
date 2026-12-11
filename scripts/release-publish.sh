#!/usr/bin/env bash
# release-publish.sh — script 2 of a dataset release: check the draft release that `Tag release` created, publish it,
# read it back. Bash with gh, git, sha256sum, curl and standard text tools only (no npm, no node, no jq: gh --jq), so
# it runs from Git Bash on Windows too.
#
#   scripts/release-publish.sh vX.Y.Z check     read only: GO or NO-GO, nothing written to GitHub
#   scripts/release-publish.sh vX.Y.Z publish   check again, then one PATCH: draft=false, prerelease=false, make_latest
#   scripts/release-publish.sh vX.Y.Z reread    read only: the published release, its assets, the Mirror dataset runs
#
# Run it from a full clone of the repository (it refreshes refs/remotes/origin/main and refs/remotes/origin/tags/* with
# the explicit refspec of docs/release-preparation.md and reads blobs at the tag). It keeps nothing between runs but a
# new working directory under the system temporary directory, which it refuses to reuse. RELEASING.md, "Release with
# the scripts"; the markers it parses are written by scripts/release-pr.mjs (scripts/lib/release-pr.mjs).
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash: keep "repos/…" and "/…" arguments as they are
export LC_ALL=C

# --- pure functions (scripts/release-publish.test.mjs runs them on fixtures, with no network) --------------------

# stdin → stdout: CR removed, trailing blank lines removed, one final newline.
normalise() { tr -d '\r' | sed -e :a -e '/^[[:space:]]*$/{$d;N;ba' -e '}'; }

# download DIR NAME URL: curl writes NAME inside DIR, given as a bare file name. In Git Bash curl is a native Windows
# program, and MSYS_NO_PATHCONV=1 above keeps a /tmp/… path from being converted for it (curl then exits 23).
download() { (cd "$1" && curl -fsSL --retry 2 -o "$2" "$3"); }

# count_lines FILE LINE: how many lines of FILE (CR ignored) are exactly LINE.
count_lines() { tr -d '\r' < "$1" | grep -c -x -F -- "$2" || true; }

# extract_notes BODY_FILE TAG → the release notes between "## Release notes (TAG)" and "<!-- end of release notes -->".
# Fails (status 1, message on stderr) when a marker is missing, appears twice, or comes in the wrong order.
extract_notes() {
  local text tag="$2" start end s e m c
  text="$(tr -d '\r' < "$1")"
  start="## Release notes ($tag)"; end='<!-- end of release notes -->'
  for m in "$start" "$end"; do
    c="$(grep -c -x -F -- "$m" <<< "$text" || true)"
    [[ "$c" == 1 ]] || { echo "marker '$m' appears $c time(s); expected once" >&2; return 1; }
  done
  s="$(grep -n -x -F -- "$start" <<< "$text" | cut -d: -f1)"; e="$(grep -n -x -F -- "$end" <<< "$text" | cut -d: -f1)"
  (( e > s )) || { echo "the end marker comes before '$start'" >&2; return 1; }
  sed -n "$((s + 1)),$((e - 1))p" <<< "$text" | sed -e '/[^[:space:]]/,$!d' | normalise
}

# release_reason BODY_FILE → a, b or c from the one "Release reason: (x)" line.
release_reason() {
  local c; c="$(tr -d '\r' < "$1" | grep -c -E '^Release reason: \([abc]\)$' || true)"
  [[ "$c" == 1 ]] || { echo "'Release reason: (a|b|c)' appears $c time(s); expected once" >&2; return 1; }
  tr -d '\r' < "$1" | sed -n -E 's/^Release reason: \(([abc])\)$/\1/p'
}

# ok_text BODY_FILE → the OK quoted under the reason line (">" lines after it), without the "> ".
ok_text() {
  tr -d '\r' < "$1" | awk '
    /^Release reason: \([abc]\)$/ { f = 1; next }
    f == 1 && /^[[:space:]]*$/ && !started { next }
    f == 1 && /^>/ { started = 1; sub(/^> ?/, ""); print; next }
    f == 1 { exit }'
}

# release_title BODY_FILE → the text of the one "Release title: …" line.
release_title() {
  local c; c="$(tr -d '\r' < "$1" | grep -c -E '^Release title: .+$' || true)"
  [[ "$c" == 1 ]] || { echo "'Release title:' appears $c time(s); expected once" >&2; return 1; }
  tr -d '\r' < "$1" | sed -n 's/^Release title: //p'
}

# before_verify NOTES_FILE / verify_part NOTES_FILE: the notes split at their one "### Verify" line.
before_verify() {
  [[ "$(count_lines "$1" '### Verify')" == 1 ]] || { echo "'### Verify' must appear exactly once" >&2; return 1; }
  tr -d '\r' < "$1" | sed -n '/^### Verify$/q;p' | normalise
}
verify_part() {
  [[ "$(count_lines "$1" '### Verify')" == 1 ]] || { echo "'### Verify' must appear exactly once" >&2; return 1; }
  tr -d '\r' < "$1" | sed -n '/^### Verify$/,$p' | normalise
}

# placeholders_left FILE: succeeds (status 0) and prints them when any "{{" remains.
placeholders_left() { grep -n -F '{{' "$1"; }

# notes_problems FILE: one line per problem (rule 6, retired markers, placeholders, comments, headings, length).
# Code spans and fenced blocks are left out of the placeholder and heading checks, as in scripts/lib/release-pr.mjs.
notes_problems() {
  local f="$1" prose chars
  prose="$(tr -d '\r' < "$f" | awk '/^```/ { fence = !fence; next } !fence' | sed -e 's/`[^`]*`/``/g')"
  grep -q -i -E 'generated (by|with) \[?(claude|chatgpt|openai|gpt-?[0-9]|copilot|gemini|codex|cursor|an? (ai|llm|language model)\b|ai\b|llm\b)' "$f" && echo 'AI attribution: a "generated by/with" AI line'
  grep -q -i 'co-authored-by' "$f" && echo 'AI attribution: a Co-authored-by line'
  grep -q -i -E '^#+ *(attribution|ai assistance)\b' "$f" && echo 'AI attribution: an Attribution heading'
  grep -q -i 'agent-assisted' "$f" && echo 'the retired marker "agent-assisted"'
  printf '%s\n' "$prose" | grep -q -E '\bvX\.Y\.Z\b' && echo 'a "vX.Y.Z" placeholder'
  grep -q -F '[RECOUNT]' "$f" && echo 'a "[RECOUNT]" placeholder'
  printf '%s\n' "$prose" | grep -q -E '<…>|<[^<>!]*([[:space:]]|…|\.\.\.)[^<>]*>' && echo 'a "<…>" placeholder'
  grep -q -F '<!--' "$f" && echo 'an HTML comment'
  grep -q -F '{{' "$f" && echo 'an unfilled {{…}} placeholder'
  printf '%s\n' "$prose" | grep -q -E '^#{1,2} ' && echo 'a "#" or "##" heading'
  chars="$(tr -d '\r' < "$f" | wc -m | tr -d ' ')"
  (( chars <= 120000 )) || echo "$chars characters, more than 120000"
  return 0
}

# days_between YYYY-MM-DD YYYY-MM-DD → whole UTC days from the first to the second (GNU date, as in Git Bash).
days_between() { echo $(( ( $(date -u -d "$2" +%s) - $(date -u -d "$1" +%s) ) / 86400 )); }

# version_cmp A B → prints -1, 0 or 1 for X.Y.Z versions.
version_cmp() {
  local IFS=. a b i; read -r -a a <<< "$1"; read -r -a b <<< "$2"
  for i in 0 1 2; do
    (( 10#${a[i]} < 10#${b[i]} )) && { echo -1; return; }
    (( 10#${a[i]} > 10#${b[i]} )) && { echo 1; return; }
  done
  echo 0
}

# rule9 VERSION DATE REASON < "version date" lines of the previous releases → "OK …" or "STOP …" (RELEASING.md rule 9,
# the same rule as rule9() in scripts/lib/release-pr.mjs): never before the previous release, the same day only under
# (a), at most one minor (or major) release a week, (c) only 14 days after the last release.
rule9() {
  local version="$1" date="$2" reason="$3" v d last_v='' last_d='' minor_v='' minor_d='' days kind
  while read -r v d || [[ -n "${v:-}" ]]; do
    [[ -n "$v" ]] || continue
    [[ "$(version_cmp "$v" "$version")" == -1 ]] || continue
    if [[ -z "$last_v" || "$(version_cmp "$v" "$last_v")" == 1 ]]; then last_v="$v"; last_d="$d"; fi
    if [[ "${v##*.}" == 0 ]] && [[ -z "$minor_v" || "$(version_cmp "$v" "$minor_v")" == 1 ]]; then minor_v="$v"; minor_d="$d"; fi
  done
  [[ -n "$last_v" ]] || { echo "OK no previous release; $date ($reason)"; return 0; }
  days="$(days_between "$last_d" "$date")"
  (( days >= 0 )) || { echo "STOP $date is before the previous release v$last_v ($last_d)"; return 0; }
  if (( days == 0 )) && [[ "$reason" != a ]]; then echo "STOP $date is the day of v$last_v: a second release the same day needs reason (a)"; return 0; fi
  if [[ "${version%%.*}" != "${last_v%%.*}" ]]; then kind='major'; elif [[ "${version%.*}" != "${last_v%.*}" ]]; then kind='minor'; else kind='patch'; fi
  if [[ "$kind" != patch && -n "$minor_v" ]] && (( $(days_between "$minor_d" "$date") < 7 )); then
    echo "STOP a $kind release $(days_between "$minor_d" "$date") day(s) after the previous minor or major release v$minor_v ($minor_d): at most one minor release a week"; return 0
  fi
  if [[ "$reason" == c ]] && (( days < 14 )); then echo "STOP reason (c) needs 14 days since the last release; $days day(s) after v$last_v ($last_d)"; return 0; fi
  echo "OK $date: $days day(s) after v$last_v ($last_d), $kind release, reason ($reason)"
}

# top_level FILE KEY → the value of a top-level string key of the canonical data/providers.json (two-space indent).
top_level() { tr -d '\r' < "$1" | sed -n -E "s/^  \"$2\": \"([^\"]*)\",?$/\\1/p" | head -n 1; }

# --- the run -----------------------------------------------------------------------------------------------------

SNAPSHOT_FILES='SHA256SUMS providers.canonical.json providers.csv providers.json schema.json snapshot.json'
FAILED=''
say() { printf '%s\n' "$*"; }
ok() { say "OK   $*"; }
stop() { say "STOP $*"; FAILED="$*"; return 1; }

repo_slug() {
  if [[ -n "${RELEASE_REPO:-}" ]]; then printf '%s\n' "$RELEASE_REPO"; return; fi
  git remote get-url origin | tr -d '\r' | sed -n -E 's#^.*github\.com[:/]([^/]+)/([^/]+)$#\1/\2#p' | sed 's/\.git$//'
}

# All releases of the repository whose tag is $TAG, one "id<TAB>draft<TAB>prerelease<TAB>published_at" line each.
releases_for_tag() {
  local page=1 n
  while :; do
    gh api "repos/$REPO/releases?per_page=100&page=$page" --jq ".[] | select(.tag_name == \"$TAG\") | [.id, .draft, .prerelease, (.published_at // \"\")] | @tsv" | tr -d '\r'
    n="$(gh api "repos/$REPO/releases?per_page=100&page=$page" --jq length | tr -d '\r')" || return 1
    (( n < 100 )) && break
    page=$((page + 1))
  done
}

# The previous official tags as "version date" lines: fetched origin tags on main whose data has that version.
previous_releases() {
  local ref v data
  git for-each-ref --format='%(refname)' refs/remotes/origin/tags/ | tr -d '\r' | while read -r ref; do
    v="${ref#refs/remotes/origin/tags/v}"
    [[ "$v" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ && "v$v" != "$TAG" ]] || continue
    git merge-base --is-ancestor "$ref^{commit}" refs/remotes/origin/main 2> /dev/null || continue
    data="$WORK/prev-$v.json"
    git cat-file blob "$ref^{commit}:data/providers.json" > "$data" 2> /dev/null || continue
    [[ "$(top_level "$data" version)" == "$v" ]] || continue
    printf '%s %s\n' "$v" "$(top_level "$data" generated)"
  done
}

check() {
  local login push lines n id draft pre published annotated peeled C pulls PR body notes draft_notes verify
  local title reason oktext tooling node sha schema_sha line name state size digest asset_id want
  say "Check of the draft release $TAG ($REPO), working directory $WORK"

  login="$(gh api user --jq .login 2> /dev/null | tr -d '\r')" || true
  [[ -n "$login" ]] || { stop 'gh is not logged in (gh auth login)'; return 1; }
  push="$(gh api "repos/$REPO" --jq '.permissions.push' | tr -d '\r')"
  [[ "$push" == true ]] || { stop "gh is logged in as $login, who has no write access to $REPO"; return 1; }
  ok "gh logged in as $login, with write access to $REPO"

  git fetch --no-tags --prune origin '+refs/heads/main:refs/remotes/origin/main' '+refs/tags/*:refs/remotes/origin/tags/*' > /dev/null 2>&1 \
    || { stop 'git fetch of origin main and tags failed'; return 1; }

  lines="$(releases_for_tag)"
  n="$(printf '%s' "$lines" | grep -c . || true)"
  [[ "$n" == 1 ]] || { stop "expected exactly one release for $TAG, found $n"; return 1; }
  IFS=$'\t' read -r id draft pre published <<< "$lines"
  [[ "$draft" == true && "$pre" == false && -z "$published" ]] || { stop "the release for $TAG is not an unpublished draft (draft=$draft, prerelease=$pre, published_at=${published:-none})"; return 1; }
  RELEASE_ID="$id"
  ok "one release for $TAG: draft $id, not a pre-release, not published"

  annotated="$(git ls-remote origin "refs/tags/$TAG" | tr -d '\r' | cut -f1)"
  peeled="$(git ls-remote origin "refs/tags/$TAG^{}" | tr -d '\r' | cut -f1)"
  [[ "$peeled" =~ ^[0-9a-f]{40}$ && "$annotated" =~ ^[0-9a-f]{40}$ && "$annotated" != "$peeled" ]] || { stop "$TAG is not an annotated tag on origin"; return 1; }
  [[ "$(git rev-parse "refs/remotes/origin/tags/$TAG^{commit}" | tr -d '\r')" == "$peeled" ]] || { stop "the fetched tag and git ls-remote disagree on $TAG"; return 1; }
  C="$peeled"
  git merge-base --is-ancestor "$C" refs/remotes/origin/main || { stop "the commit of $TAG ($C) is not on main"; return 1; }
  pulls="$(gh api "repos/$REPO/pulls?state=closed&head=${REPO%%/*}:$BRANCH&per_page=100" --jq ".[] | select(.merged_at != null and .merge_commit_sha == \"$C\" and .head.ref == \"$BRANCH\") | .number" | tr -d '\r')"
  n="$(printf '%s' "$pulls" | grep -c . || true)"
  [[ "$n" == 1 ]] || { stop "expected one merged $BRANCH pull request with merge commit $C, found $n"; return 1; }
  PR="$pulls"
  ok "$TAG is annotated, at $C on main, the merge commit of #$PR ($BRANCH)"

  body="$WORK/pr-body.md"
  gh api "repos/$REPO/pulls/$PR" --jq '.body // ""' | tr -d '\r' > "$body"
  reason="$(release_reason "$body" 2>&1)" || { stop "#$PR: $reason"; return 1; }
  oktext="$(ok_text "$body")"
  [[ -n "${oktext//[[:space:]]/}" ]] || { stop "#$PR: the quoted OK under 'Release reason: ($reason)' is empty"; return 1; }
  ok "#$PR: Release reason ($reason), the owner's OK is quoted ($(printf '%s\n' "$oktext" | wc -l | tr -d ' ') line(s))"
  REASON="$reason"

  title="$(release_title "$body" 2>&1)" || { stop "#$PR: $title"; return 1; }
  [[ "$(gh api "repos/$REPO/releases/$id" --jq .name | tr -d '\r')" == "$title" ]] || { stop "the draft's title is not the 'Release title:' of #$PR ($title)"; return 1; }
  ok "title: $title"

  notes="$WORK/pr-notes.md"; draft_notes="$WORK/draft-notes.md"
  extract_notes "$body" "$TAG" > "$notes" 2> "$WORK/err" || { stop "#$PR: $(cat "$WORK/err")"; return 1; }
  gh api "repos/$REPO/releases/$id" --jq '.body // ""' | normalise > "$draft_notes"
  cmp -s <(before_verify "$notes") <(before_verify "$draft_notes") \
    || { stop "the draft's notes before ### Verify differ from #$PR's (diff $notes $draft_notes)"; return 1; }
  ok "the draft's notes before ### Verify equal #$PR's"

  verify="$WORK/verify.md"
  verify_part "$draft_notes" > "$verify" 2> "$WORK/err" || { stop "draft notes: $(cat "$WORK/err")"; return 1; }
  if placeholders_left "$verify" > "$WORK/err"; then stop "### Verify still has a placeholder: $(head -n 1 "$WORK/err")"; return 1; fi
  grep -q -x -F "Data commit: \`$C\`." "$verify" || { stop "### Verify does not give the data commit $C"; return 1; }
  tooling="$(sed -n -E 's/^Tooling commit: `([0-9a-f]{40})`; Node: `[0-9]+\.[0-9]+\.[0-9]+`\.$/\1/p' "$verify")"
  node="$(sed -n -E 's/^Tooling commit: `[0-9a-f]{40}`; Node: `([0-9]+\.[0-9]+\.[0-9]+)`\.$/\1/p' "$verify")"
  [[ -n "$tooling" && -n "$node" ]] || { stop '### Verify has no "Tooling commit: `…`; Node: `…`." line'; return 1; }
  git merge-base --is-ancestor "$tooling" refs/remotes/origin/main 2> /dev/null || { stop "the tooling commit $tooling is not on main"; return 1; }
  sha="$(git cat-file blob "$C:data/providers.json" | sha256sum | cut -d' ' -f1)"
  grep -q -x -F "Canonical JSON SHA-256: \`$sha\`." "$verify" || { stop "### Verify does not give the sha256 of data/providers.json at the tag ($sha)"; return 1; }
  ok "### Verify: data commit $C, tooling commit $tooling (on main), Node $node, providers.json sha256 $sha"

  # Assets: the six names, uploaded, sizes, digests against SHA256SUMS and the two byte-exact blobs at the tag.
  gh api "repos/$REPO/releases/$id/assets?per_page=100" --jq '.[] | [.name, .state, .size, (.digest // ""), .id] | @tsv' | tr -d '\r' | sort > "$WORK/assets.tsv"
  [[ "$(cut -f1 "$WORK/assets.tsv" | tr '\n' ' ' | sed 's/ $//')" == "$SNAPSHOT_FILES" ]] \
    || { stop "the draft's assets are not exactly: $SNAPSHOT_FILES ($(cut -f1 "$WORK/assets.tsv" | tr '\n' ' '))"; return 1; }
  while IFS=$'\t' read -r name state size digest asset_id; do
    [[ "$state" == uploaded && "$size" -gt 0 && "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { stop "asset $name: state $state, size $size, digest ${digest:-none}"; return 1; }
    if [[ "$name" == SHA256SUMS ]]; then
      gh api -H 'Accept: application/octet-stream' "repos/$REPO/releases/assets/$asset_id" > "$WORK/SHA256SUMS"
      [[ "$(wc -c < "$WORK/SHA256SUMS" | tr -d ' ')" == "$size" && "sha256:$(sha256sum < "$WORK/SHA256SUMS" | cut -d' ' -f1)" == "$digest" ]] \
        || { stop 'the SHA256SUMS asset does not match its own size and digest'; return 1; }
    fi
  done < "$WORK/assets.tsv"
  while IFS=$'\t' read -r name state size digest asset_id; do
    [[ "$name" == SHA256SUMS ]] && continue
    want="$(awk -v n="$name" '$2 == n { print $1 }' "$WORK/SHA256SUMS")"
    [[ "sha256:$want" == "$digest" ]] || { stop "asset $name: digest $digest, SHA256SUMS says ${want:-nothing}"; return 1; }
  done < "$WORK/assets.tsv"
  [[ "$(grep -c . "$WORK/SHA256SUMS")" == 5 ]] || { stop 'SHA256SUMS must list exactly the five other assets'; return 1; }
  [[ "sha256:$sha" == "$(awk -F'\t' '$1 == "providers.canonical.json" { print $4 }' "$WORK/assets.tsv")" ]] \
    || { stop 'providers.canonical.json is not byte-for-byte data/providers.json at the tag'; return 1; }
  [[ "$(git cat-file -s "$C:data/providers.json")" == "$(awk -F'\t' '$1 == "providers.canonical.json" { print $3 }' "$WORK/assets.tsv")" ]] \
    || { stop 'providers.canonical.json has another size than data/providers.json at the tag'; return 1; }
  schema_sha="$(git cat-file blob "$C:data/schema.json" | sha256sum | cut -d' ' -f1)"
  [[ "sha256:$schema_sha" == "$(awk -F'\t' '$1 == "schema.json" { print $4 }' "$WORK/assets.tsv")" ]] \
    || { stop 'schema.json is not byte-for-byte data/schema.json at the tag'; return 1; }
  ok "six assets uploaded; digests equal SHA256SUMS; providers.canonical.json and schema.json equal the blobs at the tag"

  notes_problems "$draft_notes" > "$WORK/problems"
  [[ ! -s "$WORK/problems" ]] || { stop "the notes: $(tr '\n' ';' < "$WORK/problems")"; return 1; }
  ok "the notes: no AI attribution, agent-assisted, placeholder, HTML comment or #/## heading; $(wc -m < "$draft_notes" | tr -d ' ') characters"

  line="$(previous_releases | rule9 "$VERSION" "$(date -u +%F)" "$REASON")"
  [[ "$line" == OK* ]] || { stop "rule 9: ${line#STOP }"; return 1; }
  ok "rule 9: ${line#OK }"
  return 0
}

summary() {
  if [[ -z "$FAILED" ]]; then say "GO: the draft release $TAG can be published (scripts/release-publish.sh $TAG publish)."
  else say "NO-GO: $FAILED"; fi
}

publish() {
  local out
  if ! check; then summary; return 1; fi
  summary
  say "Publishing $TAG: one PATCH of release $RELEASE_ID (draft=false, prerelease=false, make_latest=true)."
  if out="$(gh api -X PATCH "repos/$REPO/releases/$RELEASE_ID" -F draft=false -F prerelease=false -f make_latest=true \
      --jq '[.draft, .prerelease, (.published_at // ""), .html_url] | @tsv' 2>&1)"; then
    out="$(printf '%s' "$out" | tr -d '\r')"
    if [[ "$out" == false$'\t'false$'\t'?* ]]; then
      say "Published: ${out##*$'\t'}"
      say "Next: scripts/release-publish.sh $TAG reread"
      return 0
    fi
  fi
  say "UNCLEAR: GitHub's answer does not confirm the publication: $out"
  say "Do NOT run publish again. Run: scripts/release-publish.sh $TAG reread"
  return 2
}

reread() {
  local state latest notes pub url name n
  say "Re-read of the release $TAG ($REPO), working directory $WORK"
  git fetch --no-tags --prune origin '+refs/heads/main:refs/remotes/origin/main' '+refs/tags/*:refs/remotes/origin/tags/*' > /dev/null 2>&1 || true
  state="$(gh api "repos/$REPO/releases/tags/$TAG" --jq '[.draft, .prerelease, (.published_at // "")] | @tsv' 2>/dev/null | tr -d '\r')" \
    || { stop "no published release for $TAG (a draft is not served by releases/tags)"; summary; return 1; }
  [[ "$state" == false$'\t'false$'\t'?* ]] || { stop "the release $TAG is not published: $state"; summary; return 1; }
  ok "published at ${state##*$'\t'}, not a pre-release"
  latest="$(gh api "repos/$REPO/releases/latest" --jq .tag_name | tr -d '\r')"
  [[ "$latest" == "$TAG" ]] && ok "latest is $TAG" || stop "latest is $latest, not $TAG" || true

  local pulls
  pulls="$(gh api "repos/$REPO/pulls?state=closed&head=${REPO%%/*}:$BRANCH&per_page=100" --jq '.[] | select(.merged_at != null) | .number' | tr -d '\r')"
  if [[ "$(printf '%s' "$pulls" | grep -c . || true)" == 1 ]]; then
    gh api "repos/$REPO/pulls/$pulls" --jq '.body // ""' | tr -d '\r' > "$WORK/pr-body.md"
    notes="$WORK/pr-notes.md"; pub="$WORK/published-notes.md"
    extract_notes "$WORK/pr-body.md" "$TAG" > "$notes" 2> /dev/null || : > "$notes"
    gh api "repos/$REPO/releases/tags/$TAG" --jq '.body // ""' | normalise > "$pub"
    if cmp -s <(before_verify "$notes" 2> /dev/null) <(before_verify "$pub" 2> /dev/null) && ! placeholders_left "$pub" > /dev/null; then
      ok "published notes equal #$pulls's before ### Verify; no placeholder left"
    else stop "the published notes differ from #$pulls's (diff $notes $pub)" || true; fi
  else stop "expected one merged $BRANCH pull request" || true; fi

  mkdir "$WORK/assets"
  n=0
  while IFS=$'\t' read -r name url; do
    download "$WORK/assets" "$name" "$url" || { stop "could not download $name" || true; continue; }
    n=$((n + 1))
  done < <(gh api "repos/$REPO/releases/tags/$TAG" --jq '.assets[] | [.name, .browser_download_url] | @tsv' | tr -d '\r')
  if [[ "$n" == 6 ]] && (cd "$WORK/assets" && sha256sum -c --quiet SHA256SUMS); then ok "six assets downloaded with curl; sha256sum -c SHA256SUMS passes"
  else stop "the downloaded assets ($n) do not pass sha256sum -c SHA256SUMS" || true; fi

  say 'Last runs of Mirror dataset (event, status, conclusion, created, url):'
  gh api "repos/$REPO/actions/workflows/mirror-dataset.yml/runs?per_page=3" \
    --jq '.workflow_runs[] | "  \(.event) \(.status) \(.conclusion // "-") \(.created_at) \(.html_url)"' | tr -d '\r' \
    || say '  (could not read the runs of Mirror dataset)'
  if [[ -z "$FAILED" ]]; then say "OK: $TAG is published, latest, and its assets match SHA256SUMS."; return 0; fi
  say "NOT OK: $FAILED (see the Rollback table of RELEASING.md)"; return 1
}

main() {
  [[ $# == 2 ]] || { echo 'Usage: scripts/release-publish.sh vX.Y.Z <check|publish|reread>' >&2; exit 2; }
  TAG="$1"; MODE="$2"
  [[ "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || { echo "not a dataset tag: $TAG" >&2; exit 2; }
  [[ "$MODE" =~ ^(check|publish|reread)$ ]] || { echo "unknown mode: $MODE" >&2; exit 2; }
  VERSION="${TAG#v}"; BRANCH="chore/release-${VERSION//./-}"
  for tool in gh git sha256sum curl; do command -v "$tool" > /dev/null || { echo "$tool is not on PATH" >&2; exit 2; }; done
  REPO="$(repo_slug)"
  [[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "cannot tell the repository from origin; set RELEASE_REPO=owner/name" >&2; exit 2; }
  WORK="${TMPDIR:-/tmp}/flah-release-$TAG-$MODE-$(date -u +%Y%m%dT%H%M%SZ)-$$"
  mkdir "$WORK" 2> /dev/null || { echo "$WORK already exists or cannot be created; refusing to reuse it" >&2; exit 2; }
  RELEASE_ID=''; REASON=''
  case "$MODE" in
    check) if check; then summary; exit 0; else summary; exit 1; fi ;;
    publish) publish; exit $? ;;
    reread) reread; exit $? ;;
  esac
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
