import type { Metadata } from "next";
import { featureGuide } from "../portal/feature-article";
import { ArticlePage } from "../portal/article-page";

export const metadata: Metadata = { title: "Dashboard feature guide — ZENO Docs", description: featureGuide.summary };

export default function FeatureGuidePage() {
  return <ArticlePage article={featureGuide}/>;
}
