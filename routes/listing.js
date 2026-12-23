const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const { listingSchema } = require("../schema.js");
const ExpressError = require("../utils/ExpressError.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const Inventory = require("../models/inventory.js");
const { CATEGORIES, AMENITIES, inferCategory } = require("../utils/constants.js");
const { setFlash, isMemoryMode, isLoggedIn, requireAuthApi } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { getListingAvailability } = require("../utils/availability.js");

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeListingPayload(bodyListing = {}) {
  const payload = { ...bodyListing };
  if (typeof payload.amenities === "string") {
    payload.amenities = [payload.amenities];
  } else if (!Array.isArray(payload.amenities)) {
    payload.amenities = [];
  }
  return payload;
}

const validateListing = (req, res, next) => {
  const { error } = listingSchema.validate(req.body);
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  next();
};

function checkOwner(listing, req, res) {
  if (!req.user) {
    if (req.headers.accept && req.headers.accept.includes("application/json")) {
      res.status(401).json({ error: "Authentication required." });
      return false;
    }
    setFlash(res, "error", "Please log in as the host to modify this listing.");
    res.redirect(`/login?redirect=${encodeURIComponent(`/listings/${listing._id}`)}`);
    return false;
  }
  if (listing.owner && String(listing.owner) !== String(req.user._id)) {
    if (req.headers.accept && req.headers.accept.includes("application/json")) {
      res.status(403).json({ error: "You do not have permission to modify this listing." });
      return false;
    }
    setFlash(res, "error", "You do not have permission to modify this listing.");
    res.redirect(`/listings/${listing._id}`);
    return false;
  }
  return true;
}

// Index Route with search, category, price, guests & sorting
router.get(
  "/",
  wrapAsync(async (req, res) => {
    const {
      q = "",
      category = "",
      minPrice = "",
      maxPrice = "",
      guests = "",
      sort = "featured",
    } = req.query;

    const query = {};
    const trimmedQ = q.trim();
    if (trimmedQ) {
      const regex = new RegExp(escapeRegex(trimmedQ), "i");
      query.$or = [
        { title: regex },
        { location: regex },
        { country: regex },
        { description: regex },
        { category: regex },
      ];
    }

    if (minPrice !== "" && !Number.isNaN(Number(minPrice))) {
      query.price = { ...(query.price || {}), $gte: Number(minPrice) };
    }
    if (maxPrice !== "" && !Number.isNaN(Number(maxPrice))) {
      query.price = { ...(query.price || {}), $lte: Number(maxPrice) };
    }
    if (guests !== "" && !Number.isNaN(Number(guests)) && Number(guests) > 1) {
      query.$and = [
        ...(query.$and || []),
        { $or: [{ maxGuests: { $gte: Number(guests) } }, { maxGuests: { $exists: false } }] },
      ];
    }

    let listings = [];
    if (isMemoryMode()) {
      const memState = memoryStore.getState();
      const regex = trimmedQ ? new RegExp(escapeRegex(trimmedQ), "i") : null;
      const minP = minPrice !== "" && !Number.isNaN(Number(minPrice)) ? Number(minPrice) : null;
      const maxP = maxPrice !== "" && !Number.isNaN(Number(maxPrice)) ? Number(maxPrice) : null;
      const minG = guests !== "" && !Number.isNaN(Number(guests)) && Number(guests) > 1 ? Number(guests) : null;

      listings = memState.listings
        .map((item) => memoryStore.populateListing(item))
        .filter((item) => {
          if (regex) {
            const match =
              regex.test(item.title || "") ||
              regex.test(item.location || "") ||
              regex.test(item.country || "") ||
              regex.test(item.description || "") ||
              regex.test(item.category || "");
            if (!match) return false;
          }
          if (minP !== null && Number(item.price || 0) < minP) return false;
          if (maxP !== null && Number(item.price || 0) > maxP) return false;
          if (minG !== null && Number(item.maxGuests || 2) < minG) return false;
          return true;
        });
    } else {
      listings = await Listing.find(query).populate("reviews", "rating").lean();
    }

    // Ensure every listing has a category & computed rating metadata
    listings = listings.map((item) => {
      const resolvedCategory = item.category || inferCategory(item);
      const reviews = item.reviews || [];
      const reviewCount = reviews.length;
      const avgRating = reviewCount
        ? Number((reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / reviewCount).toFixed(2))
        : null;
      return {
        ...item,
        category: resolvedCategory,
        reviewCount,
        avgRating,
      };
    });

    if (category && category !== "All") {
      listings = listings.filter((item) => item.category === category);
    }

    if (sort === "price_asc") {
      listings.sort((a, b) => (a.price || 0) - (b.price || 0));
    } else if (sort === "price_desc") {
      listings.sort((a, b) => (b.price || 0) - (a.price || 0));
    } else if (sort === "rating_desc") {
      listings.sort((a, b) => (b.avgRating || 0) - (a.avgRating || 0));
    } else if (sort === "newest") {
      listings.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }

    res.render("listings/index.ejs", {
      allListings: listings,
      categories: CATEGORIES,
      filters: { q: trimmedQ, category, minPrice, maxPrice, guests, sort },
    });
  })
);

// Batch lookup for guest wishlists stored in localStorage
router.get(
  "/api/batch",
  wrapAsync(async (req, res) => {
    const rawIds = String(req.query.ids || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[a-fA-F0-9]{24}$/.test(s));
    if (!rawIds.length) {
      return res.json({ listings: [] });
    }
    const listings = isMemoryMode()
      ? memoryStore
          .getState()
          .listings.filter((l) => rawIds.includes(String(l._id)))
          .map((l) => memoryStore.populateListing(l))
      : await Listing.find({ _id: { $in: rawIds } }).populate("reviews", "rating").lean();
    res.json({ listings });
  })
);

// New listing form
router.get("/new", (req, res) => {
  res.render("listings/new.ejs", { categories: CATEGORIES, amenitiesList: AMENITIES });
});

// Create listing (authenticated users only)
router.post(
  "/",
  isLoggedIn,
  validateListing,
  wrapAsync(async (req, res) => {
    const payload = normalizeListingPayload(req.body.listing);
    if (!payload.hostName && req.user) {
      payload.hostName = req.user.username;
    }
    if (isMemoryMode()) {
      const defaultImg =
        "https://images.unsplash.com/photo-1625505826533-5c80aca7d157?auto=format&fit=crop&w=1200&q=80";
      const created = {
        _id: memoryStore.newRandomId(),
        title: payload.title,
        description: payload.description,
        image: {
          filename: "listingimage",
          url: payload.image?.url || defaultImg,
        },
        price: Number(payload.price || 0),
        location: payload.location,
        country: payload.country,
        category: payload.category || inferCategory(payload),
        maxGuests: Number(payload.maxGuests || 2),
        bedrooms: Number(payload.bedrooms ?? 1),
        beds: Number(payload.beds || 1),
        bathrooms: Number(payload.bathrooms || 1),
        amenities: payload.amenities?.length ? payload.amenities : ["Fast Wifi", "Kitchen", "Self check-in"],
        hostName: payload.hostName || "Wanderlust Host",
        owner: req.user ? req.user._id : null,
        reviews: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.getState().listings.unshift(created);
      setFlash(res, "success", "Your listing is now live on Wanderlust!");
      return res.redirect(`/listings/${created._id}`);
    }
    const newListing = new Listing(payload);
    if (req.user) {
      newListing.owner = req.user._id;
    }
    await newListing.save();
    setFlash(res, "success", "Your listing is now live on Wanderlust!");
    res.redirect(`/listings/${newListing._id}`);
  })
);

// Show listing
router.get(
  "/:id",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    let listing = null;
    let upcomingBookings = [];
    if (isMemoryMode()) {
      const raw = memoryStore.getState().listings.find((l) => l._id === id);
      if (!raw) throw new ExpressError(404, "Listing not found");
      listing = memoryStore.populateListing(raw);
      const now = new Date();
      upcomingBookings = memoryStore
        .getState()
        .bookings.filter((b) => String(b.listing) === id && b.status === "Confirmed" && new Date(b.checkOut) >= now)
        .map((b) => ({ checkIn: b.checkIn, checkOut: b.checkOut }));
    } else {
      listing = await Listing.findById(id)
        .populate({ path: "reviews", options: { sort: { createdAt: -1 } } })
        .populate("owner", "username");

      if (!listing) {
        throw new ExpressError(404, "Listing not found");
      }

      upcomingBookings = await Booking.find({
        listing: listing._id,
        status: "Confirmed",
        checkOut: { $gte: new Date() },
      })
        .select("checkIn checkOut")
        .lean();
    }

    const availability = await getListingAvailability(listing._id);
    const reviews = listing.reviews || [];
    const reviewCount = reviews.length;
    const avgRating = reviewCount
      ? Number((reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / reviewCount).toFixed(2))
      : null;

    res.render("listings/show.ejs", {
      listing,
      avgRating,
      reviewCount,
      amenitiesMeta: AMENITIES,
      upcomingBookings,
      availability,
    });
  })
);

