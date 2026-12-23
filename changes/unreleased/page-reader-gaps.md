### Fixed

- The weekly source watch and `npm run verify-quotes` read pages they could not read before: a server that answers in gzip although no compression was asked for (Tencent Cloud) is decoded, within the same size limit, and a page with almost no text is asked for once more as Markdown (Google Gemini) (#1536).
