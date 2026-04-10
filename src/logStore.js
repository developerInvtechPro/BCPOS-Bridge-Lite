const MAX_LOGS = 200;
const logs = [];

export function addLog(entry) {
  logs.unshift({
    ...entry,
    at: new Date().toISOString(),
  });
  if (logs.length > MAX_LOGS) logs.length = MAX_LOGS;
}

export function getLogs() {
  return logs;
}

export function clearLogs() {
  logs.length = 0;
}
