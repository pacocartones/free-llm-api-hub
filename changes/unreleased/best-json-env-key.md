### Fixed

- `/api/v1/best.json`: a pick no longer carries `env_key`, the name of the provider's API-key variable. It was never part of the file's documented fields or its schema: a pick carries the provider as `providers.json` serves it, and `env_key` is kept out of every public file except the client configurations (#1403).
