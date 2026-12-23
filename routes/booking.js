const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const { bookingSchema } = require("../schema.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const { setFlash, isMemoryMode } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { bus } = require("../utils/events.js");
const {
  getListingAvailability,
  claimBookingAtomically,
  cancelBookingAndRelease,
} = require("../utils/availability.js");

const GUEST_BOOKINGS_COOKIE = "wl_guest_bookings";

function getGuestBookingIds(req) {
  try {
    const raw = req.parsedCookies?.[GUEST_BOOKINGS_COOKIE];
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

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

// Create booking for a listing (atomic date-wise inventory claim)
router.post(
  "/listings/:id/bookings",
  validateBooking,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = isMemoryMode()
      ? memoryStore.getState().listings.find((l) => l._id === id)
      : await Listing.findById(id);
    if (!listing) {
      throw new ExpressError(404, "Listing not found");
    }

    const { checkIn, checkOut, guests, guestName, guestEmail, idempotencyKey } =
      req.body.booking;

    let booking;
    try {
      booking = await claimBookingAtomically({
        listing,
        reqUser: req.user,
        guestName,
        guestEmail,
        checkInStr: checkIn,
        checkOutStr: checkOut,
        guests,
        idempotencyKey,
      });
    } catch (err) {
      if (err instanceof ExpressError && (err.statusCode === 400 || err.statusCode === 409)) {
        setFlash(res, "error", err.message);
        return res.redirect(`/listings/${id}`);
      }
      throw err;
    }

    if (!req.user) {
      const ids = getGuestBookingIds(req);
      if (!ids.includes(String(booking._id))) {
        ids.unshift(String(booking._id));
      }
      res.cookie(GUEST_BOOKINGS_COOKIE, JSON.stringify(ids.slice(0, 20)), {
        httpOnly: true,
        sameSite: "lax",
        secure: Boolean(process.env.VERCEL),
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
    }

    setFlash(
      res,
      "success",
      `Reservation confirmed for ${booking.nights} night${booking.nights > 1 ? "s" : ""}!`
    );
    res.redirect("/trips");
  })
);

// View trips / reservations
router.get(
  "/trips",
  wrapAsync(async (req, res) => {
    let bookings = [];
    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      const ids = getGuestBookingIds(req);
      bookings = mem.bookings
        .filter((b) => (req.user ? String(b.user) === String(req.user._id) : ids.includes(String(b._id))))
        .map((b) => ({
          ...b,
          listing: mem.listings.find((l) => l._id === String(b.listing)) || null,
        }))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else if (req.user) {
      bookings = await Booking.find({ user: req.user._id })
        .populate("listing")
        .sort({ createdAt: -1 });
    } else {
      const ids = getGuestBookingIds(req).filter((s) => /^[a-fA-F0-9]{24}$/.test(s));
      if (ids.length) {
        bookings = await Booking.find({ _id: { $in: ids } })
          .populate("listing")
          .sort({ createdAt: -1 });
      }
    }
    res.render("bookings/index.ejs", { bookings });
  })
);

// Cancel a reservation and release inventory nights
router.patch(
  "/trips/:bookingId/cancel",
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = isMemoryMode()
      ? memoryStore.getState().bookings.find((b) => b._id === bookingId)
      : await Booking.findById(bookingId);
    if (!booking) {
      throw new ExpressError(404, "Reservation not found");
    }

    const guestIds = getGuestBookingIds(req);
    const ownsAsUser = req.user && booking.user && String(booking.user) === String(req.user._id);
    const ownsAsGuest = guestIds.includes(String(booking._id));

    if (!ownsAsUser && !ownsAsGuest) {
      setFlash(res, "error", "You do not have permission to cancel this reservation.");
      return res.redirect("/trips");
    }

    await cancelBookingAndRelease(booking);
    setFlash(res, "success", "Reservation cancelled and dates released.");
    res.redirect("/trips");
  })
);

module.exports = router;
