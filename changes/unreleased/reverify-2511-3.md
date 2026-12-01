### Changed and fixed

- Re-verified five of the entries last verified on 2026-11-25 (official pages
  only, read 2026-12-01): Infomaniak AI Services, Lemonfox.ai, Liquid AI,
  MegaNova AI and PLaMo API move `last_verified` to 2026-12-01. Their data
  policies, flag quotes and terms flags were re-read where the pages could be
  read (#1201).
- PLaMo API: the limits page now gives plamo-3.0-prime and plamo-3.1-prime 20
  requests per minute on the Free plan (was recorded as 100, which is the
  Standard plan), counted per tenant, with TPM, RPD and TPD limits added from
  2027-02-01. The plamo-3.0-fin-beta daily limit is removed because the page no
  longer states it (#1201).
- Liquid AI: `models_free` lists d1.2 instead of d1.1, which the models page now
  marks deprecated (#1201).
- OVHcloud AI Endpoints keeps its 2026-11-25 verification: the robots.txt of
  its site and docs hosts redirects in a loop, so its pages are left for a
  person to read in a browser (#1201).
