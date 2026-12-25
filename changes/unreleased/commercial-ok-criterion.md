### Changed

- Eight `commercial_ok` values change to follow one written criterion. AssemblyAI, Mixedbread, Moondream, Nanonets, Retell AI and SiliconFlow are `"conditional"`: their terms license internal business use (#1630).
- Runware: `commercial_ok` is now `"conditional"`, because commercial use of its open-source and community models depends on each model's licence (#1630).
- Unstructured: `commercial_ok` is now `true`. Its terms allow business use and use inside your own applications (#1630).

### Fixed

- BytePlus ModelArk: the notes no longer say that commercial use was not read. Its Trial Terms say that trial services are not intended for production environments; `commercial_ok` stays `null` (#1630).
