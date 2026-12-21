# Wanderlust Benchmark & Section Walkthrough

- **Generated**: 2026-12-21T12:13:38.024Z
- **Target**: `http://127.0.0.1:49678`
- **Requests / route**: 40 (concurrency: 8)
- **Total Requests**: 520 | **Errors**: 0 | **Mean Throughput**: 351.2 req/s
- **Section & Listing Photos Audited**: 31 / 31 returning HTTP 200

## Performance Metrics

| Section | Endpoint | Req/s | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Size (KB) | OK / Err |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Healthcheck | `/health` | 432.2 | 17.89 | 16.97 | 25.66 | 27.34 | 0 | 40/0 |
| Explore Grid | `/listings` | 56.7 | 135.13 | 131.86 | 194.27 | 222.95 | 87.7 | 40/0 |
| Search Query | `/listings?q=Villa` | 95.3 | 83.48 | 81.67 | 93.93 | 94.61 | 26 | 40/0 |
| Filtered + Sort | `/listings?category=Beachfront&sort=price_asc` | 54 | 147.09 | 160.24 | 166.58 | 167.81 | 26 | 40/0 |
| Listing Detail | `/listings/684afd7ade49e84702824462` | 54.7 | 145.72 | 149.93 | 176.71 | 177 | 35.5 | 40/0 |
| Add Listing Form | `/listings/new` | 160.7 | 49.69 | 42.11 | 83.51 | 84.96 | 23 | 40/0 |
| Edit Listing Form | `/listings/684afd7ade49e84702824462/edit` | 123.6 | 64.61 | 58.69 | 85.35 | 85.72 | 23.1 | 40/0 |
| Trips Page | `/trips` | 146.9 | 54.23 | 50.71 | 66.95 | 67.12 | 10.4 | 40/0 |
| Wishlists Page | `/wishlists` | 156.3 | 50.85 | 41.69 | 85.15 | 85.31 | 10.4 | 40/0 |
| Log in Page | `/login` | 131.7 | 60.57 | 63.06 | 76.89 | 78.56 | 11.7 | 40/0 |
| Sign up Page | `/signup` | 187.2 | 42.65 | 32.85 | 72.49 | 72.99 | 12.1 | 40/0 |
| Stylesheet | `/css/style.css` | 1904.1 | 4.11 | 3.61 | 6.33 | 6.39 | 14.4 | 40/0 |
| Client Router | `/js/script.js` | 1062.8 | 7.31 | 5.76 | 12.73 | 12.8 | 22.8 | 40/0 |

## How Each Section Works (with Screenshots)

### Healthcheck (`/health`)

- **How it works**: Express GET /health verifies Mongoose connection readyState (200 OK when connected, 503 degraded otherwise) and returns process uptime for Docker/cloud probes.
- **Benchmark**: **432.2 req/s** | Avg: 17.89 ms | P95: 25.66 ms | Payload: 0 KB

### Explore Grid (`/listings`)

- **How it works**: routes/listing.js queries Listing documents with populated review ratings, computes avgRating, and renders views/listings/index.ejs with wishlist heart toggles and 18% GST price switch.
- **Benchmark**: **56.7 req/s** | Avg: 135.13 ms | P95: 194.27 ms | Payload: 87.7 KB

![Explore Grid](screenshots/01-explore.png)

### Search Query (`/listings?q=Villa`)

- **How it works**: Builds case-insensitive escaped regex filters across title, location, country, description, and category via GET /listings?q=..., rendered smoothly via client-side soft navigation.
- **Benchmark**: **95.3 req/s** | Avg: 83.48 ms | P95: 93.93 ms | Payload: 26 KB

![Search Query](screenshots/02-search-query.png)

### Filtered + Sort (`/listings?category=Beachfront&sort=price_asc`)

- **How it works**: Applies category, price range (minPrice/maxPrice), guest capacity, and sorting (price_asc, price_desc, rating_desc, newest) from the Filters modal.
- **Benchmark**: **54 req/s** | Avg: 147.09 ms | P95: 166.58 ms | Payload: 26 KB

![Filtered + Sort](screenshots/03-filtered-stays.png)

### Listing Detail (`/listings/684afd7ade49e84702824462`)

