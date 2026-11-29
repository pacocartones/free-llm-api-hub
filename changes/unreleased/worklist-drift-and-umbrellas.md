### Changed and fixed

- Maintenance: the weekly worklist (issue #4) now has a **Quote drift**
  section from the latest source watch: the providers and quotes no longer
  found, one checklist line per provider, and the fetch errors that have lasted
  two runs. It says so when the watch was clean or has not reported yet (#1135).
- Maintenance: the source watch no longer reports a quote that was recorded
  from a browser (`page_sha256: null`) as missing. A plain fetch can never find
  such a quote, so it now goes in its own "read in a browser, not checkable by
  this job" group (#1135).
- Maintenance: the same weekly run generates the status block of the trackers
  #7 (`phone_required`), #8 (`commercial_ok`) and #455 (`models_free`
  backfill) from `data/providers.json`. Only the text between the
  `AUTOGEN:status` markers is replaced, and an issue without the markers is not
  edited (#1135).
