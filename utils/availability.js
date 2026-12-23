const Booking = require("../models/booking.js");
const Inventory = require("../models/inventory.js");
const ExpressError = require("./ExpressError.js");
const { isMemoryMode } = require("./auth.js");
const memoryStore = require("./memoryStore.js");
const { toDateStr, getTodayStr, enumerateNights } = require("./dates.js");
const { emitAvailabilityEvent } = require("./events.js");

async function syncLegacyBookingsToInventory(listingId) {
  if (isMemoryMode()) return;
  const today = getTodayStr();
  const confirmed = await Booking.find({
    listing: listingId,
    status: "Confirmed",
  })
    .select("_id checkIn checkOut checkInStr checkOutStr")
    .lean();

  for (const b of confirmed) {
    const startStr = b.checkInStr || toDateStr(b.checkIn);
    const endStr = b.checkOutStr || toDateStr(b.checkOut);
    if (!startStr || !endStr || endStr <= today) continue;
    const nights = enumerateNights(startStr, endStr);
    if (!nights || !nights.length) continue;

    const existingCount = await Inventory.countDocuments({ booking: b._id });
    if (existingCount >= nights.length) continue;

    const docs = nights.map((date) => ({
      listing: listingId,
      date,
      status: "booked",
      booking: b._id,
    }));
    try {
      await Inventory.insertMany(docs, { ordered: false });
    } catch {
      // Ignore duplicate key errors on partial backfill
    }
  }
}

async function getListingAvailability(listingId) {
  const today = getTodayStr();
  if (isMemoryMode()) {
    const { bookedDates, heldDates } = memoryStore.getOccupiedNightsMemory(listingId);
    return {
      listingId: String(listingId),
      today,
      bookedDates: bookedDates.filter((d) => d >= today),
      heldDates: heldDates.filter((d) => d >= today),
      updatedAt: new Date().toISOString(),
    };
  }

  // Purge expired temporary holds
  await Inventory.deleteMany({
    listing: listingId,
    status: "held",
    holdExpiresAt: { $lte: new Date() },
  });

  await syncLegacyBookingsToInventory(listingId);

  const items = await Inventory.find({
    listing: listingId,
    date: { $gte: today },
  })
    .select("date status")
    .sort({ date: 1 })
    .lean();

  const bookedDates = [];
  const heldDates = [];
  for (const item of items) {
    if (item.status === "booked") bookedDates.push(item.date);
    else if (item.status === "held") heldDates.push(item.date);
  }

  return {
    listingId: String(listingId),
    today,
    bookedDates,
    heldDates,
    updatedAt: new Date().toISOString(),
  };
}

async function isRangeAvailable(listingId, checkInStr, checkOutStr) {
  const nights = enumerateNights(checkInStr, checkOutStr);
  if (!nights || !nights.length) return false;
  const avail = await getListingAvailability(listingId);
  const occupied = new Set([...avail.bookedDates, ...avail.heldDates]);
  return nights.every((n) => !occupied.has(n));
}