- **How it works**: Populates listing reviews & upcoming confirmed bookings, renders proportional photo + lightbox modal, amenities, interactive Leaflet map, live booking calculator, and 5-star review form.
- **Benchmark**: **54.7 req/s** | Avg: 145.72 ms | P95: 176.71 ms | Payload: 35.5 KB

![Listing Detail](screenshots/04-listing-detail.png)

### Add Listing Form (`/listings/new`)

- **How it works**: Renders views/listings/new.ejs with live Cover Preview (script.js), category selector, guest/room capacity, amenities checkboxes, and Joi validation on POST /listings.
- **Benchmark**: **160.7 req/s** | Avg: 49.69 ms | P95: 83.51 ms | Payload: 23 KB

![Add Listing Form](screenshots/05-add-listing.png)

### Edit Listing Form (`/listings/684afd7ade49e84702824462/edit`)

- **How it works**: Loads existing stay metadata into views/listings/edit.ejs with owner guard, pre-checked amenities, image preview, and method-override PUT /listings/:id.
- **Benchmark**: **123.6 req/s** | Avg: 64.61 ms | P95: 85.35 ms | Payload: 23.1 KB

![Edit Listing Form](screenshots/06-edit-listing.png)

### Trips Page (`/trips`)

- **How it works**: routes/booking.js loads confirmed and cancelled Booking documents (by user ID or guest cookie), displaying check-in/checkout cards, total paid with 18% GST, and cancellation.
- **Benchmark**: **146.9 req/s** | Avg: 54.23 ms | P95: 66.95 ms | Payload: 10.4 KB

![Trips Page](screenshots/07-trips.jpg)

### Wishlists Page (`/wishlists`)

- **How it works**: routes/user.js renders saved User.wishlist stays from MongoDB when logged in, or hydrates guest localStorage IDs dynamically via GET /listings/api/batch.
- **Benchmark**: **156.3 req/s** | Avg: 50.85 ms | P95: 85.15 ms | Payload: 10.4 KB

![Wishlists Page](screenshots/08-wishlists.jpg)

### Log in Page (`/login`)

- **How it works**: Split-card auth UI (views/users/login.ejs) verifying scrypt password hashes and issuing HMAC-SHA256 signed httpOnly session cookies via utils/auth.js.
- **Benchmark**: **131.7 req/s** | Avg: 60.57 ms | P95: 76.89 ms | Payload: 11.7 KB

![Log in Page](screenshots/09-login.png)

### Sign up Page (`/signup`)

- **How it works**: Creates new User accounts in MongoDB with salted crypto.scryptSync password hashing, sets session cookie, and redirects back to the user's flow.
- **Benchmark**: **187.2 req/s** | Avg: 42.65 ms | P95: 72.49 ms | Payload: 12.1 KB

![Sign up Page](screenshots/10-signup.png)

### Stylesheet (`/css/style.css`)

- **How it works**: Static Express middleware serves public/css/style.css with Wanderlust theme tokens, two-row navbar, responsive card grid, and fade transitions.
- **Benchmark**: **1904.1 req/s** | Avg: 4.11 ms | P95: 6.33 ms | Payload: 14.4 KB

### Client Router (`/js/script.js`)

- **How it works**: public/js/script.js intercepts internal links/GET forms for soft navigation with top progress bar, hover prefetch cache, modal body-portaling, tax switch, and booking math.
- **Benchmark**: **1062.8 req/s** | Avg: 7.31 ms | P95: 12.73 ms | Payload: 22.8 KB

### Location Map (`/listings/684afd7ade49e84702824462#location-section`)

- **How it works**: Renders the 'Where you'll be' section (#location-section) with lazy-loaded Leaflet map, OpenStreetMap tiles, custom coral pin, and approximate neighborhood radius circle from geometry or Nominatim.

![Location Map](screenshots/11-location-map.png)

### Reviews Section (`/listings/684afd7ade49e84702824462#reviews-section`)

- **How it works**: Displays average star rating, review count, 2-column guest review cards with delete controls, and an interactive CSS 5-star rating picker backed by routes/review.js.

![Reviews Section](screenshots/12-reviews-section.png)
