const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const { listingSchema } = require("../schema.js");
const ExpressError = require("../utils/ExpressError.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const { CATEGORIES, AMENITIES, inferCategory } = require("../utils/constants.js");
const { setFlash } = require("../utils/auth.js");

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
  if (listing.owner && req.user && String(listing.owner) !== String(req.user._id)) {
    setFlash(res, "error", "You do not have permission to modify this listing.");
    res.redirect(`/listings/${listing._id}`);
    return false;
  }
  if (listing.owner && !req.user) {
    setFlash(res, "error", "Please log in as the host to modify this listing.");
    res.redirect(`/login?redirect=${encodeURIComponent(`/listings/${listing._id}`)}`);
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

    let listings = await Listing.find(query).populate("reviews", "rating").lean();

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
    const listings = await Listing.find({ _id: { $in: rawIds } }).populate("reviews", "rating").lean();
    res.json({ listings });
  })
);

// New listing form
router.get("/new", (req, res) => {
  res.render("listings/new.ejs", { categories: CATEGORIES, amenitiesList: AMENITIES });
});

// Create listing
router.post(
  "/",
  validateListing,
  wrapAsync(async (req, res) => {
    const payload = normalizeListingPayload(req.body.listing);
    if (!payload.hostName && req.user) {
      payload.hostName = req.user.username;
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
    const listing = await Listing.findById(id)
      .populate({ path: "reviews", options: { sort: { createdAt: -1 } } })
      .populate("owner", "username");

    if (!listing) {
      throw new ExpressError(404, "Listing not found");
    }

    const reviews = listing.reviews || [];
    const reviewCount = reviews.length;
    const avgRating = reviewCount
      ? Number((reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / reviewCount).toFixed(2))
      : null;

    const upcomingBookings = await Booking.find({
      listing: listing._id,
      status: "Confirmed",
      checkOut: { $gte: new Date() },
    })
      .select("checkIn checkOut")
      .lean();

    res.render("listings/show.ejs", {
      listing,
      avgRating,
      reviewCount,
      amenitiesMeta: AMENITIES,
      upcomingBookings,
    });
  })
);

// Edit form
router.get(
  "/:id/edit",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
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

// Update listing
router.put(
  "/:id",
  validateListing,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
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

// Delete listing
router.delete(
  "/:id",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const existing = await Listing.findById(id);
    if (!existing) {
      throw new ExpressError(404, "Listing not found");
    }
    if (!checkOwner(existing, req, res)) return;

    await Listing.findByIdAndDelete(id);
    await Booking.deleteMany({ listing: id });
    setFlash(res, "success", "Listing deleted.");
    res.redirect("/listings");
  })
);

// Toggle wishlist for logged-in user
router.post(
  "/:id/wishlist",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (!req.user) {
      return res.status(200).json({ guest: true, id });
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
