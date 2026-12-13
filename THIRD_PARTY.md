# Third-party notices

This file lists the third-party material in this repository.

The images in `assets/` (`banner-light.png`, `banner-dark.png`, `demo.svg`, and the square brand icon `icon.svg` and `icon-512.png`, the same as the website's favicon) are this project's own, not third-party material: they are produced with the website, outside this repository.

| File | Source and revision | Licence | Change |
|---|---|---|---|
| `.github/ISSUE_TEMPLATE/bug_report.yml` | GitHub Docs issue-form examples, `github/docs` @ `df6faa2`; [vitejs/vite](https://github.com/vitejs/vite/tree/main/.github/ISSUE_TEMPLATE) `bug_report.yml`, `feature_request.yml`, `docs.yml` @ `e205e30` | CC BY 4.0; MIT (notice below) | `type:` set to the account type, no labels; names, descriptions and some fields reworded; Vite-specific fields, links and the reproduction fields removed; this account's own links added (security policy, code of conduct, support). Copied from pacocartones/.github @ `844953b1789a8544e30111ae9f2d32f80495091d`. |
| `GOVERNANCE.md` | [cncf/project-template](https://github.com/cncf/project-template) `GOVERNANCE-maintainer.md` @ `e66ba44` | Apache-2.0 (`LICENSES/Apache-2.0.txt`) | Trimmed and partly rewritten for two maintainers who decide together: council, voting, meetings and CNCF resources removed; the decision, joining, conduct, security, evolution and amendment sections reworded. Copied from pacocartones/.github @ `580612273d5b1e41d9c82a6d5d4062996a3d79b8`, except that the Code of Conduct link is absolute (to pacocartones/.github) instead of relative; the section *Project-specific rules* that follows it is this project's own text, not from the template. |
| `data/external-catalogs/models_dev-<date>.json` | The top-level provider ids of [models.dev](https://models.dev)'s `https://models.dev/api.json`, built from [sst/models.dev](https://github.com/sst/models.dev) (`LICENSE` @ `6bcd108`); the snapshot names the date it was read | MIT (notice below) | Only the provider ids are kept, sorted, by `scripts/external-catalogs.mjs`; no other field of the catalog is copied. |
| `data/external-catalogs/litellm-<date>.json` | The distinct `litellm_provider` values of [`model_prices_and_context_window.json`](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json) in [BerriAI/litellm](https://github.com/BerriAI/litellm) (`LICENSE` @ `db6dfb6`); the snapshot names the date it was read | MIT (notice below) | Only the provider ids are kept, sorted, distinct, without `sample_spec`, by `scripts/external-catalogs.mjs`; no other field of the catalog is copied. |

### BerriAI/litellm

The file this snapshot comes from sits at the repository root, outside `litellm/enterprise/`, so the MIT part of its licence applies. Copied from `LICENSE` @ `db6dfb6`:

```
Portions of this software are licensed as follows:

* All content that resides under the "litellm/enterprise/" directory of this repository, if that directory exists, is licensed under the license defined in "litellm/enterprise/LICENSE".
* Content outside of the above mentioned directories or restrictions above is available under the MIT license as defined below.
---
MIT License

Copyright (c) 2023 Berri AI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### vitejs/vite

```
MIT License

Copyright (c) 2019-present, VoidZero Inc. and Vite contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### sst/models.dev

```
MIT License

Copyright (c) 2025 models.dev

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
