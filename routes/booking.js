const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const { bookingSchema } = require("../schema.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const { setFlash } = require("../utils/auth.js");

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

// Create booking for a listing
router.post(
  "/listings/:id/bookings",
  validateBooking,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      throw new ExpressError(404, "Listing not found");
    }

    const { checkIn, checkOut, guests, guestName, guestEmail } = req.body.booking;
    const start = new Date(checkIn);
    const end = new Date(checkOut);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setFlash(res, "error", "Check-out date must be after check-in date.");
      return res.redirect(`/listings/${id}`);
    }

    const nights = Math.round((end - start) / (1000 * 60 * 60 * 24));
    const numGuests = Number(guests);
    if (listing.maxGuests && numGuests > listing.maxGuests) {
      setFlash(res, "error", `This place allows up to ${listing.maxGuests} guests.`);
      return res.redirect(`/listings/${id}`);
    }

    // Prevent overlapping confirmed reservations
    const conflict = await Booking.findOne({
      listing: listing._id,
      status: "Confirmed",
      checkIn: { $lt: end },
      checkOut: { $gt: start },
    });
    if (conflict) {
      setFlash(res, "error", "Those dates are already reserved. Please pick different dates.");
      return res.redirect(`/listings/${id}`);
    }

    const nightlyRate = listing.price || 0;
    const base = nightlyRate * nights;
    const serviceFee = Math.round(base * 0.12);
    const taxes = Math.round(base * 0.18);
    const totalPrice = base + serviceFee + taxes;

    const booking = new Booking({
      listing: listing._id,
      user: req.user ? req.user._id : undefined,
      guestName: req.user ? req.user.username : (guestName || "").trim() || "Guest Traveler",
      guestEmail: req.user ? req.user.email : (guestEmail || "").trim(),
      checkIn: start,
      checkOut: end,
      guests: numGuests,
      nights,
      nightlyRate,
      serviceFee,
      taxes,
      totalPrice,
      status: "Confirmed",
    });

    await booking.save();

    if (!req.user) {
      const ids = getGuestBookingIds(req);
      ids.unshift(String(booking._id));
      res.cookie(GUEST_BOOKINGS_COOKIE, JSON.stringify(ids.slice(0, 20)), {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
    }

    setFlash(res, "success", `Reservation confirmed for ${nights} night${nights > 1 ? "s" : ""}!`);
    res.redirect("/trips");
  })
);

// View trips / reservations
router.get(
  "/trips",
  wrapAsync(async (req, res) => {
    let bookings = [];
    if (req.user) {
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

// Cancel a reservation
router.patch(
  "/trips/:bookingId/cancel",
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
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

    booking.status = "Cancelled";
    await booking.save();
    setFlash(res, "success", "Reservation cancelled.");
    res.redirect("/trips");
  })
);

module.exports = router;
