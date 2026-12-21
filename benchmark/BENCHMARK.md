# Wanderlust Benchmark & Section Walkthrough

- **Generated**: 2026-12-21T12:00:08.318Z
- **Target**: `http://127.0.0.1:58325`
- **Requests / route**: 40 (concurrency: 8)
- **Total Requests**: 520 | **Errors**: 0 | **Mean Throughput**: 269.1 req/s
- **Section & Listing Photos Audited**: 31 / 31 returning HTTP 200

## Performance Metrics

| Section | Endpoint | Req/s | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Size (KB) | OK / Err |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Healthcheck | `/health` | 1398.6 | 5.44 | 5.62 | 7.33 | 7.71 | 0 | 40/0 |
| Explore Grid | `/listings` | 58.3 | 133.11 | 140.19 | 173.88 | 185.05 | 87.7 | 40/0 |
| Search Query | `/listings?q=Villa` | 92.6 | 86.09 | 81 | 100.5 | 100.95 | 26 | 40/0 |
| Filtered + Sort | `/listings?category=Beachfront&sort=price_asc` | 84.2 | 94.75 | 91.42 | 112.22 | 112.73 | 26 | 40/0 |
| Listing Detail | `/listings/684afd7ade49e84702824462` | 59.8 | 128.76 | 111.73 | 197.64 | 198.31 | 35.5 | 40/0 |
| Add Listing Form | `/listings/new` | 94.8 | 84.13 | 84.52 | 92.76 | 93.94 | 23 | 40/0 |
| Edit Listing Form | `/listings/684afd7ade49e84702824462/edit` | 76.4 | 104.38 | 103.01 | 118.47 | 119.03 | 23.1 | 40/0 |
| Trips Page | `/trips` | 94.2 | 84.69 | 90.89 | 99.41 | 101.02 | 10.4 | 40/0 |
| Wishlists Page | `/wishlists` | 93.6 | 85.25 | 84.95 | 99.05 | 99.16 | 10.4 | 40/0 |
| Log in Page | `/login` | 101.1 | 78.66 | 75.96 | 88.77 | 88.9 | 11.7 | 40/0 |
| Sign up Page | `/signup` | 99.2 | 80.32 | 78.53 | 98.07 | 100.1 | 12.1 | 40/0 |
| Stylesheet | `/css/style.css` | 639.6 | 12.1 | 12.05 | 16.29 | 18.51 | 14.3 | 40/0 |
| Client Router | `/js/script.js` | 606.3 | 12.73 | 10.81 | 23.77 | 27.43 | 22.1 | 40/0 |

## How Each Section Works (with Screenshots)

### Healthcheck (`/health`)

- **How it works**: Express GET /health verifies Mongoose connection readyState (200 OK when connected, 503 degraded otherwise) and returns process uptime for Docker/cloud probes.
- **Benchmark**: **1398.6 req/s** | Avg: 5.44 ms | P95: 7.33 ms | Payload: 0 KB

### Explore Grid (`/listings`)

- **How it works**: routes/listing.js queries Listing documents with populated review ratings, computes avgRating, and renders views/listings/index.ejs with wishlist heart toggles and 18% GST price switch.
- **Benchmark**: **58.3 req/s** | Avg: 133.11 ms | P95: 173.88 ms | Payload: 87.7 KB

![Explore Grid](screenshots/01-explore.png)

### Search Query (`/listings?q=Villa`)

- **How it works**: Builds case-insensitive escaped regex filters across title, location, country, description, and category via GET /listings?q=..., rendered smoothly via client-side soft navigation.
- **Benchmark**: **92.6 req/s** | Avg: 86.09 ms | P95: 100.5 ms | Payload: 26 KB

![Search Query](screenshots/02-search-query.png)

### Filtered + Sort (`/listings?category=Beachfront&sort=price_asc`)

