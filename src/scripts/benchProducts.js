/**
 * Measure product-list latency.
 * Usage:
 *   node src/scripts/benchProducts.js [baseUrl] [limit] [n]
 * Example:
 *   node src/scripts/benchProducts.js http://127.0.0.1:8083 50 30
 *
 * Runs a few warmup requests (not scored), then n timed samples.
 */
const baseUrl = process.argv[2] || `http://127.0.0.1:${process.env.PORT || 8083}`;
const limit = process.argv[3] || '50';
const n = Number(process.argv[4] || 40);
const warmup = Number(process.env.BENCH_WARMUP || 5);
const path = `/api/products?limit=${limit}&sort=createdAt_desc`;

async function one() {
  const start = performance.now();
  const res = await fetch(`${baseUrl}${path}`);
  const ms = performance.now() - start;
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  await res.json();
  return ms;
}

console.log(`warmup=${warmup} (not scored)`);
for (let i = 0; i < warmup; i++) {
  const ms = await one();
  console.log(`warmup#${i + 1}: ${ms.toFixed(1)} ms`);
}

const samples = [];
for (let i = 0; i < n; i++) {
  const ms = await one();
  samples.push(ms);
  console.log(`#${i + 1}: ${ms.toFixed(1)} ms`);
}

samples.sort((a, b) => a - b);
const avg = samples.reduce((s, x) => s + x, 0) / samples.length;
const p95 = samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1)];
const min = samples[0];
const max = samples[samples.length - 1];

console.log('\n--- summary ---');
console.log(`url=${baseUrl}${path}`);
console.log(`n=${samples.length} min=${min.toFixed(1)} avg=${avg.toFixed(1)} p95=${p95.toFixed(1)} max=${max.toFixed(1)}`);
console.log(p95 > 300 ? 'FAIL budget: p95 > 300ms' : 'PASS budget: p95 <= 300ms');
