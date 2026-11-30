"use client";

import type { ReactNode } from "react";
import { Icon } from "./ui";

export { PageHeading } from "./ui";

export function SimulationNotice({ children }: { children?: ReactNode }) {
  return (
    <div className="d-notice">
      <Icon name="playground" />
      <div>
        <strong>Local simulation · no cryptographic execution</strong>
        <p>{children ?? "Use example data only. Inputs are processed in plaintext in this browser. No encryption, proofs, secret sharing, or on-chain transactions occur."}</p>
      </div>
    </div>
  );
}