// Edit form
router.get(
  "/:id/edit",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = isMemoryMode()
      ? memoryStore.getState().listings.find((l) => l._id === id)
      : await Listing.findById(id);
    if (!listing) {
      throw new ExpressError(404, "Listing not found");
    }
    if (!checkOwner(listing, req, res)) return;
    res.render("listings/edit.ejs", {
      listing,
      categories: CATEGORIES,
      amenitiesList: AMENITIES,
    });
  })
);

// Update listing (authenticated owner only)
router.put(
  "/:id",
  isLoggedIn,
  validateListing,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (isMemoryMode()) {
      const idx = memoryStore.getState().listings.findIndex((l) => l._id === id);
      if (idx === -1) throw new ExpressError(404, "Listing not found");
      const existing = memoryStore.getState().listings[idx];
      if (!checkOwner(existing, req, res)) return;
      const payload = normalizeListingPayload(req.body.listing);
      memoryStore.getState().listings[idx] = {
        ...existing,
        ...payload,
        price: Number(payload.price ?? existing.price),
        maxGuests: Number(payload.maxGuests ?? existing.maxGuests),
        bedrooms: Number(payload.bedrooms ?? existing.bedrooms),
        beds: Number(payload.beds ?? existing.beds),
        bathrooms: Number(payload.bathrooms ?? existing.bathrooms),
        image: {
          filename: existing.image?.filename || "listingimage",
          url: payload.image?.url || existing.image?.url,
        },
        updatedAt: new Date(),
      };
      setFlash(res, "success", "Listing updated successfully!");
      return res.redirect(`/listings/${id}`);
    }

    const existing = await Listing.findById(id);
    if (!existing) {
      throw new ExpressError(404, "Listing not found");
    }
    if (!checkOwner(existing, req, res)) return;

    const payload = normalizeListingPayload(req.body.listing);
    await Listing.findByIdAndUpdate(id, payload, { new: true, runValidators: true });
    setFlash(res, "success", "Listing updated successfully!");
    res.redirect(`/listings/${id}`);
  })
);

