import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { splitCommitMessage } from "../lib/commit-message.mjs";
import project from "../package.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = project.repository.slice("github:".length).toLowerCase();
const branch = "main";

function git(...args) {
  try {
    return execFileSync("git", args, {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 8 * 1024 * 1024, timeout: 10_000,
    }).trimEnd();
  } catch {
    return null;
  }
}

function isProjectOrigin(remote) {
  if (!remote) return false;
  try {
    const url = new URL(remote.replace(/^git@github\.com:/i, "ssh://git@github.com/"));
    return url.hostname.toLowerCase() === "github.com"
      && url.pathname.slice(1).replace(/\.git$/i, "").toLowerCase() === repository;
  } catch {
    return false;
  }
}

function publishedRef() {
  const env = process.env;
  const origin = git("remote", "get-url", "origin");
  if (origin && !isProjectOrigin(origin)) return null;
  if (origin && env.CHANGELOG_PUBLISHED_REF) {
    const ref = env.CHANGELOG_PUBLISHED_REF;
    return { ref, branch: ref.match(/^refs\/(?:heads|remotes\/origin)\/(.+)$/)?.[1] ?? null };
  }

  // Deployment providers often fetch a single detached commit without origin/main.
  const head = git("rev-parse", "HEAD");
  const githubBuild = env.GITHUB_ACTIONS === "true"
    && env.GITHUB_REPOSITORY?.toLowerCase() === repository
    && env.GITHUB_REF === `refs/heads/${branch}` && env.GITHUB_SHA === head;
  const vercelBuild = env.VERCEL === "1"
    && `${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}`.toLowerCase() === repository
    && env.VERCEL_GIT_COMMIT_REF === branch && env.VERCEL_GIT_COMMIT_SHA === head;
  if (head && (githubBuild || vercelBuild)) return { ref: head, branch };
  return origin ? { ref: `refs/remotes/origin/${branch}`, branch } : null;
}

export function refreshChangelogSnapshot() {
  // Source archives and checkouts of a fork keep the bundled published snapshot.
  if (!existsSync(join(root, ".git"))) return;
  const source = publishedRef();
  if (!source) return;
  const sha = git("rev-parse", "--verify", "--end-of-options", `${source.ref}^{commit}`);
  if (!sha || !/^[0-9a-f]{40,64}$/.test(sha)) return;

  // NUL-delimited fields keep line breaks inside commit messages.
  const history = git("log", "--max-count=30", "--no-show-signature", "--no-notes",
    "--format=%H%x00%cI%x00%B%x00", sha, "--");
  if (!history) return;
  const fields = history.split("\0");
  const commits = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    commits.push({ sha: fields[i].trim(), occurredAt: fields[i + 1], ...splitCommitMessage(fields[i + 2]) });
  }
  const file = join(root, "lib", "changelog-history.json");
  const json = JSON.stringify({ branch: source.branch, commits }, null, 2) + "\n";
  if (readFileSync(file, "utf8") === json) return;
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, json);
  renameSync(temporary, file);
}
