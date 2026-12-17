# Reference shape: awesome-free-llm-apis `data.json`

[`awesome-free-llm-apis-data.json`](awesome-free-llm-apis-data.json) is a byte-for-byte copy of the `data.json` of [mnfst/awesome-free-llm-apis](https://github.com/mnfst/awesome-free-llm-apis), released under CC0-1.0.

| | |
|---|---|
| Source | `https://raw.githubusercontent.com/mnfst/awesome-free-llm-apis/744b37023e1fe10d739d74de419aba0875d27c10/data.json` |
| Commit | `744b37023e1fe10d739d74de419aba0875d27c10` |
| Fetched | 2026-12-11 (curl; `raw.githubusercontent.com/robots.txt` answered 404, so no rules) |
| License | CC0-1.0 |

It is used only by [`scripts/compat-awesome.test.mjs`](../../compat-awesome.test.mjs), with no network, to check that `/api/v1/compat/awesome-free-llm-apis.json` keeps the key names and value types of that file ([docs/api.md](../../../docs/api.md#compatibility-export-apiv1compatawesome-free-llm-apisjson)). None of its values is copied into the dataset or the API. To follow a new upstream shape, replace the file with the one at a newer commit and update this table.
