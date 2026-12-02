import { connection } from "next/server";
import { changelogSnapshot } from "@/lib/changelog-snapshot";
import { repositoryName, repositoryUrl, type ActivityKind, type ChangeEntry, type ChangelogResponse } from "@/lib/github-repository";

const api = `https://api.github.com/repos/${repositoryName}`;
const activityTitles: Record<ActivityKind, string> = {
  push: "Pushed commits",
  force_push: "Rewrote branch history",
  branch_creation: "Created branch",
  branch_deletion: "Deleted branch",
  pr_merge: "Merged a pull request",
  merge_queue_merge: "Merged via the merge queue",
};

type Activity = {
  id: number;
  activity_type: ActivityKind;
  ref: string;
  timestamp: string;
  before: string | null;
  after: string | null;
};

function commitSha(value: string | null) {
  return value && /^[0-9a-f]{40}$/i.test(value) && !/^0+$/.test(value) ? value : null;
}

function activityEntry(activity: Activity, titles: Map<string, string>): ChangeEntry {
  const kind = activity.activity_type;
  if (!Object.hasOwn(activityTitles, kind) || !Number.isFinite(Date.parse(activity.timestamp))) {
    throw new Error("Unrecognized GitHub activity");
  }
  const before = commitSha(activity.before);
  const after = commitSha(activity.after);
  const sha = after ?? before;
  const branch = activity.ref.replace(/^refs\/heads\//, "");
  const tipTitle = after ? titles.get(after) : undefined;
  let url = sha ? `${repositoryUrl}/commit/${sha}` : `${repositoryUrl}/activity`;
  if (before && after && before !== after) url = `${repositoryUrl}/compare/${before}..${after}`;
  return {
    id: String(activity.id), kind, ref: branch, occurredAt: activity.timestamp, sha, url,
    title: tipTitle || `${activityTitles[kind]} · ${branch}`,
  };
}

type Result = { status: number; data: ChangelogResponse };
let previous: { etag: string | null; result: Result } | undefined;
let cached: { until: number; result: Result } | undefined;
let pending: Promise<Result> | undefined;

function snapshot(status: number): Result {
  return { status, data: { source: "snapshot", entries: changelogSnapshot } };
}

async function load(): Promise<Result> {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2026-03-10",
    "User-Agent": "Zeno-Changelog",
  });
  const token = process.env.ZENO_CHANGELOG_GITHUB_TOKEN;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (previous?.etag) headers.set("If-None-Match", previous.etag);
  const options = { headers, cache: "no-store" as const, signal: AbortSignal.timeout(8000) };
  const response = await fetch(`${api}/activity?per_page=30&direction=desc`, options);
  if (response.status === 304 && previous) return previous.result;
  if (!response.ok) {
    if (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after"))) {
      return snapshot(503);
    }
    if ([401, 403, 404].includes(response.status)) {
      previous = undefined;
      return snapshot(response.status);
    }
    return snapshot(503);
  }

  const activities: Activity[] = await response.json();
  // One batch supplies commit subjects for the default branch. Other branches
  // still have their full push ranges, including multi-commit and force pushes.
  const titles = new Map<string, string>();
  for (const entry of changelogSnapshot) {
    if (entry.sha) titles.set(entry.sha, entry.title);
  }
  if (activities.length && response.headers.get("x-ratelimit-remaining") !== "0") {
    headers.delete("If-None-Match");
    try {
      const commits = await fetch(`${api}/commits?per_page=60`, options);
      if (commits.ok) {
        const rows: { sha: string; commit: { message: string } }[] = await commits.json();
        for (const row of rows) titles.set(row.sha, row.commit.message.split(/\r?\n/, 1)[0]);
      }
    } catch {
      // The activity history and diff links are usable when titles are unavailable.
    }
  }
  const result: Result = {
    status: 200,
    data: { source: "github", entries: activities.map(activity => activityEntry(activity, titles)) },
  };
  previous = { etag: response.headers.get("etag"), result };
  return result;
}

export async function GET() {
  await connection();
  // Share requests across tabs and visitors on each server instance.
  let result = cached && cached.until > Date.now() ? cached.result : undefined;
  if (!result) {
    pending ??= load().catch(() => snapshot(503)).then(fresh => {
      cached = { result: fresh, until: Date.now() + 60_000 };
      return fresh;
    }).finally(() => { pending = undefined; });
    result = await pending;
  }
  return Response.json(result.data, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
