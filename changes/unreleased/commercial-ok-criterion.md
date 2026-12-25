### Changed

- `commercial_ok` now follows one written criterion, and eight entries change. AssemblyAI, Mixedbread, Moondream, Nanonets, Retell AI and SiliconFlow are `"conditional"`: their terms license internal business use (#1630).
- Runware: `commercial_ok` is now `"conditional"`, because each model's licence applies (#1630).
- Unstructured: `commercial_ok` is now `true`. Its terms allow business use and use inside your own applications (#1630).

### Fixed

- BytePlus ModelArk: the notes no longer say that commercial use was not read. Its Trial Terms say that trial services are not intended for production environments; `commercial_ok` stays `null` (#1630).
