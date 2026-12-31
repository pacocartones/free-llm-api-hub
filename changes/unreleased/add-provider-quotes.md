### Changed

- `npm run add-provider` accepts a draft with quotes: it reads their pages and registers them in `data/quotes.json` in the same step, or changes nothing in `data/` if one is not on its page. The next steps it prints now name the terms flags and `quotes:add --field` (#1553).