- **How it works**: Applies category, price range (minPrice/maxPrice), guest capacity, and sorting (price_asc, price_desc, rating_desc, newest) from the Filters modal.
- **Benchmark**: **84.2 req/s** | Avg: 94.75 ms | P95: 112.22 ms | Payload: 26 KB

![Filtered + Sort](screenshots/03-filtered-stays.png)

### Listing Detail (`/listings/684afd7ade49e84702824462`)

- **How it works**: Populates listing reviews & upcoming confirmed bookings, renders proportional photo + lightbox modal, amenities, interactive Leaflet map, live booking calculator, and 5-star review form.
- **Benchmark**: **59.8 req/s** | Avg: 128.76 ms | P95: 197.64 ms | Payload: 35.5 KB

![Listing Detail](screenshots/04-listing-detail.png)

### Add Listing Form (`/listings/new`)

- **How it works**: Renders views/listings/new.ejs with live Cover Preview (script.js), category selector, guest/room capacity, amenities checkboxes, and Joi validation on POST /listings.
- **Benchmark**: **94.8 req/s** | Avg: 84.13 ms | P95: 92.76 ms | Payload: 23 KB

![Add Listing Form](screenshots/05-add-listing.png)

### Edit Listing Form (`/listings/684afd7ade49e84702824462/edit`)

- **How it works**: Loads existing stay metadata into views/listings/edit.ejs with owner guard, pre-checked amenities, image preview, and method-override PUT /listings/:id.
- **Benchmark**: **76.4 req/s** | Avg: 104.38 ms | P95: 118.47 ms | Payload: 23.1 KB

![Edit Listing Form](screenshots/06-edit-listing.png)

### Trips Page (`/trips`)

- **How it works**: routes/booking.js loads confirmed and cancelled Booking documents (by user ID or guest cookie), displaying check-in/checkout cards, total paid with 18% GST, and cancellation.
- **Benchmark**: **94.2 req/s** | Avg: 84.69 ms | P95: 99.41 ms | Payload: 10.4 KB

![Trips Page](screenshots/07-trips.png)

### Wishlists Page (`/wishlists`)

- **How it works**: routes/user.js renders saved User.wishlist stays from MongoDB when logged in, or hydrates guest localStorage IDs dynamically via GET /listings/api/batch.
- **Benchmark**: **93.6 req/s** | Avg: 85.25 ms | P95: 99.05 ms | Payload: 10.4 KB

![Wishlists Page](screenshots/08-wishlists.png)

### Log in Page (`/login`)

- **How it works**: Split-card auth UI (views/users/login.ejs) verifying scrypt password hashes and issuing HMAC-SHA256 signed httpOnly session cookies via utils/auth.js.
- **Benchmark**: **101.1 req/s** | Avg: 78.66 ms | P95: 88.77 ms | Payload: 11.7 KB

![Log in Page](screenshots/09-login.png)

### Sign up Page (`/signup`)

- **How it works**: Creates new User accounts in MongoDB with salted crypto.scryptSync password hashing, sets session cookie, and redirects back to the user's flow.
- **Benchmark**: **99.2 req/s** | Avg: 80.32 ms | P95: 98.07 ms | Payload: 12.1 KB

![Sign up Page](screenshots/10-signup.png)

### Stylesheet (`/css/style.css`)

- **How it works**: Static Express middleware serves public/css/style.css with Wanderlust theme tokens, two-row navbar, responsive card grid, and fade transitions.
- **Benchmark**: **639.6 req/s** | Avg: 12.1 ms | P95: 16.29 ms | Payload: 14.3 KB

### Client Router (`/js/script.js`)

- **How it works**: public/js/script.js intercepts internal links/GET forms for soft navigation with top progress bar, hover prefetch cache, modal body-portaling, tax switch, and booking math.
- **Benchmark**: **606.3 req/s** | Avg: 12.73 ms | P95: 23.77 ms | Payload: 22.1 KB
