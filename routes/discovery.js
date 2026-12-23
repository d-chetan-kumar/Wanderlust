const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const { isMemoryMode } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { resolveCoordinates, fetchNearbyPlaces } = require("../utils/places.js");

router.get(
  "/listings/:id/nearby",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = isMemoryMode()
      ? memoryStore.getState().listings.find((l) => l._id === id)
      : await Listing.findById(id).select("title location country geometry").lean();

    if (!listing) {
      return res.status(404).json({ error: "Listing not found" });
    }

    const center = await resolveCoordinates(listing);
    if (!center) {
      return res.json({
        listingId: id,
        center: null,
        places: [],
        source: "OpenStreetMap Overpass API",
        unavailable: true,
      });
    }

    const nearby = await fetchNearbyPlaces(center.lat, center.lng, 3500);
    res.json({
      listingId: id,
      center,
      ...nearby,
    });
  })
);

module.exports = router;
