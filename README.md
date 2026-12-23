# Wanderlust

Hospitality & vacation-stay web application built with **Node.js**, **Express 5**, **Mongoose / MongoDB**, and **EJS**.

## Key Features
- **Explore, Search & Filters**: Two-row navigation header with destination/guest search, category/price/guest/sort Filters modal, wishlist heart toggles, and a live **Display total before taxes (+18% GST)** toggle.
- **Live Date-Wise Availability & Atomic Bookings**: Per-night `Inventory` model with unique `{ listing, date }` index, exclusive checkout turnover, interactive availability calendar, idempotency keys, and real-time Server-Sent Events (`/availability/stream`).
- **Nearby Attractions & Local Discovery**: Grounded nearby landmarks, dining, transit, and essentials fetched via OpenStreetMap Overpass API & Wikipedia Geosearch, plotted interactively on the Leaflet map.
- **Travel Companion & Trip Planner (`/planner`)**: Generates day-by-day itineraries grounded in real available stays (date-checked) and real nearby places (AI-enhanced when `GEMINI_API_KEY` or `OPENAI_API_KEY` is set), plus interactive companion chat and activity editing.
- **Smart Trip Budget & Expense Tracker (`/budget`)**: Combines confirmed stay + 12% service fee + 18% GST with custom food/transport/activity expenses, rendering a live SVG category donut chart and remaining balance.
- **Smooth Navigation & Benchmarking**: Client-side soft navigation (`public/js/script.js`) with top progress bar, hover prefetch cache, and `scripts/benchmark.js` automated reporting + screenshot capture.

---

## Benchmark Results

Measured with `node scripts/benchmark.js --standalone --requests=40 --concurrency=8`:
- **Total Requests**: `640` | **Errors**: `0` | **Mean Throughput**: **`441.5 req/s`**
- **Image URL Audit**: **`31 / 31`** listing & auth hero photos returning HTTP `200`
- **Section Screenshots Captured**: **`14 / 14`** visual sections

| Section | Endpoint | Req/s | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Size (KB) | OK / Err |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Healthcheck | `/health` | 1259.9 | 6.07 | 5.14 | 12.42 | 12.9 | 0.1 | 40/0 |
| Explore Grid | `/listings` | 83.1 | 92.72 | 76.1 | 134.31 | 136.06 | 88.1 | 40/0 |
| Search Query | `/listings?q=Villa` | 109.8 | 72.69 | 69.67 | 96.37 | 96.4 | 26.3 | 40/0 |
| Filtered + Sort | `/listings?category=Beachfront&sort=price_asc` | 138 | 57.85 | 60.29 | 64.34 | 64.76 | 26.4 | 40/0 |
| Listing Detail | `/listings/:id` | 94.2 | 84.79 | 81.33 | 101.65 | 104.95 | 39.4 | 40/0 |
| Add Listing Form | `/listings/new` | 178.1 | 44.61 | 41.95 | 59.32 | 60.28 | 23.4 | 40/0 |
| Edit Listing Form | `/listings/:id/edit` | 127.5 | 62.45 | 59.77 | 76.84 | 76.85 | 23.5 | 40/0 |
| Trips Page | `/trips` | 193.8 | 41.18 | 39.63 | 46.01 | 46.04 | 10.8 | 40/0 |
| Planner Page | `/planner` | 152.1 | 52.39 | 50.45 | 72.76 | 75.24 | 16.6 | 40/0 |
| Budget Page | `/budget` | 167 | 47.78 | 39.89 | 68.75 | 69.14 | 13.7 | 40/0 |
| Availability API | `/listings/:id/availability` | 440.8 | 17.82 | 17.79 | 19.93 | 20.17 | 0.2 | 40/0 |
| Wishlists Page | `/wishlists` | 172.9 | 46.18 | 38.98 | 63.06 | 63.16 | 10.8 | 40/0 |
| Log in Page | `/login` | 199 | 40.09 | 36.52 | 52.15 | 52.4 | 12.1 | 40/0 |
| Sign up Page | `/signup` | 191.6 | 41.63 | 38.66 | 69.48 | 69.68 | 12.4 | 40/0 |
| Stylesheet | `/css/style.css` | 1846.8 | 4.24 | 3.97 | 6.54 | 6.58 | 17.3 | 40/0 |
| Client Router | `/js/script.js` | 1708.8 | 4.52 | 4.45 | 5.84 | 6.2 | 33.8 | 40/0 |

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

