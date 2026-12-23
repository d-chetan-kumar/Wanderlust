# Wanderlust Benchmark & Section Walkthrough

- **Generated**: 2026-12-23T10:09:37.331Z
- **Target**: `http://127.0.0.1:56518`
- **Requests / route**: 40 (concurrency: 8)
- **Total Requests**: 640 | **Errors**: 0 | **Mean Throughput**: 441.5 req/s
- **Section & Listing Photos Audited**: 31 / 31 returning HTTP 200

## Performance Metrics

| Section | Endpoint | Req/s | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Size (KB) | OK / Err |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Healthcheck | `/health` | 1259.9 | 6.07 | 5.14 | 12.42 | 12.9 | 0.1 | 40/0 |
| Explore Grid | `/listings` | 83.1 | 92.72 | 76.1 | 134.31 | 136.06 | 88.1 | 40/0 |
| Search Query | `/listings?q=Villa` | 109.8 | 72.69 | 69.67 | 96.37 | 96.4 | 26.3 | 40/0 |
| Filtered + Sort | `/listings?category=Beachfront&sort=price_asc` | 138 | 57.85 | 60.29 | 64.34 | 64.76 | 26.4 | 40/0 |
| Listing Detail | `/listings/684afd7ade49e84702824462` | 94.2 | 84.79 | 81.33 | 101.65 | 104.95 | 39.4 | 40/0 |
| Add Listing Form | `/listings/new` | 178.1 | 44.61 | 41.95 | 59.32 | 60.28 | 23.4 | 40/0 |
| Edit Listing Form | `/listings/684afd7ade49e84702824462/edit` | 127.5 | 62.45 | 59.77 | 76.84 | 76.85 | 23.5 | 40/0 |
| Trips Page | `/trips` | 193.8 | 41.18 | 39.63 | 46.01 | 46.04 | 10.8 | 40/0 |
| Planner Page | `/planner` | 152.1 | 52.39 | 50.45 | 72.76 | 75.24 | 16.6 | 40/0 |
| Budget Page | `/budget` | 167 | 47.78 | 39.89 | 68.75 | 69.14 | 13.7 | 40/0 |
| Availability API | `/listings/684afd7ade49e84702824462/availability` | 440.8 | 17.82 | 17.79 | 19.93 | 20.17 | 0.2 | 40/0 |
| Wishlists Page | `/wishlists` | 172.9 | 46.18 | 38.98 | 63.06 | 63.16 | 10.8 | 40/0 |
| Log in Page | `/login` | 199 | 40.09 | 36.52 | 52.15 | 52.4 | 12.1 | 40/0 |
| Sign up Page | `/signup` | 191.6 | 41.63 | 38.66 | 69.48 | 69.68 | 12.4 | 40/0 |
| Stylesheet | `/css/style.css` | 1846.8 | 4.24 | 3.97 | 6.54 | 6.58 | 17.3 | 40/0 |
| Client Router | `/js/script.js` | 1708.8 | 4.52 | 4.45 | 5.84 | 6.2 | 33.8 | 40/0 |

## How Each Section Works (with Screenshots)

### Healthcheck (`/health`)

- **How it works**: Express GET /health verifies Mongoose connection readyState (200 OK when connected, 503 degraded otherwise) and returns process uptime for Docker/cloud probes.
- **Benchmark**: **1259.9 req/s** | Avg: 6.07 ms | P95: 12.42 ms | Payload: 0.1 KB

### Explore Grid (`/listings`)

- **How it works**: routes/listing.js queries Listing documents with populated review ratings, computes avgRating, and renders views/listings/index.ejs with wishlist heart toggles and 18% GST price switch.
- **Benchmark**: **83.1 req/s** | Avg: 92.72 ms | P95: 134.31 ms | Payload: 88.1 KB

![Explore Grid](screenshots/01-explore.png)

### Search Query (`/listings?q=Villa`)

- **How it works**: Builds case-insensitive escaped regex filters across title, location, country, description, and category via GET /listings?q=..., rendered smoothly via client-side soft navigation.
- **Benchmark**: **109.8 req/s** | Avg: 72.69 ms | P95: 96.37 ms | Payload: 26.3 KB

![Search Query](screenshots/02-search-query.png)

### Filtered + Sort (`/listings?category=Beachfront&sort=price_asc`)

- **How it works**: Applies category, price range (minPrice/maxPrice), guest capacity, and sorting (price_asc, price_desc, rating_desc, newest) from the Filters modal.
- **Benchmark**: **138 req/s** | Avg: 57.85 ms | P95: 64.34 ms | Payload: 26.4 KB

![Filtered + Sort](screenshots/03-filtered-stays.png)

### Listing Detail (`/listings/684afd7ade49e84702824462`)

- **How it works**: Populates listing reviews & upcoming confirmed bookings, renders proportional photo + lightbox modal, amenities, interactive Leaflet map, live booking calculator, and 5-star review form.
- **Benchmark**: **94.2 req/s** | Avg: 84.79 ms | P95: 101.65 ms | Payload: 39.4 KB

