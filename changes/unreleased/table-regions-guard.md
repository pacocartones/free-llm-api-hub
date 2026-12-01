### Changed and fixed

- The agreements table on `/agreements/` now scrolls from the keyboard and is
  announced by name ("Agreements in force"), like every other wide table. A new
  test (`scripts/table-regions.test.mjs`) checks every built page so that no
  scrollable table wrapper ships without `role="region"`, a name and
  `tabindex="0"` (#1151).
