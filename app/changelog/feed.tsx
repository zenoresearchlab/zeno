"use client";

import { useEffect, useState } from "react";
import type { ChangeEntry, ChangelogResponse } from "@/lib/github-repository";
import styles from "./changelog.module.css";

const activityNames: Record<ChangeEntry["kind"], string> = {
  push: "Push",
  force_push: "Force push",
  branch_creation: "Branch created",
  branch_deletion: "Branch deleted",
  pr_merge: "Pull request merged",
  merge_queue_merge: "Merge queue",
  commit: "Commit",
};

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", year: "numeric", month: "short", day: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", hour: "2-digit", minute: "2-digit",
});

type FeedState = {
  source: ChangelogResponse["source"];
  entries: readonly ChangeEntry[];
  delayed: boolean;
};

export function ChangelogFeed({ initialEntries }: { initialEntries: readonly ChangeEntry[] }) {
  const [feed, setFeed] = useState<FeedState>({
    source: "snapshot", entries: initialEntries, delayed: false,
  });

  useEffect(() => {
    let request: AbortController | undefined;
    let timer: number | undefined;

    function stop() {
      window.clearTimeout(timer);
      request?.abort();
      request = undefined;
    }

    async function refresh() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch("/api/changelog", { cache: "no-store", signal: controller.signal });
        if ([401, 403, 404].includes(response.status)) {
          const snapshot: ChangelogResponse | null = await response.json().catch(() => null);
          const entries = snapshot?.source === "snapshot" ? snapshot.entries : initialEntries;
          if (!controller.signal.aborted) setFeed({ source: "snapshot", entries, delayed: false });
          return;
        }
        if (!response.ok) throw new Error("Activity request failed");
        const next: ChangelogResponse = await response.json();
        if (controller.signal.aborted) return;
        setFeed(current => {
          if (next.source === "snapshot" && current.source === "github") return { ...current, delayed: true };
          return { ...next, delayed: false };
        });
      } catch {
        if (!controller.signal.aborted) setFeed(current => ({ ...current, delayed: true }));
      } finally {
        if (request === controller) {
          request = undefined;
          timer = window.setTimeout(refresh, 60_000);
        }
      }
    }

    function onVisibility() {
      stop();
      if (!document.hidden) void refresh();
    }

    void refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [initialEntries]);

  return (
    <section aria-labelledby="feed-title" className={styles.feed}>
      <div className={styles.feedHeader}>
        <h2 id="feed-title">{feed.source === "github" ? "GitHub activity" : "Last published history"}</h2>
        {feed.delayed && <p role="status">Updates delayed. Showing the last available history.</p>}
      </div>
      {feed.entries.length === 0 ? <p className={styles.empty}>No repository changes to show yet.</p> : (
        <ol className={styles.timeline}>
          {feed.entries.map(entry => {
            const date = new Date(entry.occurredAt);
            return (
              <li className={styles.entry} key={entry.id}>
                <time dateTime={entry.occurredAt} className={styles.date}>
                  <span>{dateFormat.format(date)}</span>
                  <small>{timeFormat.format(date)} UTC</small>
                </time>
                <div className={styles.detail}>
                  <span className={styles.kind}>{activityNames[entry.kind]}</span>
                  <h3>{entry.title}</h3>
                  {entry.description && <p className={styles.description}>{entry.description}</p>}
                  <div className={styles.references}>
                    {entry.ref && <span className={styles.branch}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-label="Branch" role="img">
                        <circle cx="7" cy="5" r="2.5" /><circle cx="7" cy="19" r="2.5" />
                        <circle cx="17" cy="6" r="2.5" /><path d="M7 7.5v9m0-2c0-4 10-.5 10-6" />
                      </svg>
                      {entry.ref.replace(/^refs\/heads\//, "")}
                    </span>}
                    <a className={styles.entryLink} href={entry.url} aria-label={`View ${entry.title} on GitHub`}>
                      {entry.url.includes("/compare/") ? "View changes" : entry.url.includes("/commit/") ? "View commit" : "View on GitHub"}
                      {entry.sha && <code title={entry.sha}>{entry.sha.slice(0, 7)}</code>}
                    </a>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
