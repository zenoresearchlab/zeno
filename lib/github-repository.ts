import project from "../package.json";

export const repositoryName = project.repository.slice("github:".length);
export const repositoryUrl = `https://github.com/${repositoryName}`;

export type ActivityKind = "push" | "force_push" | "branch_creation" | "branch_deletion" | "pr_merge" | "merge_queue_merge";

export type ChangeEntry = {
  id: string;
  title: string;
  description?: string;
  ref: string | null;
  occurredAt: string;
  sha: string | null;
  url: string;
  kind: ActivityKind | "commit";
};

export type ChangelogResponse = {
  source: "github" | "snapshot";
  entries: ChangeEntry[];
};
