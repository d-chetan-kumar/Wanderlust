/**
 * Wanderlust Full-Section Benchmark, Image Audit & Screenshot Report Script
 *
 * Usage:
 *   npm run bench
 *   node scripts/benchmark.js --standalone --requests=60 --concurrency=10
 *   node scripts/benchmark.js --url=http://127.0.0.1:8080 --requests=100 --concurrency=10
 *   node scripts/benchmark.js --no-screenshots --json
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const { execFile, spawn } = require("child_process");
const { performance } = require("perf_hooks");

const ROOT_DIR = path.resolve(__dirname, "..");
const BENCH_DIR = path.join(ROOT_DIR, "benchmark");
const SCREENSHOTS_DIR = path.join(BENCH_DIR, "screenshots");

const SECTION_DOCS = {
  Healthcheck: {
    howItWorks:
      "Express GET /health verifies Mongoose connection readyState (200 OK when connected, 503 degraded otherwise) and returns process uptime for Docker/cloud probes.",
    screenshotFile: null,
  },
  "Explore Grid": {
    howItWorks:
      "routes/listing.js queries Listing documents with populated review ratings, computes avgRating, and renders views/listings/index.ejs with wishlist heart toggles and 18% GST price switch.",
    screenshotFile: "01-explore.png",
  },
  "Search Query": {
    howItWorks:
      "Builds case-insensitive escaped regex filters across title, location, country, description, and category via GET /listings?q=..., rendered smoothly via client-side soft navigation.",
    screenshotFile: "02-search-query.png",
  },
  "Filtered + Sort": {
    howItWorks:
      "Applies category, price range (minPrice/maxPrice), guest capacity, and sorting (price_asc, price_desc, rating_desc, newest) from the Filters modal.",
    screenshotFile: "03-filtered-stays.png",
  },
  "Listing Detail": {
    howItWorks:
      "Populates listing reviews & upcoming confirmed bookings, renders proportional photo + lightbox modal, amenities, interactive Leaflet map, live booking calculator, and 5-star review form.",
    screenshotFile: "04-listing-detail.png",
  },
  "Location Map": {
    howItWorks:
      "Renders the 'Where you'll be' section (#location-section) with lazy-loaded Leaflet map, OpenStreetMap tiles, custom coral pin, and approximate neighborhood radius circle from geometry or Nominatim.",
    screenshotFile: "11-location-map.png",
  },
  "Reviews Section": {
    howItWorks:
      "Displays average star rating, review count, 2-column guest review cards with delete controls, and an interactive CSS 5-star rating picker backed by routes/review.js.",
    screenshotFile: "12-reviews-section.png",
  },
  "Add Listing Form": {
    howItWorks:
      "Renders views/listings/new.ejs with live Cover Preview (script.js), category selector, guest/room capacity, amenities checkboxes, and Joi validation on POST /listings.",
    screenshotFile: "05-add-listing.png",
  },
  "Edit Listing Form": {
    howItWorks:
      "Loads existing stay metadata into views/listings/edit.ejs with owner guard, pre-checked amenities, image preview, and method-override PUT /listings/:id.",
    screenshotFile: "06-edit-listing.png",
  },
  "Trips Page": {
    howItWorks:
      "Protected by isLoggedIn: routes/booking.js loads the signed-in user's upcoming/previous/cancelled Booking documents and saved TravelPlans, displaying check-in/checkout cards, total paid with 18% GST, Budget link, and cancellation.",
    screenshotFile: "07-trips.jpg",
    preserveIfExists: true,
  },
  "Planner Page": {
    howItWorks:
      "utils/itinerary.js + routes/planner.js filter, rank, and route-optimize OpenStreetMap places across 6 user interests alongside date-checked stays and Groq AI (/api/chat) itinerary editing.",
    screenshotFile: "13-planner.png",
  },
  "Budget Page": {
    howItWorks:
      "routes/budget.js computes confirmed stay costs + 12% service fee + 18% GST alongside user expenses for authenticated travelers, rendering an SVG category donut chart and remaining balance.",
    screenshotFile: "14-budget.png",
  },
  "Availability API": {
    howItWorks:
      "GET /listings/:id/availability returns exclusive-checkout occupied nights from unique per-night Inventory documents, backed by SSE live updates (/availability/stream).",
    screenshotFile: null,
  },
  "Wishlists Page": {
    howItWorks:
      "routes/user.js renders saved User.wishlist stays from MongoDB when logged in, or hydrates guest localStorage IDs dynamically via GET /listings/api/batch.",
    screenshotFile: "08-wishlists.jpg",
    preserveIfExists: true,
  },
  "Log in Page": {
    howItWorks:
      "Split-card auth UI (views/users/login.ejs) verifying scrypt password hashes and issuing 3-part HS256 JWT httpOnly session cookies with explicit expiration via utils/auth.js.",
    screenshotFile: "09-login.png",
  },
  "Sign up Page": {
    howItWorks:
      "Creates new User accounts in MongoDB with salted crypto.scryptSync password hashing, sets session cookie, and redirects back to the user's flow.",
    screenshotFile: "10-signup.png",
  },
  Stylesheet: {
    howItWorks:
      "Static Express middleware serves public/css/style.css with Wanderlust theme tokens, two-row navbar, responsive card grid, and fade transitions.",
    screenshotFile: null,
  },
  "Client Router": {
    howItWorks:
      "public/js/script.js intercepts internal links/GET forms for soft navigation with top progress bar, hover prefetch cache, modal body-portaling, tax switch, and booking math.",
    screenshotFile: null,
  },
};

function parseArgs(argv) {
  const opts = {
    url: process.env.BASE_URL || "http://127.0.0.1:8080",
    requests: 60,
    concurrency: 10,
    json: false,
    standalone: false,
    screenshots: true,
    report: true,
  };

  for (const arg of argv) {
    if (arg === "--json") opts.json = true;
    else if (arg === "--standalone") opts.standalone = true;
    else if (arg === "--no-screenshots") opts.screenshots = false;
    else if (arg === "--no-report") opts.report = false;
    else if (arg.startsWith("--url=")) opts.url = arg.slice(6);
    else if (arg.startsWith("--requests=")) opts.requests = Math.max(1, Number(arg.slice(11)) || 60);
    else if (arg.startsWith("-n=")) opts.requests = Math.max(1, Number(arg.slice(3)) || 60);
    else if (arg.startsWith("--concurrency=")) opts.concurrency = Math.max(1, Number(arg.slice(14)) || 10);
    else if (arg.startsWith("-c=")) opts.concurrency = Math.max(1, Number(arg.slice(3)) || 10);
  }
  return opts;
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function captureSectionClipsCdp(browserPath, fullUrl, clips, cookieHeader = "") {
  return new Promise(async (resolve) => {
    const os = require("os");
    const prof = path.join(os.tmpdir(), `wl-bench-cdp-${Date.now()}`);
    fs.mkdirSync(prof, { recursive: true });
    const port = 9300 + Math.floor(Math.random() * 500);
    const proc = spawn(browserPath, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${prof}`,
      "--window-size=1440,960",
      "about:blank",
    ]);

    const cleanup = () => {
      try { proc.kill(); } catch {}
      try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
    };

    try {
      let targets = null;
      for (let i = 0; i < 30; i++) {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/json/list`);
          targets = await r.json();
          if (targets && targets[0]) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!targets || !targets[0]) {
        cleanup();
        return resolve({});
      }

      const pageTarget = targets.find((t) => t.type === "page") || targets[0];
      const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
      await new Promise((r, rej) => {
        ws.onopen = r;
        ws.onerror = rej;
      });

      let seq = 1;
      const send = (method, params = {}) =>
        new Promise((res) => {
          const id = seq++;
          const onMsg = (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.id === id) {
              ws.removeEventListener("message", onMsg);
              res(msg.result);
            }
          };
          ws.addEventListener("message", onMsg);
          ws.send(JSON.stringify({ id, method, params }));
        });

      await send("Page.enable");
      if (cookieHeader) {
        await send("Network.enable");
        await send("Network.setExtraHTTPHeaders", { headers: { Cookie: cookieHeader } });
      }
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 960,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url: fullUrl });
      await new Promise((r) => setTimeout(r, 4000));

      const captured = {};
      for (const item of clips) {
        if (item.topViewport) {
          const shot = await send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width: 1440, height: 1020, scale: 1 },
          });
          if (shot && shot.data) {
            fs.writeFileSync(item.outPath, Buffer.from(shot.data, "base64"));
            captured[item.name] = true;
          }
          continue;
        }
        const boxRes = await send("Runtime.evaluate", {
          expression: `(() => { const el = document.querySelector(${JSON.stringify(item.selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { y: Math.max(0, Math.round(r.top + window.scrollY)), h: Math.round(r.height) }; })()`,
          returnByValue: true,
        });
        const box = boxRes && boxRes.result && boxRes.result.value;
        if (!box) continue;
        const shot = await send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: {
            x: 0,
            y: Math.max(0, box.y - 12),
            width: 1440,
            height: Math.min(1200, Math.max(420, box.h + 16)),
            scale: 1,
          },
        });
        if (shot && shot.data) {
          fs.writeFileSync(item.outPath, Buffer.from(shot.data, "base64"));
          captured[item.name] = true;
        }
      }
      ws.close();
      cleanup();
      resolve(captured);
    } catch {
      cleanup();
      resolve({});
    }
  });
}

function captureScreenshot(browserPath, fullUrl, outputFile) {
  return new Promise((resolve) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      "--window-size=1440,960",
      "--virtual-time-budget=7500",
      `--screenshot=${outputFile}`,
      fullUrl,
    ];
    execFile(browserPath, args, { timeout: 25000 }, (err) => {
      const ok = !err && fs.existsSync(outputFile) && fs.statSync(outputFile).size > 0;
      resolve({ ok, file: outputFile, error: err ? err.message : null });
    });
  });
}

function requestOnce(fullUrl, agent) {
  return new Promise((resolve) => {
    const parsed = new URL(fullUrl);
    const client = parsed.protocol === "https:" ? https : http;
    const t0 = performance.now();

    const req = client.get(parsed, { agent, timeout: 10000 }, (res) => {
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
    });

    req.on("timeout", () => req.destroy(new Error("Request timeout")));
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

function checkHeadStatus(url) {
  return new Promise((resolve) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.request(url, { method: "HEAD", timeout: 6000 }, (res) => {
      resolve({ url, status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 400 });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve({ url, status: 0, ok: false });
    });
    req.on("error", () => resolve({ url, status: 0, ok: false }));
    req.end();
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
          resolve(match ? match[1] : null);
        });
      })
      .on("error", () => resolve(null));
  });
}

async function auditImages() {
  try {
    const seedData = require("../init/data.js").data;
    const authHeroes = [
      { title: "Login Hero", image: { url: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80" } },
      { title: "Signup Hero", image: { url: "https://images.unsplash.com/photo-1666877769199-bd1110d33a25?auto=format&fit=crop&w=1200&q=80" } },
    ];
    const items = [...seedData, ...authHeroes];
    const checks = await Promise.all(
      items.map(async (item) => {
        const res = await checkHeadStatus(item.image.url);
        return { title: item.title, category: item.category || "Auth", ...res };
      })
    );
    const okCount = checks.filter((c) => c.ok).length;
    return { total: checks.length, okCount, failed: checks.filter((c) => !c.ok), sample: checks.slice(0, 6) };
  } catch (err) {
    return { total: 0, okCount: 0, failed: [], sample: [], error: err.message };
  }
}

async function benchmarkRoute(baseUrl, route, totalRequests, concurrency, agent) {
  const target = new URL(route.path, baseUrl).toString();
  const latencies = [];
  let okCount = 0;
  let errCount = 0;
  let totalBytes = 0;
  let nextIndex = 0;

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
    howItWorks: (SECTION_DOCS[route.name] || {}).howItWorks || "",
    screenshot: route.screenshotRel || null,
  };
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function writeReports(summary) {
  fs.mkdirSync(BENCH_DIR, { recursive: true });

  // 1. Markdown report (benchmark/BENCHMARK.md)
  const mdLines = [
    "# Wanderlust Benchmark & Section Walkthrough",
    "",
    `- **Generated**: ${summary.generatedAt}`,
    `- **Target**: \`${summary.url}\``,
    `- **Requests / route**: ${summary.requestsPerRoute} (concurrency: ${summary.concurrency})`,
    `- **Total Requests**: ${summary.totalReqs} | **Errors**: ${summary.totalErrors} | **Mean Throughput**: ${summary.avgRps} req/s`,
    `- **Section & Listing Photos Audited**: ${summary.imageAudit.okCount} / ${summary.imageAudit.total} returning HTTP 200`,
    "",
    "## Performance Metrics",
    "",
    "| Section | Endpoint | Req/s | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Size (KB) | OK / Err |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|",
    ...summary.results.map(
      (r) =>
        `| ${r.name} | \`${r.path}\` | ${r.rps} | ${r.avgMs} | ${r.p50Ms} | ${r.p95Ms} | ${r.p99Ms} | ${r.avgKb} | ${r.ok}/${r.errors} |`
    ),
    "",
    "## How Each Section Works (with Screenshots)",
    "",
  ];

  for (const r of summary.results) {
    mdLines.push(`### ${r.name} (\`${r.path}\`)`);
    mdLines.push("");
    mdLines.push(`- **How it works**: ${r.howItWorks}`);
    mdLines.push(`- **Benchmark**: **${r.rps} req/s** | Avg: ${r.avgMs} ms | P95: ${r.p95Ms} ms | Payload: ${r.avgKb} KB`);
    if (r.screenshot) {
      mdLines.push("");
      mdLines.push(`![${r.name}](${r.screenshot})`);
    }
    mdLines.push("");
  }

  for (const s of summary.visualSections || []) {
    mdLines.push(`### ${s.name} (\`${s.path}\`)`);
    mdLines.push("");
    mdLines.push(`- **How it works**: ${s.howItWorks}`);
    if (s.screenshot) {
      mdLines.push("");
      mdLines.push(`![${s.name}](${s.screenshot})`);
    }
    mdLines.push("");
  }

  fs.writeFileSync(path.join(BENCH_DIR, "BENCHMARK.md"), mdLines.join("\n"), "utf8");

  // 2. HTML Visual Dashboard (benchmark/report.html)
  const maxRps = Math.max(...summary.results.map((r) => r.rps), 1);
  const rowsHtml = summary.results
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.name)}</strong><br><code class="path">${escapeHtml(r.path)}</code></td>
        <td>
          <div class="bar-wrap">
            <div class="bar" style="width:${Math.max(4, Math.round((r.rps / maxRps) * 100))}%"></div>
            <span>${r.rps} req/s</span>
          </div>
        </td>
        <td>${r.avgMs} ms</td>
        <td>${r.p50Ms} ms</td>
        <td>${r.p95Ms} ms</td>
        <td>${r.p99Ms} ms</td>
        <td>${r.avgKb} KB</td>
        <td><span class="pill ${r.errors === 0 ? "ok" : "err"}">${r.ok}/${r.errors}</span></td>
      </tr>`
    )
    .join("");

  const allVisualCards = [
    ...summary.results.filter((r) => r.screenshot),
    ...(summary.visualSections || []).filter((s) => s.screenshot),
  ];

  const cardsHtml = allVisualCards
    .map(
      (r) => `
      <article class="section-card">
        <div class="shot-wrap">
          <img src="${escapeHtml(r.screenshot)}" alt="${escapeHtml(r.name)} screenshot" loading="lazy" />
          ${r.rps ? `<span class="shot-badge">${r.rps} req/s &middot; ${r.avgMs} ms</span>` : `<span class="shot-badge">Interactive Section</span>`}
        </div>
        <div class="card-body">
          <h3>${escapeHtml(r.name)}</h3>
          <div class="endpoint"><code>${escapeHtml(r.path)}</code></div>
          <p>${escapeHtml(r.howItWorks)}</p>
        </div>
      </article>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Wanderlust Benchmark &amp; Section Report</title>
  <style>
    body { font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif; margin: 0; background: #f7f7f7; color: #222; }
    .wrap { max-width: 1240px; margin: 0 auto; padding: 32px 24px 64px; }
    .hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 24px; }
    .hero h1 { margin: 0 0 6px; font-size: 1.9rem; }
    .muted { color: #6a6a6a; font-size: 0.92rem; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; margin-bottom: 28px; }
    .kpi { background: #fff; border: 1px solid #ebebeb; border-radius: 14px; padding: 16px 18px; }
    .kpi .label { font-size: 0.78rem; color: #6a6a6a; text-transform: uppercase; letter-spacing: .04em; font-weight: 700; }
    .kpi .val { font-size: 1.55rem; font-weight: 800; margin-top: 4px; color: #222; }
    .kpi .val.accent { color: #ff385c; }
    .panel { background: #fff; border: 1px solid #ebebeb; border-radius: 16px; overflow: hidden; margin-bottom: 32px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { text-align: left; padding: 12px 14px; border-bottom: 1px solid #f0f0f0; vertical-align: middle; }
    th { background: #fafafa; font-size: 0.78rem; text-transform: uppercase; color: #6a6a6a; letter-spacing: .03em; }
    code.path { font-size: 0.78rem; color: #6a6a6a; }
    .bar-wrap { display: flex; align-items: center; gap: 8px; min-width: 170px; }
    .bar { height: 8px; border-radius: 999px; background: linear-gradient(90deg, #ff385c, #e31c5f); }
    .pill { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    .pill.ok { background: #dcfce7; color: #166534; }
    .pill.err { background: #fee2e2; color: #991b1b; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 20px; }
    .section-card { background: #fff; border: 1px solid #ebebeb; border-radius: 16px; overflow: hidden; box-shadow: 0 2px 10px rgba(0,0,0,0.04); }
    .shot-wrap { position: relative; background: #eee; border-bottom: 1px solid #ebebeb; }
    .shot-wrap img { width: 100%; height: 230px; object-fit: cover; object-position: top; display: block; }
    .shot-badge { position: absolute; top: 10px; right: 10px; background: rgba(34,34,34,0.86); color: #fff; padding: 4px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 700; }
    .card-body { padding: 16px 18px; }
    .card-body h3 { margin: 0 0 4px; font-size: 1.05rem; }
    .card-body .endpoint { margin-bottom: 8px; color: #e31c5f; font-size: 0.82rem; }
    .card-body p { margin: 0; font-size: 0.88rem; line-height: 1.5; color: #444; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div>
        <h1>Wanderlust Benchmark &amp; Section Report</h1>
        <div class="muted">Target: <code>${escapeHtml(summary.url)}</code> &middot; Generated ${escapeHtml(summary.generatedAt)}</div>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="label">Total Requests</div><div class="val">${summary.totalReqs}</div></div>
      <div class="kpi"><div class="label">Mean Throughput</div><div class="val accent">${summary.avgRps} req/s</div></div>
      <div class="kpi"><div class="label">Errors</div><div class="val">${summary.totalErrors}</div></div>
      <div class="kpi"><div class="label">Verified Images</div><div class="val">${summary.imageAudit.okCount} / ${summary.imageAudit.total}</div></div>
    </div>

    <div class="panel">
      <table>
        <thead>
          <tr><th>Section</th><th>Throughput</th><th>Avg</th><th>P50</th><th>P95</th><th>P99</th><th>Size</th><th>OK/Err</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <h2 style="margin:0 0 16px;">Section Walkthrough &amp; Live Screenshots</h2>
    <div class="grid">${cardsHtml}</div>
  </div>
</body>
</html>`;

  fs.writeFileSync(path.join(BENCH_DIR, "report.html"), html, "utf8");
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

  const listingId = await discoverListingPath(opts.url, agent);

  const routes = [
    ...(hasHealthRoute ? [{ name: "Healthcheck", path: "/health" }] : []),
    { name: "Explore Grid", path: "/listings" },
    { name: "Search Query", path: "/listings?q=Villa" },
    { name: "Filtered + Sort", path: "/listings?category=Beachfront&sort=price_asc" },
    ...(listingId ? [{ name: "Listing Detail", path: `/listings/${listingId}` }] : []),
    { name: "Add Listing Form", path: "/listings/new" },
    ...(listingId ? [{ name: "Edit Listing Form", path: `/listings/${listingId}/edit` }] : []),
    { name: "Trips Page", path: "/trips" },
    { name: "Planner Page", path: "/planner" },
    { name: "Budget Page", path: "/budget" },
    ...(listingId ? [{ name: "Availability API", path: `/listings/${listingId}/availability` }] : []),
    { name: "Wishlists Page", path: "/wishlists" },
    { name: "Log in Page", path: "/login" },
    { name: "Sign up Page", path: "/signup" },
    { name: "Stylesheet", path: "/css/style.css" },
    { name: "Client Router", path: "/js/script.js" },
  ];

  const visualSections = listingId
    ? [
        { name: "Location Map", path: `/listings/${listingId}#location-section`, selector: "#location-section" },
        { name: "Reviews Section", path: `/listings/${listingId}#reviews-section`, selector: "#reviews-section" },
      ]
    : [];

  // Capture live screenshots of every visual section if browser is present
  const browserPath = opts.screenshots ? findBrowserExecutable() : null;
  if (opts.screenshots && browserPath) {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    for (const r of routes) {
      const doc = SECTION_DOCS[r.name];
      if (!doc || !doc.screenshotFile) continue;
      if (["Listing Detail", "Planner Page", "Budget Page"].includes(r.name)) {
        r.howItWorks = doc.howItWorks;
        continue; // Captured cleanly via CDP below
      }
      const outPath = path.join(SCREENSHOTS_DIR, doc.screenshotFile);
      if (doc.preserveIfExists && fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
        r.screenshotRel = `screenshots/${doc.screenshotFile}`;
        r.screenshot = r.screenshotRel;
        r.howItWorks = doc.howItWorks;
        continue;
      }
      const shot = await captureScreenshot(browserPath, new URL(r.path, opts.url).toString(), outPath);
      if (shot.ok) {
        r.screenshotRel = `screenshots/${doc.screenshotFile}`;
        r.screenshot = r.screenshotRel;
      }
      r.howItWorks = doc.howItWorks;
    }

    if (listingId) {
      const detailRoute = routes.find((r) => r.name === "Listing Detail");
      const clips = [
        {
          name: "Listing Detail",
          topViewport: true,
          outPath: path.join(SCREENSHOTS_DIR, SECTION_DOCS["Listing Detail"].screenshotFile),
        },
        ...visualSections.map((s) => ({
          name: s.name,
          selector: s.selector,
          outPath: path.join(SCREENSHOTS_DIR, SECTION_DOCS[s.name].screenshotFile),
        })),
      ];
      const captured = await captureSectionClipsCdp(
        browserPath,
        new URL(`/listings/${listingId}`, opts.url).toString(),
        clips
      );
      if (detailRoute && captured["Listing Detail"]) {
        detailRoute.screenshotRel = `screenshots/${SECTION_DOCS["Listing Detail"].screenshotFile}`;
        detailRoute.screenshot = detailRoute.screenshotRel;
      }
      for (const s of visualSections) {
        const doc = SECTION_DOCS[s.name];
        if (captured[s.name]) {
          s.screenshot = `screenshots/${doc.screenshotFile}`;
        }
        s.howItWorks = doc.howItWorks;
      }
    }

    // Seed temporary authenticated Planner & Budget session for rich populated screenshots
    try {
      const futureIn = new Date(Date.now() + 3 * 86400000).toISOString().split("T")[0];
      const futureOut = new Date(Date.now() + 6 * 86400000).toISOString().split("T")[0];

      const benchUser = `bench_${Date.now()}`;
      const signupRes = await fetch(new URL("/signup", opts.url).toString(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          username: benchUser,
          email: `${benchUser}@example.com`,
          password: "benchpassword123",
        }),
        redirect: "manual",
      });
      const authCookie = (signupRes.headers.getSetCookie ? signupRes.headers.getSetCookie() : [])
        .map((c) => c.split(";")[0])
        .filter((c) => c.startsWith("wl_session="))
        .join("; ");

      const planRes = await fetch(new URL("/planner/generate", opts.url).toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          ...(authCookie ? { Cookie: authCookie } : {}),
        },
        body: new URLSearchParams({
          destination: "Malibu",
          checkIn: futureIn,
          checkOut: futureOut,
          guests: "2",
          budget: "18000",
          pace: "Moderate",
          interests: "beaches",
          maxDistanceKm: "8",
        }),
        redirect: "manual",
      });
      const planLoc = planRes.headers.get("location");
      if (planLoc && authCookie && !planLoc.startsWith("/login")) {
        const planFullUrl = new URL(planLoc, opts.url).toString();
        const planShotPath = path.join(SCREENSHOTS_DIR, SECTION_DOCS["Planner Page"].screenshotFile);
        await captureSectionClipsCdp(browserPath, planFullUrl, [{ name: "Planner Page", topViewport: true, outPath: planShotPath }], authCookie);
        const plannerRoute = routes.find((r) => r.name === "Planner Page");
        if (plannerRoute && fs.existsSync(planShotPath)) {
          plannerRoute.screenshotRel = `screenshots/${SECTION_DOCS["Planner Page"].screenshotFile}`;
          plannerRoute.screenshot = plannerRoute.screenshotRel;
        }
      }

      const budRes = await fetch(new URL("/budget", opts.url).toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          ...(authCookie ? { Cookie: authCookie } : {}),
        },
        body: new URLSearchParams({
          title: "Malibu Beach Getaway",
          destination: "Malibu, United States",
          totalBudget: "18000",
          days: "3",
          accommodationCost: "4503",
        }),
        redirect: "manual",
      });
      const budLoc = budRes.headers.get("location");
      if (budLoc && authCookie && !budLoc.startsWith("/login")) {
        const budId = budLoc.split("budgetId=")[1];
        if (budId) {
          for (const exp of [
            { title: "Coastal Café & Seafood", category: "Food", amount: "2800", isEstimate: "on" },
            { title: "Airport Cab & Rental", category: "Transport", amount: "2100", isEstimate: "on" },
            { title: "Ramirez Canyon Guided Tour", category: "Activities", amount: "1900", isEstimate: "on" },
          ]) {
            await fetch(new URL(`/budget/${budId}/expenses`, opts.url).toString(), {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: authCookie },
              body: new URLSearchParams(exp),
              redirect: "manual",
            });
          }
        }
        const budFullUrl = new URL(budLoc, opts.url).toString();
        const budShotPath = path.join(SCREENSHOTS_DIR, SECTION_DOCS["Budget Page"].screenshotFile);
        await captureSectionClipsCdp(browserPath, budFullUrl, [{ name: "Budget Page", topViewport: true, outPath: budShotPath }], authCookie);
        const budgetRoute = routes.find((r) => r.name === "Budget Page");
        if (budgetRoute && fs.existsSync(budShotPath)) {
          budgetRoute.screenshotRel = `screenshots/${SECTION_DOCS["Budget Page"].screenshotFile}`;
          budgetRoute.screenshot = budgetRoute.screenshotRel;
        }
      }
    } catch {
      // Fallback to unauthenticated capture if seeding fails
    }
  }

  const [results, imageAudit] = await Promise.all([
    (async () => {
      const out = [];
      for (const route of routes) {
        out.push(await benchmarkRoute(opts.url, route, opts.requests, opts.concurrency, agent));
      }
      return out;
    })(),
    auditImages(),
  ]);

  agent.destroy();
  if (standaloneServer) {
    const mongoose = require("mongoose");
    await new Promise((resolve) => standaloneServer.close(resolve));
    await mongoose.connection.close().catch(() => {});
  }

  const totalReqs = results.reduce((s, r) => s + r.requests, 0);
  const totalErrors = results.reduce((s, r) => s + r.errors, 0);
  const avgRps = Number((results.reduce((s, r) => s + r.rps, 0) / results.length).toFixed(1));

  const summary = {
    generatedAt: new Date().toISOString(),
    url: opts.url,
    requestsPerRoute: opts.requests,
    concurrency: opts.concurrency,
    totalReqs,
    totalErrors,
    avgRps,
    imageAudit,
    screenshotsCaptured:
      results.filter((r) => r.screenshot).length +
      visualSections.filter((s) => s.screenshot).length,
    results,
    visualSections,
  };

  if (opts.report) {
    writeReports(summary);
  }

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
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
    console.log(
      `Total requests: ${totalReqs} | Errors: ${totalErrors} | Mean throughput: ${avgRps} req/s | Images 200: ${imageAudit.okCount}/${imageAudit.total} | Screenshots: ${summary.screenshotsCaptured}`
    );
    if (opts.report) {
      console.log(`Reports written: benchmark/BENCHMARK.md & benchmark/report.html`);
    }
    console.log("");
  }

  if (totalErrors > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
