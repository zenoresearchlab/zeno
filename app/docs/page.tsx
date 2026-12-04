import type { Metadata } from "next";
import { introduction } from "./portal/overview-articles";
import { ArticlePage } from "./portal/article-page";

export const metadata: Metadata = { title: "Protocol Documentation — ZENO", description: introduction.summary };

export default function Documentation() {
  return <ArticlePage article={introduction}/>;
}
