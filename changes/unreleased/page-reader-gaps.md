### Fixed

- The weekly source watch and `npm run verify-quotes` can now check quotes on more pages: those sent compressed without being asked (Tencent Cloud), those with almost no text that also exist as Markdown (Google Gemini), and Markdown pages with a link or a `<` near the quote (#1536, #1542).
