const fs = require("fs");
const path = require("path");
const envFiles = [".env.local", ".env"]
  .map((f) => path.join(__dirname, f))
  .filter((p) => fs.existsSync(p));
if (envFiles.length) {
  require("dotenv").config({ path: envFiles, quiet: true });
}

const express = require("express");
const app = express();
const mongoose = require("mongoose");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");

const ExpressError = require("./utils/ExpressError.js");
const { attachLocals } = require("./utils/auth.js");
const { inferCategory } = require("./utils/constants.js");
const Listing = require("./models/listing.js");
const seedData = require("./init/data.js");

const listingsRouter = require("./routes/listing.js");
const reviewsRouter = require("./routes/review.js");
const bookingsRouter = require("./routes/booking.js");
const usersRouter = require("./routes/user.js");
const discoveryRouter = require("./routes/discovery.js");
const budgetRouter = require("./routes/budget.js");
const plannerRouter = require("./routes/planner.js");
const chatRouter = require("./routes/chat.js");

const MONGO_URL =
  process.env.MONGO_URL ||
  process.env.MONGODB_URI ||
  process.env.ATLASDB_URL ||
  "mongodb://127.0.0.1:27017/wanderlust";

async function syncSeedMetadata() {
  const count = await Listing.countDocuments();
  if (count === 0) {
    await Listing.insertMany(seedData.data);
    console.log(`Seeded ${seedData.data.length} sample listings`);
    return;
  }

  // Non-destructive backfill for pre-existing listings lacking stay metadata
  const seedByTitle = new Map(seedData.data.map((item) => [item.title, item]));
  const docs = await Listing.find({});

  for (const doc of docs) {
    const match = seedByTitle.get(doc.title);
    let changed = false;
    if (match) {
      if (!doc.category || (doc.category === "Trending" && match.category !== "Trending")) {
        doc.category = match.category;
        changed = true;
      }
      if (!doc.image || !doc.image.url || doc.image.url.includes("w=800&q=60")) {
        doc.image = match.image;
        changed = true;
      }
      if (!doc.geometry || doc.geometry.lat == null) {
        doc.geometry = match.geometry;
        changed = true;
      }
      if (!doc.amenities || doc.amenities.length === 0) {
        doc.amenities = match.amenities;
        changed = true;
      }
      if (!doc.hostName) { doc.hostName = match.hostName; changed = true; }
      if (!doc.maxGuests) { doc.maxGuests = match.maxGuests; changed = true; }
      if (!doc.bedrooms) { doc.bedrooms = match.bedrooms; changed = true; }
      if (!doc.beds) { doc.beds = match.beds; changed = true; }
      if (!doc.bathrooms) { doc.bathrooms = match.bathrooms; changed = true; }
    } else if (!doc.category) {
      doc.category = inferCategory(doc);
      changed = true;
    }
    if (changed) await doc.save();
  }
}

let connectPromise = null;
let seedSynced = false;
let memoryFallbackLogged = false;
let lastDbError = null;

function hasValidMongoScheme(url) {
  return typeof url === "string" && /^mongodb(\+srv)?:\/\//i.test(url.trim());
}

async function ensureDbConnected() {
  if (mongoose.connection.readyState === 1) {
    lastDbError = null;
    return "mongodb";
  }

  const envUrl =
    process.env.MONGO_URL ||
    process.env.MONGODB_URI ||
    process.env.ATLASDB_URL ||
    "";

  if (process.env.VERCEL && !hasValidMongoScheme(envUrl)) {
    lastDbError = "MONGO_URL not configured or invalid";
    if (!memoryFallbackLogged) {
      memoryFallbackLogged = true;
      console.warn(
        "MONGO_URL not configured or invalid on Vercel; serving sample stays from in-memory fallback."
      );
    }
    return "memory";
  }

  if (!connectPromise) {
    connectPromise = mongoose
      .connect(MONGO_URL, { serverSelectionTimeoutMS: 8000 })
      .then(async () => {
        console.log("Connected to MongoDB");
        lastDbError = null;
        if (!seedSynced) {
          seedSynced = true;
          await syncSeedMetadata();
        }
        return "mongodb";
      })
      .catch((err) => {
        connectPromise = null;
        lastDbError = err && err.message ? err.message : "Connection failed";
        if (process.env.VERCEL) {
          console.warn("MongoDB unreachable on Vercel; falling back to in-memory store:", err.message);
          return "memory";
        }
        throw err;
      });
  }
  return connectPromise;
}

// Kick off initial connection in background for local server startup
if (!process.env.VERCEL) {
  ensureDbConnected().catch((err) => {
    console.log("MongoDB Connection Error:", err);
  });
}

// Setup view engine and middlewares
app.set("trust proxy", 1);
app.engine("ejs", ejsMate);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "public")));

// Healthcheck endpoint for cloud platforms & Docker
app.get("/health", async (req, res) => {
  try {
    await ensureDbConnected();
  } catch {
    // Report degraded/fallback state below
  }
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady || process.env.VERCEL ? 200 : 503).json({
    status: dbReady ? "ok" : process.env.VERCEL ? "ok" : "degraded",
    mode: dbReady ? "mongodb" : "memory-fallback",
    db: dbReady ? "connected" : "disconnected",
    ...(dbReady || !lastDbError ? {} : { dbIssue: lastDbError }),
    uptime: Math.round(process.uptime()),
  });
});

// Ensure template locals always have safe defaults even if DB middleware errors
app.use((req, res, next) => {
  res.locals.currUser = null;
  res.locals.success = null;
  res.locals.error = null;
  res.locals.wishlistIds = [];
  res.locals.dbConnected = mongoose.connection.readyState === 1;
  res.locals.currentPath = req.path || "/listings";
  res.locals.searchQuery = "";
  res.locals.activeCategory = "";
  next();
});

// Ensure MongoDB connection is ready on serverless cold starts before routes run
app.use(async (req, res, next) => {
  try {
    await ensureDbConnected();
    res.locals.dbConnected = mongoose.connection.readyState === 1;
    next();
  } catch (err) {
    next(err);
  }
});

app.use(attachLocals);

// Root route -> Listings home
app.get("/", (req, res) => {
  res.redirect("/listings");
});

app.use("/listings", listingsRouter);
app.use("/listings/:id/reviews", reviewsRouter);
app.use("/", bookingsRouter);
app.use("/", usersRouter);
app.use("/", discoveryRouter);
app.use("/", budgetRouter);
app.use("/", plannerRouter);
app.use("/", chatRouter);

app.get("/privacy", (req, res) => {
  res.render("error.ejs", {
    statusCode: 200,
    title: "Privacy Policy",
    message: "Wanderlust respects your privacy. Demo accounts, wishlists, and bookings are stored locally in your connected MongoDB instance.",
    isInfo: true,
  });
});

app.get("/terms", (req, res) => {
  res.render("error.ejs", {
    statusCode: 200,
    title: "Terms of Service",
    message: "Wanderlust is a hospitality marketplace showcase for exploring stays, posting reviews, and simulating reservations.",
    isInfo: true,
  });
});

// 404 handler
app.all("/{*path}", (req, res, next) => {
  next(new ExpressError(404, "Page Not Found"));
});

app.use((err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  const message = err.message || "Something went wrong!";
  res.status(statusCode).render("error.ejs", {
    statusCode,
    title: statusCode === 404 ? "We can't seem to find that page" : "Something went wrong",
    message,
    isInfo: false,
  });
});

const PORT = process.env.PORT || 8080;
if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`Server is listening to port ${PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await mongoose.connection.close().catch(() => {});
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

module.exports = app;
