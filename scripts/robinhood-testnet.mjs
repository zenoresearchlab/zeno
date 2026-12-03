// The dashboard and relay share one wallet-operated testnet installation.
const env = process.env;
if (env.ZENO_ASSET_NETWORK && env.ZENO_ASSET_NETWORK !== "robinhood-testnet")
  throw new Error("Unset the other asset profile before starting the Robinhood Testnet trial.");

env.ZENO_ASSET_NETWORK = "robinhood-testnet";
env.ZENO_LOCAL_CHAINS = "0";
env.ZENO_ASSET_OPERATOR_MODE = "wallet";
env.ZENO_ASSET_ALLOWED_WALLETS ??= "*";
env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI ??= "100000000000000"; // 0.0001 test ETH per settlement.
