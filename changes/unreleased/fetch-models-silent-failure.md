### Fixed

- `npm run models` exits 1 when it could not read any catalogue, instead of printing "No changes." and exiting 0. When only some fail, it still writes the rest and now names the ones it could not read (#1581).
- `docs/api.md` said the MCP server is not published on npm; it is, as `free-llm-api-hub-mcp` (#1581).
