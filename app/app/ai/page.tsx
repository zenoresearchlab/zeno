import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { PrivateAiWorkspace } from "@/components/dashboard/private-ai";
import { Badge, Icon, PageHeading } from "@/components/dashboard/ui";
import styles from "@/components/dashboard/private-ai.module.css";

export const metadata: Metadata = { title: "Text classifier" };

export default function Page() {
  return (
    <ProtectedPage>
      <PageHeading
        title="Text classifier"
        description="Sort a message into one of two categories. Try the support inbox example or teach the classifier your own categories."
      />
      <PrivateAiWorkspace />
      <details className="d-panel d-section-gap">
        <summary className={`d-panel-heading ${styles.workflowSummary}`}>
          <span><Icon name="chevron" />Research examples</span>
          <Badge>Conceptual</Badge>
        </summary>
        <div className="d-doc-list">
          <article><h3>Encrypted inference</h3><p>Running a model on encrypted inputs requires a compatible model, an encrypted input format, and a validated FHE or MPC runtime.</p></article>
          <article><h3>Private analytics</h3><p>Analyzing a protected dataset requires a way to authenticate the data and control which results can be disclosed.</p></article>
          <article><h3>Confidential agent workflow</h3><p>Running an agent on protected inputs requires defined permissions and controls over its actions and disclosures.</p></article>
        </div>
      </details>
    </ProtectedPage>
  );
}
