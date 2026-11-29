### Changed and fixed

- Issue forms, workflows and scripts use GitHub issue types instead of type labels: the forms set
  their type (Bug, Data, Feature, Task) and drop the `bug`, `data` and `feature` labels; the monthly
  issues, the monthly source check and the Regeneration, Verify and Lighthouse failure issues are
  opened through the REST API with their type and only the labels that stay, and warn when GitHub
  drops the type; `/take` and the first-merge suggestions read the Data type (a merged pull request
  counts as data when it changes `data/`). `.contributors.json` moves to the shared v2 label set,
  and `.github/labels.extra.tsv` lists the repository's own labels (#1154).
