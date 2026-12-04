import { operationNames, type Job, type Receipt } from "@/lib/dashboard/model";
import { Badge, dateTime, short } from "./ui";
import styles from "./execution-records.module.css";

type ExecutionRecordsProps = (
  | { kind: "jobs"; records: Job[] }
  | { kind: "receipts"; records: Receipt[] }
) & {
  inspectorId: string;
  selectedId?: string;
  onInspect: (id: string) => void;
};

export function ExecutionRecords({ kind, records, selectedId, inspectorId, onInspect }: ExecutionRecordsProps) {
  const isReceipt = kind === "receipts";
  const typeLabel = isReceipt ? "Receipt" : "Job";
  const timeLabel = isReceipt ? "Executed · UTC+08:00" : "Created · UTC+08:00";
  const action = isReceipt ? "View details" : "Inspect job";

  return (
    <div className={styles.container}>
      <table className={styles.table} role="table" aria-label={isReceipt ? "Execution receipts" : "Computation history"}>
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">Operation / {typeLabel.toLowerCase()}</th>
            <th scope="col" role="columnheader">Status</th>
            {isReceipt && <th scope="col" role="columnheader">Backend</th>}
            <th scope="col" role="columnheader">{timeLabel}</th>
            {isReceipt && <th scope="col" role="columnheader">Assurance</th>}
            <th scope="col" role="columnheader"><span className="d-sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {records.map(record => {
            const timestamp = "executedAt" in record ? record.executedAt : record.createdAt;
            return (
              <tr key={record.id} role="row" data-selected={record.id === selectedId}>
                <th scope="row" role="rowheader" className={styles.identity}>
                  <strong>{operationNames[record.operation]}</strong>
                  <span className={styles.id} title={record.id}>{short(record.id)}</span>
                </th>
                <td role="cell" className={styles.status}>
                  <Badge tone={record.status === "Completed" ? "green" : record.status === "Failed" ? "red" : "neutral"}>{record.status}</Badge>
                </td>
                {isReceipt && <td role="cell"><span className={styles.mobileLabel} aria-hidden="true">Backend</span>{record.backend}</td>}
                <td role="cell">
                  <span className={styles.mobileLabel} aria-hidden="true">{timeLabel}</span>
                  <time dateTime={timestamp}>{dateTime(timestamp)}</time>
                </td>
                {isReceipt && <td role="cell"><span className={styles.mobileLabel} aria-hidden="true">Assurance</span>Simulation record</td>}
                <td role="cell" className={styles.action}>
                  <button type="button" aria-label={`${action} · ${short(record.id)}`} aria-controls={inspectorId} aria-haspopup={isReceipt ? "dialog" : undefined} onClick={() => onInspect(record.id)}>
                    {action}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