// Delete listing (authenticated owner only)
router.delete(
  "/:id",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      const idx = mem.listings.findIndex((l) => l._id === id);
      if (idx === -1) throw new ExpressError(404, "Listing not found");
      if (!checkOwner(mem.listings[idx], req, res)) return;
      mem.listings.splice(idx, 1);
      mem.bookings = mem.bookings.filter((b) => String(b.listing) !== id);
      setFlash(res, "success", "Listing deleted.");
      return res.redirect("/listings");
    }
    const existing = await Listing.findById(id);
    if (!existing) {
      throw new ExpressError(404, "Listing not found");
    }
    if (!checkOwner(existing, req, res)) return;

    await Listing.findByIdAndDelete(id);
    await Booking.deleteMany({ listing: id });
    await Inventory.deleteMany({ listing: id });
    setFlash(res, "success", "Listing deleted.");
    res.redirect("/listings");
  })
);

// Toggle wishlist for logged-in user (protected API route)
router.post(
  "/:id/wishlist",
  requireAuthApi,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (isMemoryMode()) {
      const listing = memoryStore.getState().listings.find((l) => l._id === id);
      if (!listing) return res.status(404).json({ error: "Listing not found" });
      const idx = req.user.wishlist.findIndex((item) => String(item) === id);
      let wishlisted = false;
      if (idx === -1) {
        req.user.wishlist.push(id);
        wishlisted = true;
      } else {
        req.user.wishlist.splice(idx, 1);
      }
      return res.json({ wishlisted, count: req.user.wishlist.length });
    }
    const listing = await Listing.findById(id).select("_id");
    if (!listing) {
      return res.status(404).json({ error: "Listing not found" });
    }
    const idx = req.user.wishlist.findIndex((item) => String(item) === id);
    let wishlisted = false;
    if (idx === -1) {
      req.user.wishlist.push(listing._id);
      wishlisted = true;
    } else {
      req.user.wishlist.splice(idx, 1);
      wishlisted = false;
    }
    await req.user.save();
    res.json({ wishlisted, count: req.user.wishlist.length });
  })
);

module.exports = router;
