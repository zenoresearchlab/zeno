import { repositoryUrl, type ChangeEntry } from "./github-repository";
import history from "./changelog-history.json";

export const changelogSnapshot: ChangeEntry[] = history.commits.map(commit => ({
  id: `commit:${commit.sha}`,
  kind: "commit",
  title: commit.title || `Commit ${commit.sha.slice(0, 7)}`,
  ref: history.branch,
  occurredAt: commit.occurredAt,
  sha: commit.sha,
  url: `${repositoryUrl}/commit/${commit.sha}`,
}));
