const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const { bookingSchema } = require("../schema.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const TravelPlan = require("../models/travelPlan.js");
const { setFlash, isMemoryMode, isLoggedIn, requireAuthApi } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { getTodayStr } = require("../utils/dates.js");
const { bus } = require("../utils/events.js");
const {
  getListingAvailability,
  claimBookingAtomically,
  cancelBookingAndRelease,
} = require("../utils/availability.js");

const validateBooking = (req, res, next) => {
  const { error } = bookingSchema.validate(req.body);
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  next();
};

// Live availability JSON endpoint for a listing
router.get(
  "/listings/:id/availability",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = isMemoryMode()
      ? memoryStore.getState().listings.find((l) => l._id === id)
      : await Listing.findById(id).select("_id price maxGuests").lean();

    if (!listing) {
      return res.status(404).json({ error: "Listing not found" });
    }

    const avail = await getListingAvailability(id);
    res.set("Cache-Control", "no-store");
    res.json({
      ...avail,
      nightlyRate: listing.price,
      maxGuests: listing.maxGuests || 4,
    });
  })
);

// Real-time Server-Sent Events (SSE) stream for live availability updates
router.get("/listings/:id/availability/stream", async (req, res) => {
  const { id } = req.params;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  try {
    const snapshot = await getListingAvailability(id);
    res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
  } catch {
    // Ignore initial snapshot errors
  }

  const listener = async (payload) => {
    try {
      const latest = await getListingAvailability(id);
      res.write(
        `event: availability\ndata: ${JSON.stringify({ ...latest, trigger: payload.event })}\n\n`
      );
    } catch {
      // Ignore refresh errors on disconnected stream
    }
  };

  bus.on(`listing:${id}`, listener);
  const keepAlive = setInterval(() => {
    res.write(": ping\n\n");
  }, 20000);

  req.on("close", () => {
    clearInterval(keepAlive);
    bus.off(`listing:${id}`, listener);
  });
});

// Protected API route: list authenticated user's bookings
router.get(
  "/api/bookings",
  requireAuthApi,
  wrapAsync(async (req, res) => {
    let bookings = [];
    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      bookings = mem.bookings
        .filter((b) => b.user && String(b.user) === String(req.user._id))
        .map((b) => ({
          ...b,
          listing: mem.listings.find((l) => l._id === String(b.listing)) || null,
        }))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else {
      bookings = await Booking.find({ user: req.user._id })
        .populate("listing")
        .sort({ createdAt: -1 })
        .lean();
    }
    res.json({ bookings });
  })
);

// Protected API route: create booking (authenticated user only)
router.post(
  "/api/bookings",
  requireAuthApi,
  wrapAsync(async (req, res) => {
    const { listingId, checkIn, checkOut, guests, idempotencyKey } = req.body || {};
    if (!listingId) {
      return res.status(400).json({ error: "listingId is required." });
    }
    const listing = isMemoryMode()
      ? memoryStore.getState().listings.find((l) => l._id === String(listingId))
      : await Listing.findById(listingId);
    if (!listing) {
      return res.status(404).json({ error: "Listing not found" });
    }
    const booking = await claimBookingAtomically({
      listing,
      reqUser: req.user,
      guestName: req.user.username,
      guestEmail: req.user.email,
      checkInStr: checkIn,
      checkOutStr: checkOut,
      guests: Number(guests || 1),
      idempotencyKey,
    });
    res.status(201).json({ booking });
  })
);

// Protected API route: cancel booking (authenticated owner only)
router.patch(
  "/api/bookings/:bookingId/cancel",
  requireAuthApi,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = isMemoryMode()
      ? memoryStore.getState().bookings.find((b) => b._id === bookingId)
      : await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ error: "Reservation not found" });
    }
    if (!booking.user || String(booking.user) !== String(req.user._id)) {
      return res.status(403).json({ error: "You do not have permission to cancel this reservation." });
    }
    await cancelBookingAndRelease(booking);
    res.json({ booking, cancelled: true });
  })
);

// Create booking for a listing (strictly authenticated + atomic date-wise inventory claim)
router.post(
  "/listings/:id/bookings",
  isLoggedIn,
  validateBooking,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = isMemoryMode()
      ? memoryStore.getState().listings.find((l) => l._id === id)
      : await Listing.findById(id);
    if (!listing) {
      throw new ExpressError(404, "Listing not found");
    }

    const { checkIn, checkOut, guests, idempotencyKey } = req.body.booking;

    let booking;
    try {
      booking = await claimBookingAtomically({
        listing,
        reqUser: req.user,
        guestName: req.user.username,
        guestEmail: req.user.email,
        checkInStr: checkIn,
        checkOutStr: checkOut,
        guests,
        idempotencyKey,
      });
    } catch (err) {
      if (err instanceof ExpressError && (err.statusCode === 400 || err.statusCode === 409)) {
        if (req.headers.accept && req.headers.accept.includes("application/json")) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        setFlash(res, "error", err.message);
        return res.redirect(`/listings/${id}`);
      }
      throw err;
    }

    if (req.headers.accept && req.headers.accept.includes("application/json")) {
      return res.status(201).json({ booking });
    }

    setFlash(
      res,
      "success",
      `Reservation confirmed for ${booking.nights} night${booking.nights > 1 ? "s" : ""}!`
    );
    res.redirect("/trips");
  })
);

// View trips, previous bookings, and saved travel plans (authenticated users only)
router.get(
  "/trips",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    let bookings = [];
    let savedPlans = [];

    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      bookings = mem.bookings
        .filter((b) => b.user && String(b.user) === String(req.user._id))
        .map((b) => ({
          ...b,
          listing: mem.listings.find((l) => l._id === String(b.listing)) || null,
        }))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      savedPlans = mem.travelPlans
        .filter((p) => p.user && String(p.user) === String(req.user._id))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else {
      [bookings, savedPlans] = await Promise.all([
        Booking.find({ user: req.user._id }).populate("listing").sort({ createdAt: -1 }),
        TravelPlan.find({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
      ]);
    }

    res.render("bookings/index.ejs", {
      bookings,
      savedPlans,
      todayStr: getTodayStr(),
    });
  })
);

// Cancel a reservation and release inventory nights (authenticated owner only)
router.patch(
  "/trips/:bookingId/cancel",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = isMemoryMode()
      ? memoryStore.getState().bookings.find((b) => b._id === bookingId)
      : await Booking.findById(bookingId);
    if (!booking) {
      throw new ExpressError(404, "Reservation not found");
    }

    const ownsAsUser = req.user && booking.user && String(booking.user) === String(req.user._id);
    if (!ownsAsUser) {
      if (req.headers.accept && req.headers.accept.includes("application/json")) {
        return res.status(403).json({ error: "You do not have permission to cancel this reservation." });
      }
      setFlash(res, "error", "You do not have permission to cancel this reservation.");
      return res.redirect("/trips");
    }

    await cancelBookingAndRelease(booking);
    if (req.headers.accept && req.headers.accept.includes("application/json")) {
      return res.json({ booking, cancelled: true });
    }
    setFlash(res, "success", "Reservation cancelled and dates released.");
    res.redirect("/trips");
  })
);

module.exports = router;
