# Wanderlust

Hospitality & vacation-stay web application built with **Node.js**, **Express 5**, **Mongoose / MongoDB**, and **EJS**.

## Key Features
- **Explore, Search & Filters**: Two-row navigation header with destination/guest search, category/price/guest/sort Filters modal, wishlist heart toggles, and a live **Display total before taxes (+18% GST)** toggle.
- **Listing Details & Reservations**: Proportional stay photography with click-to-zoom lightbox modal, amenities grid, interactive Leaflet map, live booking price calculator (base + 12% service fee + 18% GST), date-conflict detection, and 5-star reviews.
- **Trips & Wishlists**: Upcoming & cancelled reservation management (`/trips`) and saved favorites (`/wishlists`, persisted in MongoDB for signed-in users and `localStorage` for guests).
- **Smooth Navigation**: Client-side soft navigation (`public/js/script.js`) with top progress bar, hover prefetch cache, and seamless modal cleanup.
- **Benchmarking & Automated Visual Audit**: Built-in `scripts/benchmark.js` benchmarks every route, audits all image URLs, captures live headless-browser screenshots of every section, and generates Markdown + HTML reports.

---

## Benchmark Results

Measured with `node scripts/benchmark.js --standalone --requests=40 --concurrency=8`:
- **Total Requests**: `520` | **Errors**: `0` | **Mean Throughput**: **`269.1 req/s`**
- **Image URL Audit**: **`31 / 31`** listing & auth hero photos returning HTTP `200`
- **Section Screenshots Captured**: **`10 / 10`** visual pages

| Section | Endpoint | Req/s | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Size (KB) | OK / Err |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Healthcheck | `/health` | 1398.6 | 5.44 | 5.62 | 7.33 | 7.71 | 0 | 40/0 |
| Explore Grid | `/listings` | 58.3 | 133.11 | 140.19 | 173.88 | 185.05 | 87.7 | 40/0 |
| Search Query | `/listings?q=Villa` | 92.6 | 86.09 | 81 | 100.5 | 100.95 | 26 | 40/0 |
| Filtered + Sort | `/listings?category=Beachfront&sort=price_asc` | 84.2 | 94.75 | 91.42 | 112.22 | 112.73 | 26 | 40/0 |
| Listing Detail | `/listings/:id` | 59.8 | 128.76 | 111.73 | 197.64 | 198.31 | 35.5 | 40/0 |
| Add Listing Form | `/listings/new` | 94.8 | 84.13 | 84.52 | 92.76 | 93.94 | 23 | 40/0 |
| Edit Listing Form | `/listings/:id/edit` | 76.4 | 104.38 | 103.01 | 118.47 | 119.03 | 23.1 | 40/0 |
| Trips Page | `/trips` | 94.2 | 84.69 | 90.89 | 99.41 | 101.02 | 10.4 | 40/0 |
| Wishlists Page | `/wishlists` | 93.6 | 85.25 | 84.95 | 99.05 | 99.16 | 10.4 | 40/0 |
| Log in Page | `/login` | 101.1 | 78.66 | 75.96 | 88.77 | 88.9 | 11.7 | 40/0 |
| Sign up Page | `/signup` | 99.2 | 80.32 | 78.53 | 98.07 | 100.1 | 12.1 | 40/0 |
| Stylesheet | `/css/style.css` | 639.6 | 12.1 | 12.05 | 16.29 | 18.51 | 14.3 | 40/0 |
| Client Router | `/js/script.js` | 606.3 | 12.73 | 10.81 | 23.77 | 27.43 | 22.1 | 40/0 |

---

## How Each Section Works (with Screenshots)

### 1. Explore Grid (`GET /listings`)
- **How it works**: `routes/listing.js` queries `Listing` documents with populated review ratings, computes `avgRating`, and renders `views/listings/index.ejs` with a 4-column card grid, wishlist heart toggles, Filters modal trigger, and 18% GST tax switch.
- **Benchmark**: **58.3 req/s** | Avg: `133.11 ms` | P95: `173.88 ms` | Payload: `87.7 KB`

![Explore Grid](benchmark/screenshots/01-explore.png)

### 2. Search Query (`GET /listings?q=Villa`)
- **How it works**: Builds case-insensitive escaped regex filters across `title`, `location`, `country`, `description`, and `category` via `GET /listings?q=...`, fetched seamlessly via client-side soft navigation.
- **Benchmark**: **92.6 req/s** | Avg: `86.09 ms` | P95: `100.5 ms` | Payload: `26 KB`

![Search Query](benchmark/screenshots/02-search-query.png)

### 3. Filtered & Sorted Stays (`GET /listings?category=Beachfront&sort=price_asc`)
- **How it works**: Applies stay category, price range (`minPrice`/`maxPrice`), guest capacity, and sorting (`price_asc`, `price_desc`, `rating_desc`, `newest`) from the Filters modal.
- **Benchmark**: **84.2 req/s** | Avg: `94.75 ms` | P95: `112.22 ms` | Payload: `26 KB`

![Filtered and Sorted Stays](benchmark/screenshots/03-filtered-stays.png)

