### Changed

- Vaaya: `commercial_ok` is now `"conditional"`. Its FAQ accepts the free models in production for prototypes, internal tools and small apps, and its terms bar reselling or sharing the free allowance (#1621).
- Bytez: the notes now say that the model sample comes from the code examples in its docs, not from a model list (#1621).

### Fixed

- Lemonfox.ai: `whisper-large-v3` is no longer in `models_free`. It is the name of the model behind the speech-to-text API, whose docs list no model parameter, not an ID you can send. The free first month and the speech-to-text API have not changed (#1621).
