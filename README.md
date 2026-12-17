# Wanderlust

Hospitality & vacation-stay web application built with Node.js, Express 5, Mongoose/MongoDB, and EJS.

## Features
- **Explore & Search**: Search by destination, villa, city, or guest count, filter by stay type/price/rating, and toggle 18% GST tax display.
- **Listing Details**: Curated high-resolution stay photography with lightbox modal, amenities, interactive Leaflet map, live booking price calculator, conflict detection, and 5-star reviews.
- **Trips & Wishlists**: Reserve stays, view upcoming/cancelled itineraries, and save favorites (persisted in MongoDB for signed-in users and `localStorage` for guests).
- **Smooth Navigation**: Client-side soft navigation with top progress bar and hover prefetching.

## Environment Variables
Copy `.env.example` to `.env`:
```env
PORT=8080
NODE_ENV=production
MONGO_URL=mongodb://127.0.0.1:27017/wanderlust
SESSION_SECRET=replace-with-a-long-random-secret
```

## Deployment

### Option 1: Docker Compose (App + MongoDB)
```bash
docker compose up -d --build
```
Check health at `http://localhost:8080/health`.

### Option 2: Render / Railway / PaaS
- A [render.yaml](render.yaml) Blueprint and [Procfile](Procfile) are included.
- Set `MONGO_URL` (e.g., MongoDB Atlas connection string) and `SESSION_SECRET`.
- Health check endpoint: `GET /health`.

### Option 3: Local Node.js
```bash
npm install
npm run seed   # optional: resets and seeds sample listings
npm start
```

## Benchmarking
Run the HTTP benchmark suite against a running server (`http://127.0.0.1:8080` by default):
```bash
npm run bench
```
Or start an isolated in-process benchmark without needing a separate server:
```bash
node scripts/benchmark.js --standalone --requests=100 --concurrency=10
```
Options: `--url=<base_url>`, `--requests=<n>`, `--concurrency=<c>`, `--standalone`, `--json`.