async function claimBookingAtomically({
  listing,
  reqUser,
  guestName,
  guestEmail,
  checkInStr,
  checkOutStr,
  guests,
  idempotencyKey,
}) {
  const today = getTodayStr();
  const startStr = toDateStr(checkInStr);
  const endStr = toDateStr(checkOutStr);

  if (!startStr || !endStr || endStr <= startStr) {
    throw new ExpressError(400, "Check-out date must be after check-in date.");
  }
  if (startStr < today) {
    throw new ExpressError(400, "Past check-in dates cannot be booked.");
  }

  const nights = enumerateNights(startStr, endStr);
  if (!nights || !nights.length) {
    throw new ExpressError(400, "Please choose a valid stay duration (1 to 60 nights).");
  }

  const numGuests = Number(guests);
  if (listing.maxGuests && numGuests > listing.maxGuests) {
    throw new ExpressError(400, `This place allows up to ${listing.maxGuests} guests.`);
  }

  const nightlyRate = Number(listing.price || 0);
  const base = nightlyRate * nights.length;
  const serviceFee = Math.round(base * 0.12);
  const taxes = Math.round(base * 0.18);
  const totalPrice = base + serviceFee + taxes;

  const [sy, sm, sd] = startStr.split("-").map(Number);
  const [ey, em, ed] = endStr.split("-").map(Number);
  const startDateObj = new Date(sy, sm - 1, sd, 12, 0, 0, 0);
  const endDateObj = new Date(ey, em - 1, ed, 12, 0, 0, 0);

  if (isMemoryMode()) {
    if (idempotencyKey) {
      const existing = memoryStore
        .getState()
        .bookings.find((b) => b.idempotencyKey && b.idempotencyKey === idempotencyKey);
      if (existing) return existing;
    }

    const bookingId = memoryStore.newRandomId();
    const claimed = memoryStore.claimNightsMemory(listing._id, nights, bookingId);
    if (!claimed) {
      throw new ExpressError(409, "Some selected nights are already reserved. Please pick available dates.");
    }

    const booking = {
      _id: bookingId,
      listing: listing._id,
      user: reqUser ? reqUser._id : undefined,
      guestName: reqUser ? reqUser.username : (guestName || "").trim() || "Guest Traveler",
      guestEmail: reqUser ? reqUser.email : (guestEmail || "").trim(),
      checkIn: startDateObj,
      checkOut: endDateObj,
      checkInStr: startStr,
      checkOutStr: endStr,
      guests: numGuests,
      nights: nights.length,
      nightlyRate,
      serviceFee,
      taxes,
      totalPrice,
      status: "Confirmed",
      idempotencyKey: idempotencyKey || undefined,
      createdAt: new Date(),
    };
    memoryStore.getState().bookings.unshift(booking);

    emitAvailabilityEvent("availability:updated", {
      listingId: String(listing._id),
      dates: nights,
      action: "booked",
    });
    emitAvailabilityEvent("booking:confirmed", {
      listingId: String(listing._id),
      bookingId: String(booking._id),
    });
    return booking;
  }

  // MongoDB mode: check idempotency first
  if (idempotencyKey) {
    const existing = await Booking.findOne({ idempotencyKey });
    if (existing) return existing;
  }

  await syncLegacyBookingsToInventory(listing._id);

  // Create booking record first, then atomically claim per-night unique Inventory docs
  const booking = new Booking({
    listing: listing._id,
    user: reqUser ? reqUser._id : undefined,
    guestName: reqUser ? reqUser.username : (guestName || "").trim() || "Guest Traveler",
    guestEmail: reqUser ? reqUser.email : (guestEmail || "").trim(),
    checkIn: startDateObj,
    checkOut: endDateObj,
    checkInStr: startStr,
    checkOutStr: endStr,
    guests: numGuests,
    nights: nights.length,
    nightlyRate,
    serviceFee,
    taxes,
    totalPrice,
    status: "Confirmed",
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });

  try {
    await booking.save();
  } catch (err) {
    if (err && err.code === 11000 && idempotencyKey) {
      const existing = await Booking.findOne({ idempotencyKey });
      if (existing) return existing;
    }
    throw err;
  }

  const invDocs = nights.map((date) => ({
    listing: listing._id,
    date,
    status: "booked",
    booking: booking._id,
  }));

  try {
    await Inventory.insertMany(invDocs, { ordered: true });
  } catch (err) {
    // Roll back any partial nights and the tentative booking on conflict
    await Inventory.deleteMany({ booking: booking._id });
    await Booking.findByIdAndDelete(booking._id);
    if (err && err.code === 11000) {
      throw new ExpressError(
        409,
        "Some selected nights were just booked by another guest. Please select available dates."
      );
    }
    throw err;
  }

  emitAvailabilityEvent("availability:updated", {
    listingId: String(listing._id),
    dates: nights,
    action: "booked",
  });
  emitAvailabilityEvent("booking:confirmed", {
    listingId: String(listing._id),
    bookingId: String(booking._id),
  });
  return booking;
}

async function cancelBookingAndRelease(booking) {
  if (isMemoryMode()) {
    booking.status = "Cancelled";
    const released = memoryStore.releaseNightsMemory(booking._id);
    emitAvailabilityEvent("availability:updated", {
      listingId: String(booking.listing),
      dates: released,
      action: "released",
    });
    emitAvailabilityEvent("booking:cancelled", {
      listingId: String(booking.listing),
      bookingId: String(booking._id),
    });
    return released;
  }

  booking.status = "Cancelled";
  await booking.save();
  const invRows = await Inventory.find({ booking: booking._id }).select("date").lean();
  const released = invRows.map((r) => r.date);
  await Inventory.deleteMany({ booking: booking._id });

  emitAvailabilityEvent("availability:updated", {
    listingId: String(booking.listing),
    dates: released,
    action: "released",
  });
  emitAvailabilityEvent("booking:cancelled", {
    listingId: String(booking.listing),
    bookingId: String(booking._id),
  });
  return released;
}

module.exports = {
  getListingAvailability,
  isRangeAvailable,
  claimBookingAtomically,
  cancelBookingAndRelease,
};
