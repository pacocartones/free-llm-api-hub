### Changed and fixed

- Berget AI: `rate_limits` now gives the Trial plan's published limit, 75
  requests per minute shared per account, from the plan comparison on its
  pricing page (#1258).
- Source addresses that moved now cite the page they redirect to:
  AssemblyAI's billing docs, Cartesia's pricing and terms, Pinecone
  Inference's FAQ, API reference and billing docs, and Speechify's
  quickstart and docs home. Values and dates are unchanged, except Cartesia's
  data-policy date, whose two quotes were re-read on the new terms address
  (#1258).
- Twelve null flags of Berget AI, Cloudflare Workers AI, Groq, Jina AI,
  Mixedbread, OpenRouter, Pinecone Inference, Speechify and Speechmatics stay
  `source_silent`; their notes now quote the sentence that bears on them and
  say why it does not settle the flag (#1258).