![Trips Page](benchmark/screenshots/07-trips.jpg)

### 8. Wishlists (`GET /wishlists`)
- **How it works**: `routes/user.js` renders saved `User.wishlist` stays from MongoDB when logged in, or hydrates guest `localStorage` IDs dynamically via `GET /listings/api/batch`.
- **Benchmark**: **93.6 req/s** | Avg: `85.25 ms` | P95: `99.05 ms` | Payload: `10.4 KB`

![Wishlists Page](benchmark/screenshots/08-wishlists.jpg)

### 9. Log in (`GET /login`)
- **How it works**: Split-card authentication UI (`views/users/login.ejs`) verifying `crypto.scryptSync` password hashes and issuing HMAC-SHA256 signed `httpOnly` session cookies via `utils/auth.js`.
- **Benchmark**: **101.1 req/s** | Avg: `78.66 ms` | P95: `88.77 ms` | Payload: `11.7 KB`

![Log in Page](benchmark/screenshots/09-login.png)

### 10. Sign up (`GET /signup`)
- **How it works**: Creates new `User` accounts in MongoDB with salted `crypto.scryptSync` hashing, sets session cookie, and redirects back to the user's destination.
- **Benchmark**: **99.2 req/s** | Avg: `80.32 ms` | P95: `98.07 ms` | Payload: `12.1 KB`

![Sign up Page](benchmark/screenshots/10-signup.png)

### 11. Location & Interactive Map (`GET /listings/:id#location-section`)
- **How it works**: Renders the **Where you'll be** section (`#location-section`) with a lazy-loaded Leaflet map (`ensureLeaflet()`), OpenStreetMap tiles, custom coral home pin, and neighborhood radius circle using stored `geometry` coordinates or a Nominatim lookup fallback.

![Location Map](benchmark/screenshots/11-location-map.png)

### 12. Reviews & 5-Star Rating (`GET /listings/:id#reviews-section`)
- **How it works**: Displays overall average star rating and review count, 2-column guest review cards with delete controls (`DELETE /listings/:id/reviews/:reviewId`), and an interactive CSS 5-star rating picker submitting to `routes/review.js`.

![Reviews Section](benchmark/screenshots/12-reviews-section.png)

### 13. Travel Companion & AI Trip Planner (`GET /planner`)
- **How it works**: `routes/planner.js` generates day-by-day itineraries using real available stays (verified against per-night `Inventory`) and grounded nearby places (with Gemini/OpenAI enhancement when `GEMINI_API_KEY` or `OPENAI_API_KEY` is configured), plus interactive companion chat and activity editing.
- **Benchmark**: **152.1 req/s** | Avg: `52.39 ms` | P95: `72.76 ms` | Payload: `16.6 KB`

![Travel Companion and Trip Planner](benchmark/screenshots/13-planner.png)

### 14. Smart Trip Budget & Expense Tracker (`GET /budget`)
- **How it works**: `routes/budget.js` combines confirmed stay costs (base + 12% service fee + 18% GST) with custom food/transport/activity expenses, rendering a dynamic SVG category donut chart and remaining balance.
- **Benchmark**: **167 req/s** | Avg: `47.78 ms` | P95: `68.75 ms` | Payload: `13.7 KB`

![Trip Budget and Expense Tracker](benchmark/screenshots/14-budget.png)

### 15. Core Platform Endpoints & Assets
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
