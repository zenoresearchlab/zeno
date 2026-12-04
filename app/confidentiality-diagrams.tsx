import styles from "./confidentiality-diagrams.module.css";

export function ComputationComparison() {
  return (
    <figure className={styles.figure}>
      <figcaption id="message-comparison-caption" className={styles.caption}>What an observer sees in an example bid</figcaption>
      <table className={styles.comparison} aria-labelledby="message-comparison-caption">
        <colgroup><col className={styles.fieldColumn} /><col /><col /></colgroup>
        <thead>
          <tr><td /><th scope="col">Public message</th><th scope="col">Encrypted message</th></tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Route</th>
            <td>Chain A → Chain B</td><td>Chain A → Chain B</td>
          </tr>
          <tr>
            <th scope="row">Payload</th>
            <td><code>bid = 40</code></td><td><code className={styles.ciphertext}>Payload commitment</code></td>
          </tr>
          <tr className={styles.visibility}>
            <th scope="row">Exposure</th>
            <td>Observers can read the bid amount wherever the message is published.</td>
            <td>The route and wallet addresses are public. The contract records a commitment to the encrypted bid.</td>
          </tr>
        </tbody>
      </table>
    </figure>
  );
}

const stations = [
  { label: "Encrypt inputs", icon: "encrypt" },
  { label: "Record source request", icon: "chain" },
  { label: "Relay to receiver", icon: "gateway" },
  { label: "Compute off-chain", icon: "execute" },
  { label: "Register result digest", icon: "chain" },
  { label: "Decrypt in original tab", icon: "decrypt" },
] as const;

function StationMark({ icon }: { icon: typeof stations[number]["icon"] }) {
  return (
    <svg className={styles.stationMark} aria-hidden="true" viewBox="0 0 80 70" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
      {icon === "chain" && <>
        <path fill="white" d="m11 39 27-13 31 13v6L42 58 11 45zm0 0 31 13 27-13m-27 13v6" />
        <path fill="white" d="m11 29 27-13 31 13v6L42 48 11 35zm0 0 31 13 27-13m-27 13v6" />
        <path fill="white" d="m11 19 27-13 31 13v6L42 38 11 25zm0 0 31 13 27-13m-27 13v6" />
        <path d="m25 19 13-6m-7 9 13-6m-7 9 13-6" />
      </>}
      {icon === "encrypt" && <>
        <path d="M26 34v-9a14 14 0 0 1 28 0v9m-23 0v-9a9 9 0 0 1 18 0v9" />
        <path fill="white" d="m19 35 5-4h36v25l-5 4H19zm0 0h36l5-4m-5 4v25" />
        <path d="M34 45h7m-11 5h15" />
      </>}
      {icon === "gateway" && <>
        <path fill="white" d="m12 49 12-9 45 5-12 10zm0 0v4l45 6 12-10v-4M57 55v4" />
        <path fill="white" d="M23 47V22l10-6 23 3v28l-7 5V26l-16-2v20l-6 4z" />
        <path d="m23 22 26 4 7-7M27 48V27m6-3 16 2" />
        <path d="m8 37 12 2m38-2 13 2m-4-4 4 4-5 2" />
      </>}
      {icon === "execute" && <>
        <path fill="white" d="m10 39 27-14 32 15-26 15z" />
        <path fill="white" d="m10 34 27-14 32 15v5L43 55 10 39zm0 0 33 15 26-14m-26 14v6" />
        <path fill="white" d="m10 24 27-14 32 15v5L43 45 10 29zm0 0 33 15 26-14m-26 14v6" />
        <path fill="#ffdf39" d="m23 24 15-8 18 8-14 8z" />
        <path d="m21 46-4 2m10 1-4 2m10 1-4 2m20-2 5 3m1-6 5 3m1-6 5 3" />
      </>}
      {icon === "decrypt" && <>
        <path fill="white" d="M47 37a13 13 0 1 0-6-7L17 54v6h8v-6h7v-7h6z" />
        <circle cx="53" cy="23" r="3.5" />
        <path d="m22 54 16-16m22 10 4 4 8-9" />
      </>}
    </svg>
  );
}

export function ProtocolFlow() {
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>An encrypted calculation across two local chains</figcaption>
      <ol className={styles.flow} role="list">
        {stations.map(station => (
          <li className={styles.station} key={station.label}>
            <StationMark icon={station.icon} />
            <span>{station.label}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const environments = [
  { name: "Robinhood Testnet", status: "Single-chain mock USDC" },
  { name: "Robinhood Mainnet", status: "Restricted mock USDC" },
  { name: "Local EVM pair", status: "Two-way mock asset bridge" },
];

export function NetworkTopology() {
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>Asset operations by environment</figcaption>
      <div className={styles.topology}>
        <div className={styles.hub}>
          <svg className={styles.junction} aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.4">
            <path d="M16 3v7m0 12v7M3 16h7m12 0h7" />
            <path d="m16 7 9 9-9 9-9-9z" fill="#ffdf39" />
            <circle cx="16" cy="16" r="2" fill="currentColor" />
          </svg>
          <div><strong>ZENO Assets</strong><small>Deployment profiles</small></div>
        </div>
        <ul className={styles.networks} role="list">
          {environments.map(({ name, status }) => (
            <li key={name}>
              <span className={styles.terminal} aria-hidden="true" />
              <strong>{name}</strong>
              <small>{status}</small>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
