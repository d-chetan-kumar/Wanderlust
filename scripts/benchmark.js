/**
 * Wanderlust HTTP Benchmark Script
 * Usage:
 *   npm run bench
 *   node scripts/benchmark.js --url=http://127.0.0.1:8080 --requests=150 --concurrency=15
 *   node scripts/benchmark.js --json
 */
const http = require("http");
const https = require("https");
const { performance } = require("perf_hooks");

function parseArgs(argv) {
  const opts = {
    url: process.env.BASE_URL || "http://127.0.0.1:8080",
    requests: 100,
    concurrency: 10,
    json: false,
    standalone: false,
  };

  for (const arg of argv) {
    if (arg === "--json") opts.json = true;
    else if (arg === "--standalone") opts.standalone = true;
    else if (arg.startsWith("--url=")) opts.url = arg.slice(6);
    else if (arg.startsWith("--requests=")) opts.requests = Math.max(1, Number(arg.slice(11)) || 100);
    else if (arg.startsWith("-n=")) opts.requests = Math.max(1, Number(arg.slice(3)) || 100);
    else if (arg.startsWith("--concurrency=")) opts.concurrency = Math.max(1, Number(arg.slice(14)) || 10);
    else if (arg.startsWith("-c=")) opts.concurrency = Math.max(1, Number(arg.slice(3)) || 10);
  }
  return opts;
}

function requestOnce(fullUrl, agent) {
  return new Promise((resolve) => {
    const parsed = new URL(fullUrl);
    const client = parsed.protocol === "https:" ? https : http;
    const t0 = performance.now();

    const req = client.get(
      parsed,
      { agent, timeout: 10000 },
      (res) => {
        let bytes = 0;
        res.on("data", (chunk) => {
          bytes += chunk.length;
        });
        res.on("end", () => {
          const ms = performance.now() - t0;
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 400,
            status: res.statusCode,
            ms,
            bytes,
          });
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Request timeout"));
    });

    req.on("error", (err) => {
      resolve({
        ok: false,
        status: 0,
        ms: performance.now() - t0,
        bytes: 0,
        error: err.message,
      });
    });
  });
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function discoverListingPath(baseUrl, agent) {
  const parsed = new URL("/listings", baseUrl);
  const client = parsed.protocol === "https:" ? https : http;
  return new Promise((resolve) => {
    client
      .get(parsed, { agent, timeout: 5000 }, (res) => {
        let html = "";
        res.on("data", (c) => (html += c));
        res.on("end", () => {
          const match = html.match(/\/listings\/([a-f0-9]{24})/i);
          resolve(match ? `/listings/${match[1]}` : null);
        });
      })
      .on("error", () => resolve(null));
  });
}

async function benchmarkRoute(baseUrl, route, totalRequests, concurrency, agent) {
  const target = new URL(route.path, baseUrl).toString();
  const latencies = [];
  let okCount = 0;
  let errCount = 0;
  let totalBytes = 0;
  let nextIndex = 0;

  // Warmup 3 requests
  for (let w = 0; w < 3; w++) {
    await requestOnce(target, agent);
  }

  const startAll = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= totalRequests) break;
      const result = await requestOnce(target, agent);
      latencies.push(result.ms);
      totalBytes += result.bytes;
      if (result.ok) okCount++;
      else errCount++;
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, totalRequests) }, () => worker());
  await Promise.all(workers);

  const elapsedSec = Math.max(0.001, (performance.now() - startAll) / 1000);
  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((s, v) => s + v, 0) / (latencies.length || 1);

  return {
    name: route.name,
    path: route.path,
    requests: totalRequests,
    ok: okCount,
    errors: errCount,
    rps: Number((totalRequests / elapsedSec).toFixed(1)),
    minMs: Number((latencies[0] || 0).toFixed(2)),
    avgMs: Number(avg.toFixed(2)),
    p50Ms: Number(percentile(latencies, 50).toFixed(2)),
    p95Ms: Number(percentile(latencies, 95).toFixed(2)),
    p99Ms: Number(percentile(latencies, 99).toFixed(2)),
    maxMs: Number((latencies[latencies.length - 1] || 0).toFixed(2)),
    avgKb: Number(((totalBytes / (okCount || 1)) / 1024).toFixed(1)),
  };
}