![Listing Detail](screenshots/04-listing-detail.png)

### Add Listing Form (`/listings/new`)

- **How it works**: Renders views/listings/new.ejs with live Cover Preview (script.js), category selector, guest/room capacity, amenities checkboxes, and Joi validation on POST /listings.
- **Benchmark**: **178.1 req/s** | Avg: 44.61 ms | P95: 59.32 ms | Payload: 23.4 KB

![Add Listing Form](screenshots/05-add-listing.png)

### Edit Listing Form (`/listings/684afd7ade49e84702824462/edit`)

- **How it works**: Loads existing stay metadata into views/listings/edit.ejs with owner guard, pre-checked amenities, image preview, and method-override PUT /listings/:id.
- **Benchmark**: **127.5 req/s** | Avg: 62.45 ms | P95: 76.84 ms | Payload: 23.5 KB

![Edit Listing Form](screenshots/06-edit-listing.png)

### Trips Page (`/trips`)

- **How it works**: routes/booking.js loads confirmed and cancelled Booking documents (by user ID or guest cookie), displaying check-in/checkout cards, total paid with 18% GST, Budget link, and cancellation.
- **Benchmark**: **193.8 req/s** | Avg: 41.18 ms | P95: 46.01 ms | Payload: 10.8 KB

![Trips Page](screenshots/07-trips.jpg)

### Planner Page (`/planner`)

- **How it works**: routes/planner.js generates grounded day-by-day itineraries (AI when GEMINI_API_KEY/OPENAI_API_KEY is set, or real Overpass places + available date-checked stays) with interactive companion chat.
- **Benchmark**: **152.1 req/s** | Avg: 52.39 ms | P95: 72.76 ms | Payload: 16.6 KB

![Planner Page](screenshots/13-planner.png)

### Budget Page (`/budget`)

- **How it works**: routes/budget.js computes confirmed stay costs + 12% service fee + 18% GST alongside user expenses, rendering an SVG category donut chart and remaining balance.
- **Benchmark**: **167 req/s** | Avg: 47.78 ms | P95: 68.75 ms | Payload: 13.7 KB

![Budget Page](screenshots/14-budget.png)

### Availability API (`/listings/684afd7ade49e84702824462/availability`)

- **How it works**: GET /listings/:id/availability returns exclusive-checkout occupied nights from unique per-night Inventory documents, backed by SSE live updates (/availability/stream).
- **Benchmark**: **440.8 req/s** | Avg: 17.82 ms | P95: 19.93 ms | Payload: 0.2 KB

### Wishlists Page (`/wishlists`)

- **How it works**: routes/user.js renders saved User.wishlist stays from MongoDB when logged in, or hydrates guest localStorage IDs dynamically via GET /listings/api/batch.
- **Benchmark**: **172.9 req/s** | Avg: 46.18 ms | P95: 63.06 ms | Payload: 10.8 KB

![Wishlists Page](screenshots/08-wishlists.jpg)

### Log in Page (`/login`)

- **How it works**: Split-card auth UI (views/users/login.ejs) verifying scrypt password hashes and issuing HMAC-SHA256 signed httpOnly session cookies via utils/auth.js.
- **Benchmark**: **199 req/s** | Avg: 40.09 ms | P95: 52.15 ms | Payload: 12.1 KB

![Log in Page](screenshots/09-login.png)

### Sign up Page (`/signup`)

- **How it works**: Creates new User accounts in MongoDB with salted crypto.scryptSync password hashing, sets session cookie, and redirects back to the user's flow.
- **Benchmark**: **191.6 req/s** | Avg: 41.63 ms | P95: 69.48 ms | Payload: 12.4 KB

![Sign up Page](screenshots/10-signup.png)

### Stylesheet (`/css/style.css`)

- **How it works**: Static Express middleware serves public/css/style.css with Wanderlust theme tokens, two-row navbar, responsive card grid, and fade transitions.
- **Benchmark**: **1846.8 req/s** | Avg: 4.24 ms | P95: 6.54 ms | Payload: 17.3 KB

### Client Router (`/js/script.js`)

- **How it works**: public/js/script.js intercepts internal links/GET forms for soft navigation with top progress bar, hover prefetch cache, modal body-portaling, tax switch, and booking math.
- **Benchmark**: **1708.8 req/s** | Avg: 4.52 ms | P95: 5.84 ms | Payload: 33.8 KB

### Location Map (`/listings/684afd7ade49e84702824462#location-section`)

- **How it works**: Renders the 'Where you'll be' section (#location-section) with lazy-loaded Leaflet map, OpenStreetMap tiles, custom coral pin, and approximate neighborhood radius circle from geometry or Nominatim.

![Location Map](screenshots/11-location-map.png)

### Reviews Section (`/listings/684afd7ade49e84702824462#reviews-section`)

- **How it works**: Displays average star rating, review count, 2-column guest review cards with delete controls, and an interactive CSS 5-star rating picker backed by routes/review.js.

![Reviews Section](screenshots/12-reviews-section.png)
