import { cache, Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { getWalletSession } from "@/lib/auth/server";
import { getProtocolNetworks } from "@/lib/protocol/networks";
import PrivyWorkspace from "@/components/wallet/privy-workspace";
import { ProtocolShell } from "./shell";

// The layout and page share one current-session check per server render.
const readSession = cache(async () => {
  await connection();
  return getWalletSession();
});

async function PageContent({ children }: { children: ReactNode }) {
  const session = await readSession();
  return session ? children : null;
}

export function ProtectedPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}><PageContent>{children}</PageContent></Suspense>;
}

type AccessProps = { children: ReactNode; signedInContent?: ReactNode };

async function SessionBoundary({ children, signedInContent }: AccessProps) {
  const session = await readSession();
  const networks = getProtocolNetworks();
  return <>
    <PrivyWorkspace session={session} networks={networks}>
      {session && <ProtocolShell networks={networks}>{signedInContent ?? children}</ProtocolShell>}
    </PrivyWorkspace>
    {/* Keep the router's page slot mounted for guests. ProtectedPage withholds its contents. */}
    {!session && children}
  </>;
}

export function ProtocolAccess(props: AccessProps) {
  return <div className="pc-root">
    <Suspense fallback={<main className="pc-loading" role="status">Opening your workspace…</main>}>
      <SessionBoundary {...props} />
    </Suspense>
  </div>;
}