function pad(val, len, right = false) {
  const s = String(val);
  if (s.length >= len) return s.slice(0, len);
  return right ? " ".repeat(len - s.length) + s : s + " ".repeat(len - s.length);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let standaloneServer = null;

  if (opts.standalone) {
    const mongoose = require("mongoose");
    const app = require("../app.js");
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/wanderlust");
    }
    standaloneServer = await new Promise((resolve) => {
      const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
    });
    const addr = standaloneServer.address();
    opts.url = `http://127.0.0.1:${addr.port}`;
  }

  const isHttps = opts.url.startsWith("https:");
  const agent = isHttps
    ? new https.Agent({ keepAlive: true, maxSockets: opts.concurrency })
    : new http.Agent({ keepAlive: true, maxSockets: opts.concurrency });

  let health = await requestOnce(new URL("/health", opts.url).toString(), agent);
  const hasHealthRoute = health.ok;
  if (!hasHealthRoute) {
    health = await requestOnce(new URL("/listings", opts.url).toString(), agent);
  }
  if (!health.ok) {
    console.error(`Server unreachable or unhealthy at ${opts.url} (status: ${health.status}${health.error ? ", " + health.error : ""})`);
    if (standaloneServer) standaloneServer.close();
    process.exit(1);
  }

  const detailPath = await discoverListingPath(opts.url, agent);

  const routes = [
    ...(hasHealthRoute ? [{ name: "Healthcheck", path: "/health" }] : []),
    { name: "Explore Grid", path: "/listings" },
    { name: "Search Query", path: "/listings?q=Villa" },
    { name: "Filtered + Sort", path: "/listings?category=Beachfront&sort=price_asc" },
    ...(detailPath ? [{ name: "Listing Detail", path: detailPath }] : []),
    { name: "Trips Page", path: "/trips" },
    { name: "Wishlists Page", path: "/wishlists" },
    { name: "Stylesheet", path: "/css/style.css" },
    { name: "Client Router", path: "/js/script.js" },
  ];

  const results = [];
  for (const route of routes) {
    results.push(await benchmarkRoute(opts.url, route, opts.requests, opts.concurrency, agent));
  }

  agent.destroy();
  if (standaloneServer) {
    const mongoose = require("mongoose");
    await new Promise((resolve) => standaloneServer.close(resolve));
    await mongoose.connection.close().catch(() => {});
  }

  const totalReqs = results.reduce((s, r) => s + r.requests, 0);
  const totalErrors = results.reduce((s, r) => s + r.errors, 0);
  const avgRps = Number((results.reduce((s, r) => s + r.rps, 0) / results.length).toFixed(1));

  if (opts.json) {
    console.log(JSON.stringify({ url: opts.url, concurrency: opts.concurrency, totalReqs, totalErrors, avgRps, results }, null, 2));
  } else {
    console.log("");
    console.log(`Wanderlust Benchmark -> ${opts.url} (${opts.requests} reqs/route, concurrency=${opts.concurrency})`);
    console.log("-".repeat(98));
    console.log(
      `${pad("Section", 18)} ${pad("Req/s", 8, true)} ${pad("Avg", 8, true)} ${pad("P50", 8, true)} ${pad("P95", 8, true)} ${pad("P99", 8, true)} ${pad("Max", 8, true)} ${pad("Size", 8, true)} ${pad("OK/Err", 11, true)}`
    );
    console.log("-".repeat(98));
    for (const r of results) {
      console.log(
        `${pad(r.name, 18)} ${pad(r.rps, 8, true)} ${pad(r.avgMs + "ms", 8, true)} ${pad(r.p50Ms + "ms", 8, true)} ${pad(r.p95Ms + "ms", 8, true)} ${pad(r.p99Ms + "ms", 8, true)} ${pad(r.maxMs + "ms", 8, true)} ${pad(r.avgKb + "KB", 8, true)} ${pad(`${r.ok}/${r.errors}`, 11, true)}`
      );
    }
    console.log("-".repeat(98));
    console.log(`Total requests: ${totalReqs} | Errors: ${totalErrors} | Mean throughput: ${avgRps} req/s`);
    console.log("");
  }

  if (totalErrors > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
