import Link from "next/link";
import Image from "next/image";
import engineIllustration from "@/public/images/zeno-engine.webp";
import { bySlug, navigation, readingOrder, searchIndex } from "./catalog";
import { BookmarkResolver, DocumentationFrame } from "./navigation";
import { docPath, type Article } from "./types";
import styles from "../documentation.module.css";

export function ArticlePage({ article }: { article: Article }) {
  const path = docPath(article.slug);
  const category = navigation.find(group => group.links.some(link => link.href === path))!.title;
  const position = readingOrder.indexOf(article);
  const previous = readingOrder[position - 1];
  const next = readingOrder[position + 1];
  const sections = article.sections.map(({ id, title }) => ({ id, title }));
  return <DocumentationFrame key={path} groups={navigation} path={path} category={category} index={searchIndex} sections={sections}>
    <main className={styles.main} id="main" tabIndex={-1}>
      {!article.slug && <BookmarkResolver/>}
      <nav className={styles.breadcrumb} aria-label="Breadcrumb">
        <Link href="/docs">Docs</Link><span aria-hidden="true">/</span>
        <span>{category}</span><span aria-hidden="true">/</span><span aria-current="page">{article.title}</span>
      </nav>
      <article>
        <header className={article.slug ? styles.heading : styles.introHeading}>
          <div>
            {!article.slug && <p className={styles.kicker}>ZENO PROTOCOL DOCUMENTATION</p>}
            <h1>{article.headline}</h1>
            <p className={styles.lead}>{article.summary}</p>
            {!article.slug && <div className={styles.actions}>
              <Link href="/docs/developers/quickstart">Developer quickstart <span aria-hidden="true">→</span></Link>
              <Link href="/docs/status">Implementation status</Link>
            </div>}
          </div>
          {!article.slug && <div className={styles.introArt} aria-hidden="true">
            <Image src={engineIllustration} alt="" sizes="(max-width: 600px) 0px, (max-width: 900px) 170px, 230px"/>
          </div>}
        </header>
        <div className={styles.articleBody}>
          {article.sections.map(section => <section key={section.id} aria-labelledby={section.id}>
            <h2 id={section.id}><a href={"#" + section.id}>{section.title}<span className={styles.hash} aria-hidden="true"> #</span></a></h2>
            {section.body}
          </section>)}
        </div>
      </article>
      <nav className={styles.pagination} aria-label="Article navigation">
        {previous && <Link href={docPath(previous.slug)} rel="prev"><span>← Previous</span>{previous.title}</Link>}
        {next && <Link href={docPath(next.slug)} rel="next"><span>Next →</span>{next.title}</Link>}
      </nav>
    </main>
  </DocumentationFrame>;
}

export function articleRoute(slug: string) {
  const entry = bySlug.get(slug);
  if (!entry) throw new Error(`Missing documentation article: ${slug}`);
  const article = entry;
  return {
    metadata: { title: article.title + " — ZENO Docs", description: article.summary },
    Page: function DocumentationArticle() { return <ArticlePage article={article}/>; },
  };
}
