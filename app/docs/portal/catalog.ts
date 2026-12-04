import { repositoryUrl } from "@/lib/github-repository";
import { cryptoArticles } from "./crypto-articles";
import { developerArticles } from "./developer-articles";
import { protocolArticles } from "./protocol-articles";
import { introduction, statusArticle, deploymentArticle, researchArticle } from "./overview-articles";
import { featureGuide } from "./feature-article";
import { docPath, type Article, type DocLink, type NavGroup } from "./types";

export const articles = [introduction, statusArticle, deploymentArticle, researchArticle, featureGuide,
  ...protocolArticles, ...developerArticles, ...cryptoArticles];
export const bySlug = new Map(articles.map(article => [article.slug, article]));

function page(slug: string, label?: string): DocLink {
  const [path, fragment] = slug.split("#");
  const article = bySlug.get(path);
  if (!article) throw new Error(`Unknown documentation page: ${path}`);
  const section = fragment && article.sections.find(item => item.id === fragment);
  if (fragment && !section) throw new Error(`Unknown documentation heading: ${slug}`);
  return { title: label || (section ? section.title : article.title), href: docPath(slug) };
}

export const navigation: NavGroup[] = [
  { title: "Getting started", links: [page(""), page("developers/quickstart", "Quickstart"), page("status")] },
  { title: "Protocol", links: [page("protocol/architecture", "Architecture"), page("protocol/gateway", "Gateway"), page("protocol/engine", "Engine"), page("developers/contracts", "Contracts"), page("developers/sdk", "SDK")] },
  { title: "Confidential assets", links: [page("assets", "Overview"), page("assets#shield-unshield", "Shield & Unshield"), page("assets#transfers", "Confidential transfers"), page("assets#bridge", "Cross-chain bridge"), page("assets#disclosure", "Programmable disclosure")] },
  { title: "Cryptography", links: [page("cryptography", "Cryptographic foundations"), page("cryptography#fully-homomorphic-encryption", "Fully homomorphic encryption"), page("cryptography/key-management", "Encryption contexts & keys"), page("cryptography/post-quantum", "Post-quantum cryptography")] },
  { title: "Security", links: [page("security", "Security model"), page("security#threat-model"), page("security#privacy-boundaries"), page("security#execution-verification"), page("security#asset-accounting"), page("security#known-limitations")] },
  { title: "Developers", links: [page("developers/quickstart", "SDK quickstart"), page("developers/sdk"), page("developers/api-reference"), page("developers/contracts", "Smart contracts"), page("deployments"), page("developers/local-development")] },
  { title: "Research", links: [page("research"), page("cryptography/post-quantum#quantum-resilience", "Quantum resilience"), page("research#distributed-keys", "Distributed key management"), page("research#educational-workspaces")] },
  { title: "Resources", links: [page("features"), { title: "Changelog", href: "/changelog" }, { title: "GitHub", href: repositoryUrl }] },
];

export const readingOrder = Array.from(new Set(navigation.flatMap(group => group.links.map(link => link.href))))
  .map(href => articles.find(article => docPath(article.slug) === href)).filter((a): a is Article => !!a);

export const searchIndex = articles.flatMap(article => [
  { title: article.title, href: docPath(article.slug), detail: article.summary },
  ...article.sections.map(section => ({
    title: section.title, href: docPath(article.slug) + "#" + section.id, detail: article.title,
  })),
]);
