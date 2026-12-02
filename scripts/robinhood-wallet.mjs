// Served unchanged by the loopback-only deployment helper, also used in the EVM integration test.
export async function sendReviewedDeployment(provider, config, onWalletPrompt) {
  if (!provider?.request) throw new Error("Open this URL in a browser with an Ethereum wallet.");
  const { network, plan } = config;
  const { transaction } = plan;
  const rpc = (method, params = []) => provider.request({ method, params });
  const accounts = await rpc("eth_requestAccounts");
  if (accounts?.[0]?.toLowerCase() !== plan.sender.toLowerCase())
    throw new Error("Select the reviewed deployment account in your wallet.");
  if (BigInt(await rpc("eth_chainId")) !== BigInt(plan.chainId)) {
    try {
      await rpc("wallet_switchEthereumChain", [{ chainId: transaction.chainId }]);
    } catch (e) {
      if (Number(e?.code) !== 4902) throw e;
      await rpc("wallet_addEthereumChain", [network.addChain]);
      await rpc("wallet_switchEthereumChain", [{ chainId: transaction.chainId }]);
    }
  }
  const [active, chain, genesis, balance, nonce, estimate] = await Promise.all([
    rpc("eth_accounts"),
    rpc("eth_chainId"),
    rpc("eth_getBlockByNumber", ["0x0", false]),
    rpc("eth_getBalance", [plan.sender, "latest"]),
    rpc("eth_getTransactionCount", [plan.sender, "pending"]),
    rpc("eth_estimateGas", [{ from: plan.sender, value: "0x0", data: transaction.data }]),
  ]);
  if (
    active?.[0]?.toLowerCase() !== plan.sender.toLowerCase() ||
    BigInt(chain) !== BigInt(plan.chainId) ||
    genesis?.hash?.toLowerCase() !== network.genesisHash
  )
    throw new Error("Wallet account or network identity changed.");
  if (BigInt(balance) < BigInt(plan.maximumFeeWei))
    throw new Error(
      "The deployment wallet needs enough ETH on this network to cover the displayed fee ceiling.",
    );
  if (BigInt(nonce) !== BigInt(transaction.nonce) || BigInt(estimate) > BigInt(transaction.gas))
    throw new Error(
      "The deployment nonce or required gas changed. Run the wallet command again to review a fresh estimate.",
    );
  onWalletPrompt?.();
  const hash = await rpc("eth_sendTransaction", [transaction]);
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash))
    throw new Error("No transaction hash returned. Check your wallet activity.");
  return hash;
}

async function startPage() {
  const status = document.querySelector("#status");
  const config = await (await fetch("./plan.json", { cache: "no-store" })).json();
  const { plan, network } = config;
  for (const [field, value] of Object.entries({
    network: network.addChain.chainName + " · " + plan.chainId,
    sender: plan.sender,
    operator: plan.operator,
    gas: plan.estimatedGas + " gas",
    fee: plan.maximumFeeETH + " ETH",
    funding: plan.funded ? "Covers the quoted fee" : "Insufficient ETH on this network",
    digest: plan.dataHash,
  })) {
    document.getElementById(field).textContent = value;
  }
  const wallets = new Map();
  const choice = document.getElementById("wallet");
  const button = document.getElementById("confirm");
  let inProgress = false;
  function add(id, label, provider) {
    if (!provider?.request || wallets.has(id) || Array.from(wallets.values()).includes(provider)) return;
    wallets.set(id, provider);
    choice.add(new Option(label, id));
    if (!inProgress) button.disabled = false;
    document.getElementById("choose").hidden = wallets.size < 2;
    if (!inProgress) status.textContent = "";
  }
  window.addEventListener("eip6963:announceProvider", (event) => {
    const detail = event.detail;
    if (detail?.info?.uuid && detail?.info?.name) add(detail.info.uuid, detail.info.name, detail.provider);
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  if (window.ethereum) add("injected", "Browser wallet", window.ethereum);
  if (!wallets.size) status.textContent = "Open this address in a browser with an Ethereum wallet extension.";
  button.addEventListener("click", async () => {
    if (inProgress) return;
    inProgress = true;
    button.disabled = true;
    choice.disabled = true;
    let requested = false;
    try {
      status.textContent = "Checking wallet and network.";
      const hash = await sendReviewedDeployment(wallets.get(choice.value), config, () => {
        requested = true;
        status.textContent = "Review the contract deployment and gas fee in your wallet.";
      });
      const command = config.recordCommand + " " + hash;
      document.getElementById("hash").textContent = hash;
      document.getElementById("record").textContent = command;
      document.getElementById("result").hidden = false;
      status.textContent = "Transaction submitted. Keep the deployment CLI running while it verifies and records the finalized contracts.";
      // Wallet broadcast is already complete. The CLI prints the same recovery command.
      await fetch("./submitted", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash }),
      }).catch(() => undefined);
    } catch (e) {
      if (!requested || Number(e?.code) === 4001) {
        inProgress = false;
        button.disabled = false;
        choice.disabled = false;
        status.textContent =
          Number(e?.code) === 4001
            ? "Wallet approval declined."
            : String(e?.shortMessage || e?.message || "The wallet did not connect.").slice(0, 220);
      } else
        status.textContent =
          "Wallet submission status is unknown. Check your wallet history before submitting again.";
    }
  });
}

if (typeof document !== "undefined")
  startPage().catch(() => {
    document.getElementById("status").textContent =
      "This deployment session is unavailable. Restart the wallet command.";
  });
