const baseUrl = process.argv[2] || "http://localhost:3000";
const total = Number(process.argv[3] || 100);
const concurrency = Number(process.argv[4] || 10);

if (!Number.isInteger(total) || total < 1 || !Number.isInteger(concurrency) || concurrency < 1) {
  throw new Error("Usage: node scripts/load-test.js [baseUrl] [requests] [concurrency]");
}

const durations = [];
let completed = 0;
let failures = 0;

async function runRequest() {
  const started = performance.now();
  try {
    const response = await fetch(`${baseUrl}/health`);
    if (!response.ok) failures += 1;
  } catch {
    failures += 1;
  } finally {
    durations.push(performance.now() - started);
    completed += 1;
  }
}

async function main() {
  while (completed < total) {
    await Promise.all(Array.from({ length: Math.min(concurrency, total - completed) }, runRequest));
  }

  durations.sort((a, b) => a - b);
  const average = durations.reduce((sum, value) => sum + value, 0) / durations.length;
  const percentile = (ratio) => durations[Math.min(durations.length - 1, Math.ceil(durations.length * ratio) - 1)];

  console.log(JSON.stringify({
    endpoint: `${baseUrl}/health`, requests: total, concurrency, failures,
    averageMs: Number(average.toFixed(2)), p95Ms: Number(percentile(0.95).toFixed(2)),
    maxMs: Number(durations.at(-1).toFixed(2)),
  }, null, 2));

  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
