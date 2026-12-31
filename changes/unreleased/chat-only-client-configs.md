### Removed

- `litellm.yaml` and `opencode.json` (with `opencode.meta.json`) lose two providers, Jina AI and Moondream Cloud: these files now list only providers with `is_text_llm: true`. If you use either entry from there, keep your copy or take its base URL and key variable from `openai-clients.json`, which still lists both (#1620).
