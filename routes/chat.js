const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const TravelPlan = require("../models/travelPlan.js");
const { isMemoryMode } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { getTodayStr, toDateStr } = require("../utils/dates.js");
const { isRangeAvailable } = require("../utils/availability.js");
const {
  geocodeLocation,
  resolveCoordinates,
  fetchNearbyPlaces,
  fetchWeatherForecast,
} = require("../utils/places.js");
const {
  normalizePreferences,
  filterPlacesByPreferences,
  rankPlacesByMatch,
} = require("../utils/itinerary.js");
const { hasGroqKey, getGroqModel, runTravelChat } = require("../utils/groq.js");

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getAllListingsSnapshot() {
  if (isMemoryMode()) {
    return Promise.resolve(memoryStore.getState().listings);
  }
  return Listing.find({}).select("title location country price maxGuests geometry image category").lean();
}

function inferDestinationFromMessage(message = "", allListings = []) {
  const lower = message.toLowerCase();
  const seenLocations = new Set();
  for (const l of allListings) {
    for (const field of [l.location, l.country]) {
      const val = String(field || "").trim();
      if (val && !seenLocations.has(val.toLowerCase())) {
        seenLocations.add(val.toLowerCase());
        if (lower.includes(val.toLowerCase())) {
          return val;
        }
      }
    }
  }

  // Fallback patterns: "in <Place>", "to <Place>", "about <Place>", "visit <Place>"
  const match = message.match(/\b(?:in|to|for|about|visit|around)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)/);
  if (match && match[1]) {
    const candidate = match[1].trim();
    if (!/^(Day|Trip|Budget|Weather|Hotels|Places|Nightlife|Itinerary)$/i.test(candidate)) {
      return candidate;
    }
  }
  return "";
}

function inferInterestsFromMessage(message = "", explicit = []) {
  const collected = Array.isArray(explicit) ? [...explicit] : explicit ? [explicit] : [];
  const lower = message.toLowerCase();
  if (/trek|hike|adventure|climb|water sport|kayak/.test(lower)) collected.push("adventure");
  if (/hist|monument|museum|fort|palace|heritage|ruins/.test(lower)) collected.push("historical");
  if (/beach|nature|lake|park|garden|island|sunset|coast/.test(lower)) collected.push("beaches");
  if (/shop|market|mall|nightlife|bar|club|pub/.test(lower)) collected.push("shopping");
  if (/food|restaurant|cafe|eat|cuisine|cultur/.test(lower)) collected.push("food");
  if (/temple|church|mosque|shrine|spiritual|religious/.test(lower)) collected.push("spiritual");
  return collected;
}

function applyItineraryAction(plan, action) {
  if (!plan || !action || !Array.isArray(plan.days) || plan.days.length === 0) {
    return null;
  }

  if (action.type === "add_item" && action.title) {
    const dIdx = Math.max(0, Math.min(plan.days.length - 1, Number(action.dayNumber || 1) - 1));
    plan.days[dIdx].items.push({
      time: action.time || "16:30",
      duration: "2 hours",
      title: String(action.title).trim(),
      category: action.category || "Activity",
      location: plan.destination,
      notes: action.notes || "Added via AI Travel Concierge",
      status: "Suggested",
      matchScore: 90,
      matchedInterests: [],
    });
    return `Added "${action.title}" to Day ${dIdx + 1}.`;
  }

  if (action.type === "remove_item" && action.titleMatch) {
    const needle = String(action.titleMatch).toLowerCase();
    const targetDays =
      action.dayNumber != null
        ? [Math.max(0, Math.min(plan.days.length - 1, Number(action.dayNumber) - 1))]
        : plan.days.map((_, idx) => idx);

    let removedCount = 0;
    for (const dIdx of targetDays) {
      const before = plan.days[dIdx].items.length;
      plan.days[dIdx].items = plan.days[dIdx].items.filter(
        (item) => !String(item.title || "").toLowerCase().includes(needle)
      );
      removedCount += before - plan.days[dIdx].items.length;
    }
    if (removedCount > 0) {
      return `Removed ${removedCount} matching stop(s) ("${action.titleMatch}").`;
    }
  }

  return null;
}

router.get("/api/chat/status", (req, res) => {
  res.json({
    provider: hasGroqKey() ? "groq" : "grounded-travel-assistant",
    model: hasGroqKey() ? getGroqModel() : "live-travel-apis",
    groqConfigured: hasGroqKey(),
    authenticated: Boolean(req.user),
  });
});

