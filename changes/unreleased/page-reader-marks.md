### Fixed

- The weekly source watch and `npm run verify-quotes` find a quote on a page read as Markdown when it holds a link with a title or parentheses, or comes after a `<`, and stop a gzip answer that keeps sending bytes without any text (#1542).
