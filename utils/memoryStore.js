const crypto = require("crypto");
const seedData = require("../init/data.js");
const { inferCategory } = require("./constants.js");

function makeObjectId(seedStr) {
  return crypto.createHash("md5").update(String(seedStr)).digest("hex").slice(0, 24);
}

function newRandomId() {
  return crypto.randomBytes(12).toString("hex");
}

function createInitialState() {
  const listings = seedData.data.map((item, idx) => ({
    _id: makeObjectId(`listing-${idx}-${item.title}`),
    title: item.title,
    description: item.description,
    image: { ...(item.image || {}) },
    price: Number(item.price || 0),
    location: item.location,
    country: item.country,
    category: item.category || inferCategory(item),
    maxGuests: item.maxGuests || 2,
    bedrooms: item.bedrooms || 1,
    beds: item.beds || 1,
    bathrooms: item.bathrooms || 1,
    amenities: Array.isArray(item.amenities) ? [...item.amenities] : ["Fast Wifi", "Kitchen", "Self check-in"],
    geometry: item.geometry ? { ...item.geometry } : undefined,
    hostName: item.hostName || "Wanderlust Host",
    owner: null,
    reviews: [],
    createdAt: new Date(Date.now() - idx * 86400000),
    updatedAt: new Date(),
  }));

  return {
    listings,
    reviews: [],
    bookings: [],
    inventory: [], // { _id, listing, date, status, booking, holdExpiresAt }
    budgets: [],
    travelPlans: [],
    users: [],
  };
}

let state = null;

function getState() {
  if (!state) {
    state = createInitialState();
  }
  return state;
}

function populateListing(item) {
  if (!item) return null;
  const s = getState();
  const reviews = (item.reviews || [])
    .map((rid) => s.reviews.find((r) => r._id === String(rid)))
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const ownerObj = item.owner
    ? s.users.find((u) => u._id === String(item.owner))
    : null;
  return {
    ...item,
    reviews,
    owner: ownerObj ? { _id: ownerObj._id, username: ownerObj.username } : null,
  };
}

function purgeExpiredHoldsMemory() {
  const s = getState();
  const now = Date.now();
  s.inventory = s.inventory.filter(
    (inv) => !(inv.status === "held" && inv.holdExpiresAt && new Date(inv.holdExpiresAt).getTime() <= now)
  );
}

function getOccupiedNightsMemory(listingId) {
  purgeExpiredHoldsMemory();
  const s = getState();
  const booked = [];
  const held = [];
  for (const inv of s.inventory) {
    if (String(inv.listing) !== String(listingId)) continue;
    if (inv.status === "booked") booked.push(inv.date);
    else if (inv.status === "held") held.push(inv.date);
  }
  return { bookedDates: booked.sort(), heldDates: held.sort() };
}

function claimNightsMemory(listingId, nights, bookingId) {
  purgeExpiredHoldsMemory();
  const s = getState();
  const conflict = s.inventory.find(
    (inv) => String(inv.listing) === String(listingId) && nights.includes(inv.date)
  );
  if (conflict) return false;

  for (const date of nights) {
    s.inventory.push({
      _id: newRandomId(),
      listing: String(listingId),
      date,
      status: "booked",
      booking: String(bookingId),
      holdExpiresAt: null,
    });
  }
  return true;
}

function releaseNightsMemory(bookingId) {
  const s = getState();
  const released = s.inventory
    .filter((inv) => String(inv.booking) === String(bookingId))
    .map((inv) => inv.date);
  s.inventory = s.inventory.filter((inv) => String(inv.booking) !== String(bookingId));
  return released;
}

module.exports = {
  getState,
  populateListing,
  newRandomId,
  getOccupiedNightsMemory,
  claimNightsMemory,
  releaseNightsMemory,
};
