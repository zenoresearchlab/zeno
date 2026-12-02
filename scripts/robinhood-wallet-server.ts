import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { isHash, type Hex } from "viem";
import { robinhoodGenesis, robinhoodNetwork, type RobinhoodChain } from "../lib/assets/robinhood";
import type { deploymentPlan } from "./robinhood-assets";

type Plan = Awaited<ReturnType<typeof deploymentPlan>>;

export async function startDeploymentWallet(plan: Plan, onSubmitted: (hash: Hex) => void) {
  const token = randomBytes(32).toString("hex"),
    prefix = "/" + token + "/";
  const chain = robinhoodNetwork(plan.chainId as RobinhoodChain);
  const config = {
    plan,
    network: {
      genesisHash: robinhoodGenesis[chain.id],
      addChain: {
        chainId: plan.transaction.chainId,
        chainName: chain.name,
        nativeCurrency: chain.nativeCurrency,
        rpcUrls: chain.rpcUrls.default.http,
        blockExplorerUrls: [chain.blockExplorers.default.url],
      },
    },
    recordCommand: `npm run assets:robinhood -- record --chain ${plan.chainId} --sender ${plan.sender} --operator ${plan.operator} --tx`,
  };
  const files = new Map<string, { type: string; body: Buffer | string }>();
  for (const [route, name, type] of [
    ["", "robinhood-wallet.html", "text/html"],
    ["wallet.css", "robinhood-wallet.css", "text/css"],
    ["wallet.mjs", "robinhood-wallet.mjs", "text/javascript"],
  ])
    files.set(prefix + route, { type, body: await readFile(new URL(name, import.meta.url)) });
  files.set(prefix + "plan.json", { type: "application/json", body: JSON.stringify(config) });
  let origin = "",
    submitted: Hex | undefined;
  const server = createServer(async (req, res) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    try {
      const host = "http://" + req.headers.host;
      if (host !== origin || !req.url?.startsWith(prefix)) {
        res.writeHead(404).end();
        return;
      }
      if (req.method === "POST" && req.url === prefix + "submitted") {
        if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") {
          res.writeHead(403).end();
          return;
        }
        let size = 0,
          text = "";
        for await (const data of req) {
          size += data.length;
          if (size > 256) {
            res.writeHead(413).end();
            return;
          }
          text += data.toString();
        }
        const hash = JSON.parse(text)?.hash;
        if (typeof hash !== "string" || !isHash(hash) || (submitted && submitted !== hash)) {
          res.writeHead(400).end();
          return;
        }
        if (!submitted) {
          submitted = hash;
          onSubmitted(hash);
        }
        res.writeHead(204).end();
        return;
      }
      const file = files.get(req.url);
      if (req.method !== "GET" || !file) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": file.type + "; charset=utf-8" }).end(file.body);
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  server.requestTimeout = 10000;
  await new Promise<void>((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  const listen = server.address();
  if (!listen || typeof listen === "string") throw new Error("Loopback listener unavailable.");
  origin = "http://127.0.0.1:" + listen.port;
  const close = () => {
    clearTimeout(expiry);
    server.close();
    server.closeAllConnections();
  };
  const expiry = setTimeout(close, 15 * 60 * 1000);
  expiry.unref();
  return { url: origin + prefix, config, close };
}
