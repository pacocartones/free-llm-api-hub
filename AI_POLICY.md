# AI policy

**Contributions made with the help of AI are welcome here — warmly.** Use whatever tools help you: coding assistants, chat models, agents, translation. Many good first contributions start that way, and we'd rather you send a useful change with help than not send it at all.

What we ask for is the same thing we ask of every contribution: **good human judgement.**

## What we ask

- **Understand what you send.** Read the change before you open the pull request, and be ready to explain it and answer review questions in your own words.
- **Test it.** Run the project's checks locally (see CONTRIBUTING) and say what you ran.
- **Check facts at the source.** AI tools can invent numbers, links and quotes. Every claim must come from a source you opened yourself. In this repository, every data change needs a link to the provider's own page and the date you checked it.
- **Own the change.** You are responsible for what you submit, whoever or whatever helped write it. Keep pull requests focused: one change, one reason.
- **Leave `good first issue` to people.** Using an AI tool to help you is fine; please don't have an agent solve one for you.
- **Keep secrets out.** Don't paste API keys, private data or anything confidential into AI tools.

## Say when you used AI

If an AI tool helped with your change, add one line to the pull request description (or as a trailer in your commit message):

```
Assisted-by: <tool>/<model>
```

for example `Assisted-by: GitHub Copilot/gpt-4.1`. It never counts against you: it tells reviewers where to look more carefully, and we review every pull request on its merits, by the same standard.

Don't list a tool as a co-author (`Co-authored-by:`). Authorship stays with the people who made and checked the change. Pull requests are merged with their commits as they are, so remove such a line before you push.

## How we work

Quality comes first, however a change is drafted. Changes go through pull requests and are checked against written standards: automated checks, tests and a review that follows the project's protocols. We use AI agents across this work, under the direction of the maintainers ([MAINTAINERS.md](MAINTAINERS.md)), who set the rules and the quality bar, decide scope, policy and releases, and answer for everything that is merged. We do not mark individual pull requests as AI-assisted, and our own commits carry no AI trailer or footer.

The re-verification fetch produces human-only dossiers; never pass those pages or dossiers into a tool-capable agent. When the owner asks for it, re-verification can instead be agent-assisted: isolated read-only fetchers quote the provider's own pages, and the pull request has to say so (see the update playbook). Follow the clean-worktree handoff in [the update playbook](docs/update-playbook.md). Automated review comments are advisory.

## What we will close

The same things we would close from anyone: changes nobody seems to have read or run, invented sources or data, or pull requests that ignore the issue they claim to fix. If that happens, we'll say why, and you're welcome to try again.

Questions? Open an issue or a discussion. We're happy to help.
