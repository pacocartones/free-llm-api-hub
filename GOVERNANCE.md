# Project Governance

*Adapted from the CNCF project-template, Apache-2.0. Modified.* Source: [`GOVERNANCE-maintainer.md`](https://github.com/cncf/project-template/blob/main/GOVERNANCE-maintainer.md) at commit `e66ba44`, [licence](https://www.apache.org/licenses/LICENSE-2.0). Trimmed and partly rewritten for a project with two maintainers: the Maintainer Council, voting, meetings and CNCF resources are removed; the decision, joining, conduct, security, evolution and amendment sections are reworded; and the two maintainers decide together, with a rule for disagreements, instead of by vote.

This governance explains how the project is run.

## Values

* Openness: Communication and decision-making happens in the open and is discoverable for future
  reference. As much as possible, all discussions and work take place in public
  forums and open repositories.

* Fairness: All stakeholders have the opportunity to provide feedback and submit
  contributions, which will be considered on their merits.

* Inclusivity: We innovate through different perspectives and skill sets, which
  can only be accomplished in a welcoming and respectful environment.

## Maintainers

Maintainers have write access to the project repository. The current maintainers
can be found in [MAINTAINERS.md](./MAINTAINERS.md).

The project has two maintainers. Together they set the rules and the quality bar, decide on
scope, policy and releases, and answer for everything that is merged. When they disagree, what
is in place stays until they agree. [AI_POLICY.md](AI_POLICY.md) says how we work, AI agents
included.

### Becoming a Maintainer

A new maintainer is invited by the current maintainers, together, after a record of reviewed
contributions to the project. The new maintainer is added to MAINTAINERS.md in a pull request.

### Removing a Maintainer

Maintainers may resign at any time if they feel that they will not be able to
continue fulfilling their project duties.

### Emeritus Maintainers

Depending on the reason for removal or resignation, a Maintainer may be converted
to Emeritus status. Emeritus Maintainers are recognized for their past contributions
and may still be consulted on project matters, but do not have merge access.
Emeritus Maintainers are listed in [MAINTAINERS.md](./MAINTAINERS.md)
under a separate Emeritus section.

## Code of Conduct

[Code of Conduct](https://github.com/pacocartones/.github/blob/main/CODE_OF_CONDUCT.md) violations are handled by the maintainers, through
the contact the Code of Conduct gives.

## Security Response Team

The maintainers handle all reports of security holes and breaches according to the
[security policy](SECURITY.md).

## When to Evolve This Governance

When a third maintainer joins, this file is replaced by the CNCF maintainer-council
template, trimmed, with its voting rules.

## Modifying this Charter

Changes to this Governance are made by the maintainers, together, in a pull request.

## Project-specific rules

Lightweight on purpose. This project is small; the rules exist to keep it **trustworthy and neutral**, not to add ceremony.

- **Contributors** — anyone opening an issue or PR. Every entry in the dataset exists because someone checked it.

### How decisions get made

- **Data changes** (add/update/remove a provider) are accepted when they meet the [inclusion criteria](docs/inclusion-criteria.md) and are backed by the provider's **own documentation**, per the [methodology](docs/methodology.md). This is a factual bar, not a matter of opinion — if the source supports it, it goes in; if it can't be confirmed, it ships flagged ⚠️ or not at all.
- **Every pull request** is checked against the provider's own sources and the written rules before it is merged.
- **Scope and structural changes** (new fields, new sections, tooling) are proposed via issue or [discussion](https://github.com/pacocartones/free-llm-api-hub/discussions) and decided by the maintainers, guided by the [roadmap](docs/roadmap.md) principles: builder-first, trust over coverage, narrow scope.
- **Disagreements** are resolved by pointing at primary sources. When sources conflict or are silent, the entry is marked uncertain rather than forced to a confident value.
- **Between the maintainers**, decisions are made by consensus and no maintainer has the final word. When one of them objects, in the issue or pull request, to a change, a policy or a release, it isn't merged or published until they agree; until then, what is already in place stays. For a data value, the primary sources decide, as above: if they don't settle it, the value is marked uncertain. The objection and the agreement stay on record in that issue or pull request. A security fix may ship first; the discussion follows.

### Neutrality

- **No pay-for-placement.** Ordering and inclusion are never influenced by money or relationships. Providers cannot buy a spot, a ranking, or a "verified" mark.
- **No undisclosed affiliation.** The project is independent of every provider listed. Any future sponsorship or affiliate arrangement would be disclosed prominently and must not affect what's listed or how it's ranked.
- **Corrections are public.** Notable changes and removals are recorded in [CHANGELOG.md](CHANGELOG.md); nothing is quietly rewritten.

### Continuity

The dataset is MIT-licensed and fully self-contained in this repository — data, schema, and the scripts that build everything from it. Anyone can fork and continue it without special access or hidden infrastructure. That's intentional: the project's trustworthiness shouldn't depend on any single person staying around.

### Maintainer scope

Only the maintainers listed in [MAINTAINERS.md](MAINTAINERS.md) hold maintainer roles and permissions in this repository. Each maintainer's scope is in MAINTAINERS.md; they all have the same authority. External contributions are welcome; they do not grant or offer maintenance roles, repository permissions or maintainer authority. Appearing in contributor credits does not change that boundary. Contributors are welcome to submit sourced corrections, code and documentation through pull requests.
