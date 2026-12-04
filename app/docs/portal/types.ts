import type { ReactNode } from "react";

export type Article = {
  slug: string;
  title: string;
  headline: string;
  summary: string;
  sections: { id: string; title: string; body: ReactNode }[];
};

export type DocLink = { title: string; href: string };
export type NavGroup = { title: string; links: DocLink[] };

export function docPath(slug: string) {
  return slug ? `/docs/${slug}` : "/docs";
}
