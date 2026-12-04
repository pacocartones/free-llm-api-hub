### Changed and fixed

- Changelog fragments are checked more closely: text under a heading that is neither an entry nor an indented
  continuation of one is an error, `npm run validate` warns about unreleased entries with no `#NNN`, and
  `npm run release:prepare` warns about entries that cite only numbers that are not merged pull requests (#1192).