### 4. Listing Detail, Map, Booking Calculator & Reviews (`GET /listings/:id`)
- **How it works**: Populates listing reviews and upcoming confirmed bookings, renders a proportional stay image with click-to-zoom lightbox (`#photoLightboxModal`), amenities, lazy-loaded Leaflet map (`#listing-map`), sticky Reserve calculator with date-overlap checks, and 5-star review submission/deletion.
- **Benchmark**: **59.8 req/s** | Avg: `128.76 ms` | P95: `197.64 ms` | Payload: `35.5 KB`

![Listing Detail](benchmark/screenshots/04-listing-detail.png)

### 5. Add Your Listing (`GET /listings/new`)
- **How it works**: Renders `views/listings/new.ejs` with a live Cover Preview card (`script.js`), stay category selector, guest/bedroom/bed/bath inputs, amenities checkboxes, and Joi validation on `POST /listings`.
- **Benchmark**: **94.8 req/s** | Avg: `84.13 ms` | P95: `92.76 ms` | Payload: `23 KB`

![Add Listing Form](benchmark/screenshots/05-add-listing.png)

### 6. Edit Listing (`GET /listings/:id/edit`)
- **How it works**: Loads existing stay details into `views/listings/edit.ejs` with owner authorization checks, pre-checked amenities, image preview, and method-override `PUT /listings/:id`.
- **Benchmark**: **76.4 req/s** | Avg: `104.38 ms` | P95: `118.47 ms` | Payload: `23.1 KB`

![Edit Listing Form](benchmark/screenshots/06-edit-listing.png)

### 7. Trips & Reservations (`GET /trips`)
- **How it works**: `routes/booking.js` loads confirmed and cancelled `Booking` documents (by signed-in user ID or guest cookie), showing check-in/checkout boxes, guest details, total paid with 18% GST, and reservation cancellation (`PATCH /trips/:bookingId/cancel`).
- **Benchmark**: **94.2 req/s** | Avg: `84.69 ms` | P95: `99.41 ms` | Payload: `10.4 KB`

![Trips Page](benchmark/screenshots/07-trips.png)

### 8. Wishlists (`GET /wishlists`)
- **How it works**: `routes/user.js` renders saved `User.wishlist` stays from MongoDB when logged in, or hydrates guest `localStorage` IDs dynamically via `GET /listings/api/batch`.
- **Benchmark**: **93.6 req/s** | Avg: `85.25 ms` | P95: `99.05 ms` | Payload: `10.4 KB`

![Wishlists Page](benchmark/screenshots/08-wishlists.png)

### 9. Log in (`GET /login`)
- **How it works**: Split-card authentication UI (`views/users/login.ejs`) verifying `crypto.scryptSync` password hashes and issuing HMAC-SHA256 signed `httpOnly` session cookies via `utils/auth.js`.
- **Benchmark**: **101.1 req/s** | Avg: `78.66 ms` | P95: `88.77 ms` | Payload: `11.7 KB`

![Log in Page](benchmark/screenshots/09-login.png)

### 10. Sign up (`GET /signup`)
- **How it works**: Creates new `User` accounts in MongoDB with salted `crypto.scryptSync` hashing, sets session cookie, and redirects back to the user's destination.
- **Benchmark**: **99.2 req/s** | Avg: `80.32 ms` | P95: `98.07 ms` | Payload: `12.1 KB`

![Sign up Page](benchmark/screenshots/10-signup.png)

### 11. Core Platform Endpoints & Assets
- **Healthcheck (`GET /health`)**: **1398.6 req/s** (`avg 5.44 ms`) — verifies Mongoose connection state and process uptime for Docker/cloud probes.
- **Stylesheet (`GET /css/style.css`)**: **639.6 req/s** (`avg 12.1 ms`) — serves Wanderlust theme tokens, two-row navbar, card grid, and smooth fade transitions.
- **Client Router (`GET /js/script.js`)**: **606.3 req/s** (`avg 12.73 ms`) — handles soft navigation, top progress bar, hover prefetching, modal body-portaling, tax switch, and booking calculations.

---

## Running the Benchmark Script
Run against a running server (`http://127.0.0.1:8080` by default):
```bash
npm run bench
```
Or launch an isolated standalone benchmark + fresh screenshot capture:
```bash
node scripts/benchmark.js --standalone --requests=40 --concurrency=8
```
CLI options: `--url=<base_url>`, `--requests=<n>`, `--concurrency=<c>`, `--standalone`, `--no-screenshots`, `--no-report`, `--json`.

- Full generated reports: [benchmark/BENCHMARK.md](benchmark/BENCHMARK.md) | [benchmark/report.html](benchmark/report.html)

---

## Environment Variables & Local Setup
Copy `.env.example` to `.env`:
```env
PORT=8080
NODE_ENV=production
MONGO_URL=mongodb://127.0.0.1:27017/wanderlust
SESSION_SECRET=replace-with-a-long-random-secret
```

```bash
npm install
npm run seed   # optional: resets and seeds sample listings
npm start
```

## Deployment Options
- **Docker Compose (App + MongoDB)**: `docker compose up -d --build` (check `http://localhost:8080/health`).
- **Render / Railway / PaaS**: Connect this repo using [render.yaml](render.yaml) or [Procfile](Procfile) and set `MONGO_URL` + `SESSION_SECRET`.
- **Vercel**: Configured with [vercel.json](vercel.json) (`includeFiles: "views/**/*"`) and serverless connection caching in `app.js` (set `MONGO_URL` + `SESSION_SECRET` in Vercel Environment Variables).
