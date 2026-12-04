/** @param {string} message */
export function splitCommitMessage(message) {
  const [subject, ...lines] = message.replace(/\r\n?/g, "\n").split("\n");
  const title = subject.trim();
  const start = lines.findIndex(line => line.trim() !== "");
  if (start === -1) return { title };
  return { title, description: lines.slice(start).join("\n").trimEnd() };
}
