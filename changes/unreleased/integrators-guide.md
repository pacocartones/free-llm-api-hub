### Added

- A guide for people who build routers, gateways or tools on API v1
  (`docs/integrators.md`): which files to read and how to poll them, what
  `null` ("not stated"), the four yes/no flags, `commercial_ok: "conditional"`,
  `freshness` and `free_now` mean, how to treat provider terms, use and
  attribution, and what stays stable in v1. Two small examples, in Python and
  TypeScript, make conditional requests; the test suite runs them (#1140).
