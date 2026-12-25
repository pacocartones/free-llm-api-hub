### Changed

- `commercial_ok` now follows one written criterion, and five entries change. AssemblyAI, Mixedbread and Moondream are `"conditional"`: their terms license internal business use only. Runware is `"conditional"`: each model's licence applies. Unstructured is `true`: its terms allow business use and use inside your own applications (#1630).

### Fixed

- BytePlus ModelArk: the notes no longer say that commercial use was not read. Its Trial Terms say that trial services are not intended for production environments; `commercial_ok` stays `null` (#1630).
