### Changed and fixed

- Google Gemini: `model_tier` is matched again from the same LMArena snapshot (2026-10-02, `text_style_control`, overall) now that Gemini 2.5 Pro is no longer a free model. The best exact row among the current free models is `gemini-3.5-flash-lite` (rating 1455.0, 95% interval 1450.5–1459.5, 35,763 votes), so the tier goes from 3 to 4, marked as near a boundary. Rows with a reasoning-level suffix such as `-high` are not counted as the same model (#1307).
