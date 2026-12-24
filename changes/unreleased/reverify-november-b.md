### Changed

- Re-verified on 24 December 2026 against the providers' own pages: Twelve Labs, Moondream, Speechmatics, Speechify, Unreal Speech, Fish Audio, Unstructured, Regolo.ai, Google Gemini Enterprise Agent Platform (express mode) and Reducto (#1557).
- Fish Audio: the free API model is now `s3-pro-free`, which replaces `s2.1-pro-free` (#1557).
- Reducto: `data_policy` now says that the Standard plan, the one with the $150 of free usage, trains its models on what you submit (#1557).
- Twelve Labs: its current terms let you opt out of training in the account settings (#1557).
- Unreal Speech: the 250,000 free characters reset on the 1st of every month (#1557).
- Unstructured: `multi_account_forbidden` is now `"conditional"` (one free credit per customer), and uploads through MCP are limited to 5 MiB (#1557).
- Speechmatics: `data_policy` now says pre-recorded data is deleted after 7 days, unless you opt in to the model training discount (#1557).
- Voicegain: the `data_policy` note now says that its terms let Free Tier data be used to tune its software (#1557).
- Regolo.ai: `glm5.3` replaces `glm5.2` in the free trial models (#1557).
- Pollinations: added the limits of the free models (20 requests per minute and 2,000 per day) and the expiry of balances after 12 months of inactivity (#1557).
- Google Gemini Enterprise Agent Platform (express mode): updated the link to get an API key (#1557).
- Azure Document Intelligence: added the 4 MB document limit of the free tier (#1557).