router.post(
  "/api/chat",
  wrapAsync(async (req, res) => {
    const {
      message = "",
      history = [],
      destination: rawDest = "",
      interests: rawInterests = [],
      guests = 2,
      nights = 3,
      budget = 25000,
      planId = null,
      listingId = null,
    } = req.body || {};

    const trimmedMsg = String(message || "").trim();
    if (!trimmedMsg) {
      return res.status(400).json({ error: "Please enter a travel question." });
    }

    // Load user's saved plan only if authenticated & owner
    let activePlan = null;
    if (planId) {
      if (!req.user) {
        return res.status(401).json({
          error: "Please log in to view or modify your saved itinerary.",
          requiresAuth: true,
          loginUrl: "/login?redirect=/planner",
        });
      }
      activePlan = isMemoryMode()
        ? memoryStore.getState().travelPlans.find((p) => p._id === String(planId))
        : await TravelPlan.findById(planId);
      if (!activePlan || String(activePlan.user) !== String(req.user._id)) {
        return res.status(403).json({ error: "You do not have permission to access this itinerary." });
      }
    }

    const allListings = await getAllListingsSnapshot();

    // Determine target destination & listing
    let focusedListing = null;
    if (listingId) {
      focusedListing = allListings.find((l) => String(l._id) === String(listingId)) || null;
    }

    let destination =
      String(rawDest || "").trim() ||
      (activePlan ? activePlan.destination : "") ||
      (focusedListing ? focusedListing.location : "") ||
      inferDestinationFromMessage(trimmedMsg, allListings);

    const numNights = Math.max(1, Math.min(14, Number(nights || (activePlan?.days?.length || 3))));
    const numGuests = Math.max(1, Number(guests || activePlan?.guests || 2));

    // Check real stays & live date availability
    const dIn = new Date();
    dIn.setDate(dIn.getDate() + 2);
    const dOut = new Date();
    dOut.setDate(dOut.getDate() + 2 + numNights);
    const checkIn = activePlan ? activePlan.checkIn : toDateStr(dIn);
    const checkOut = activePlan ? activePlan.checkOut : toDateStr(dOut);

    let stays = [];
    if (destination) {
      const rx = new RegExp(escapeRegex(destination), "i");
      const matches = allListings.filter(
        (l) =>
          (rx.test(l.location || "") || rx.test(l.country || "") || rx.test(l.title || "")) &&
          Number(l.maxGuests || 2) >= numGuests
      );
      for (const s of matches.slice(0, 8)) {
        const ok = await isRangeAvailable(s._id, checkIn, checkOut);
        if (ok) stays.push(s);
      }
    } else if (focusedListing) {
      stays = [focusedListing];
    }

    // Resolve coordinates, fetch OSM places & filter/rank by interests, plus live weather
    const inferredInterests = inferInterestsFromMessage(
      trimmedMsg,
      rawInterests.length ? rawInterests : activePlan?.vibes || []
    );
    const prefs = normalizePreferences({
      destination: destination || "Explore",
      interests: inferredInterests,
      budget: Number(budget || activePlan?.budget || 25000),
      nightsCount: numNights,
      guests: numGuests,
      maxDistanceKm: activePlan?.maxDistanceKm || 8,
    });

    let center = null;
    if (focusedListing) center = await resolveCoordinates(focusedListing);
    else if (stays[0]) center = await resolveCoordinates(stays[0]);
    else if (destination) center = await geocodeLocation(destination);

    let places = [];
    let weather = null;
    if (center) {
      const [nearbyRes, forecast] = await Promise.all([
        fetchNearbyPlaces(center.lat, center.lng, prefs.maxDistanceMeters),
        fetchWeatherForecast(center.lat, center.lng),
      ]);
      weather = forecast;
      const rawPlaces = nearbyRes.places || [];
      const filtered = inferredInterests.length ? filterPlacesByPreferences(rawPlaces, prefs) : rawPlaces;
      places = rankPlacesByMatch(filtered.length ? filtered : rawPlaces.slice(0, 12), prefs);
    }

    // Compute grounded estimated trip expenses
    const avgNightly = stays.length
      ? Math.round(stays.slice(0, 3).reduce((sum, s) => sum + Number(s.price || 0), 0) / Math.min(3, stays.length))
      : focusedListing
      ? Number(focusedListing.price || 4500)
      : 4500;
    const baseStay = avgNightly * numNights;
    const serviceFee = Math.round(baseStay * 0.12);
    const taxes = Math.round(baseStay * 0.18);
    const stayTotal = baseStay + serviceFee + taxes;
    const foodEstimate = numNights * numGuests * 900;
    const transportEstimate = numNights * 750;
    const activitiesEstimate = numNights * numGuests * 650;
    const estimatedTotal = stayTotal + foodEstimate + transportEstimate + activitiesEstimate;

    const expensesEstimate = {
      nights: numNights,
      guests: numGuests,
      avgNightly,
      stayTotal,
      foodEstimate,
      transportEstimate,
      activitiesEstimate,
      estimatedTotal,
    };

    const result = await runTravelChat({
      message: trimmedMsg,
      history,
      context: {
        authenticated: Boolean(req.user),
        destination,
        interests: prefs.interestLabels,
        stays,
        places,
        weather,
        expensesEstimate,
        activePlan,
      },
    });

    let itineraryUpdated = false;
    let actionSummary = null;
    let requiresAuthForSave = false;

    if (result.itineraryAction) {
      if (!req.user || !activePlan) {
        requiresAuthForSave = true;
      } else {
        actionSummary = applyItineraryAction(activePlan, result.itineraryAction);
        if (actionSummary) {
          itineraryUpdated = true;
          activePlan.messages.push({ role: "user", text: trimmedMsg, createdAt: new Date() });
          activePlan.messages.push({ role: "assistant", text: result.reply, createdAt: new Date() });
          if (!isMemoryMode()) await activePlan.save();
        }
      }
    } else if (activePlan && req.user) {
      activePlan.messages.push({ role: "user", text: trimmedMsg, createdAt: new Date() });
      activePlan.messages.push({ role: "assistant", text: result.reply, createdAt: new Date() });
      if (!isMemoryMode()) await activePlan.save();
    }

    res.json({
      reply: result.reply,
      provider: result.provider,
      model: result.model,
      destination: destination || null,
      weather,
      stays: stays.slice(0, 3).map((s) => ({
        _id: s._id,
        title: s.title,
        location: s.location,
        country: s.country,
        price: s.price,
      })),
      places: places.slice(0, 5).map((p) => ({
        name: p.name,
        category: p.category,
        kind: p.kind,
        distanceLabel: p.distanceLabel,
        matchScore: p.matchScore,
      })),
      expensesEstimate,
      itineraryUpdated,
      actionSummary,
      updatedPlan: itineraryUpdated ? { _id: activePlan._id, days: activePlan.days } : null,
      requiresAuthForSave,
      todayStr: getTodayStr(),
    });
  })
);

module.exports = router;
module.exports.applyItineraryAction = applyItineraryAction;
