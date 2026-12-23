const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const Listing = require("../models/listing.js");
const TravelPlan = require("../models/travelPlan.js");
const { setFlash, isMemoryMode, isLoggedIn, requireAuthApi } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { toDateStr, getTodayStr, enumerateNights } = require("../utils/dates.js");
const { isRangeAvailable } = require("../utils/availability.js");
const {
  geocodeLocation,
  resolveCoordinates,
  fetchNearbyPlaces,
  fetchWeatherForecast,
} = require("../utils/places.js");
const {
  INTEREST_OPTIONS,
  generatePersonalizedItinerary,
  filterPlacesByPreferences,
  rankPlacesByMatch,
  normalizePreferences,
} = require("../utils/itinerary.js");
const {
  hasGroqKey,
  getGroqModel,
  enhanceItinerarySummaryWithGroq,
  runTravelChat,
} = require("../utils/groq.js");
const { applyItineraryAction } = require("./chat.js");

function ownsPlan(plan, req) {
  if (!plan || !req.user) return false;
  return Boolean(plan.user && String(plan.user) === String(req.user._id));
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findAvailableListingsForTrip({ destination, checkIn, checkOut, guests, budget, nightsCount }) {
  const regex = new RegExp(escapeRegex(destination), "i");
  const maxNightly = budget > 0 && nightsCount > 0 ? Math.round((budget * 0.7) / nightsCount) : null;

  let candidates = isMemoryMode()
    ? memoryStore
        .getState()
        .listings.filter(
          (l) =>
            (regex.test(l.location || "") || regex.test(l.country || "") || regex.test(l.title || "")) &&
            Number(l.maxGuests || 2) >= guests
        )
    : await Listing.find({
        $or: [{ location: regex }, { country: regex }, { title: regex }],
        $and: [{ $or: [{ maxGuests: { $gte: guests } }, { maxGuests: { $exists: false } }] }],
      }).lean();

  const available = [];
  for (const item of candidates) {
    const ok = await isRangeAvailable(item._id, checkIn, checkOut);
    if (ok) {
      available.push({
        ...item,
        withinBudget: maxNightly ? Number(item.price || 0) <= maxNightly : true,
      });
    }
  }

  available.sort((a, b) => {
    if (a.withinBudget !== b.withinBudget) return a.withinBudget ? -1 : 1;
    return Number(a.price || 0) - Number(b.price || 0);
  });
  return available.slice(0, 6);
}

// Protected API endpoint: list user's saved travel plans
router.get(
  "/api/planner/plans",
  requireAuthApi,
  wrapAsync(async (req, res) => {
    const plans = isMemoryMode()
      ? memoryStore
          .getState()
          .travelPlans.filter((p) => ownsPlan(p, req))
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      : await TravelPlan.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
    res.json({ plans });
  })
);

// Planner Workspace
router.get(
  "/planner",
  wrapAsync(async (req, res) => {
    const { planId } = req.query;
    const today = new Date();
    const dIn = new Date(today);
    dIn.setDate(today.getDate() + 2);
    const dOut = new Date(today);
    dOut.setDate(today.getDate() + 5);

    let plans = [];
    if (req.user) {
      if (isMemoryMode()) {
        plans = memoryStore
          .getState()
          .travelPlans.filter((p) => ownsPlan(p, req))
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      } else {
        plans = await TravelPlan.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
      }
    }

    const activePlan = planId ? plans.find((p) => String(p._id) === String(planId)) : plans[0] || null;
    let recommendedStays = [];
    if (activePlan) {
      recommendedStays = await findAvailableListingsForTrip({
        destination: activePlan.destination,
        checkIn: activePlan.checkIn,
        checkOut: activePlan.checkOut,
        guests: activePlan.guests || 2,
        budget: activePlan.budget || 20000,
        nightsCount: Math.max(1, (activePlan.days || []).length),
      });
    }

    res.render("planner/index.ejs", {
      plans,
      activePlan,
      recommendedStays,
      interestOptions: INTEREST_OPTIONS,
      defaults: {
        checkIn: toDateStr(dIn),
        checkOut: toDateStr(dOut),
      },
      hasAiKey: hasGroqKey(),
      aiModel: hasGroqKey() ? getGroqModel() : "OSM + Ranking Pipeline",
    });
  })
);

// Generate & Save Personalized Itinerary (authenticated users only)
router.post(
  "/planner/generate",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const {
      destination,
      checkIn,
      checkOut,
      guests = 2,
      budget = 25000,
      pace = "Moderate",
      maxDistanceKm = 8,
      preferredActivities = "",
    } = req.body;

    let rawVibes = req.body.interests || req.body.vibes;
    if (typeof rawVibes === "string") rawVibes = [rawVibes];

    const dest = (destination || "").trim();
    const today = getTodayStr();
    const nights = enumerateNights(checkIn, checkOut, 14);
    if (!dest || !nights || !nights.length || toDateStr(checkIn) < today) {
      setFlash(res, "error", "Enter a destination and valid future check-in/check-out dates (max 14 nights).");
      return res.redirect("/planner");
    }

    const numGuests = Math.max(1, Number(guests || 2));
    const numBudget = Math.max(0, Number(budget || 25000));
    const distKm = Math.max(1, Math.min(25, Number(maxDistanceKm || 8)));

    const stays = await findAvailableListingsForTrip({
      destination: dest,
      checkIn: toDateStr(checkIn),
      checkOut: toDateStr(checkOut),
      guests: numGuests,
      budget: numBudget,
      nightsCount: nights.length,
    });

    let center = stays[0] ? await resolveCoordinates(stays[0]) : null;
    if (!center) center = await geocodeLocation(dest);

    const personalized = await generatePersonalizedItinerary({
      destination: dest,
      nights,
      guests: numGuests,
      budget: numBudget,
      pace,
      interests: rawVibes,
      maxDistanceKm: distKm,
      preferredActivities,
      stays,
      center,
    });

    const groqPolish = await enhanceItinerarySummaryWithGroq({
      destination: dest,
      days: personalized.days,
      stays,
      weather: personalized.weather,
      prefs: personalized.prefs,
    });

    if (groqPolish && groqPolish.dayThemes.length) {
      personalized.days.forEach((d, idx) => {
        if (groqPolish.dayThemes[idx]) {
          d.theme = groqPolish.dayThemes[idx];
        }
      });
    }

    const source = groqPolish ? groqPolish.source : "personalized-osm-pipeline";
    const { pipelineStats, prefs } = personalized;
    const summary =
      (groqPolish && groqPolish.summary) ||
      `Personalized ${nights.length}-night itinerary for ${dest} focused on ${prefs.interestLabels.join(", ")}: filtered ${pipelineStats.fetchedCount} OSM/Wikipedia places down to ${pipelineStats.filteredCount} matching stops within ${pipelineStats.maxDistanceKm} km and optimized into a ${pipelineStats.totalRouteKm} km route.`;

    const initialMessages = [
      {
        role: "user",
        text: `Plan a ${nights.length}-night ${prefs.pace.toLowerCase()} trip to ${dest} focused on ${prefs.interestLabels.join(", ")} (within ${distKm} km, budget ₹${numBudget.toLocaleString("en-IN")}).`,
        createdAt: new Date(),
      },
      {
        role: "assistant",
        text: summary,
        createdAt: new Date(),
      },
    ];

    const payload = {
      user: req.user._id,
      destination: dest,
      checkIn: toDateStr(checkIn),
      checkOut: toDateStr(checkOut),
      guests: numGuests,
      budget: numBudget,
      vibes: prefs.interestLabels,
      maxDistanceKm: distKm,
      preferredActivities: prefs.preferredActivities,
      pace: prefs.pace,
      source,
      summary,
      pipelineStats,
      days: personalized.days,
      recommendedListingIds: stays.map((s) => s._id),
      messages: initialMessages,
    };

    let planId;
    if (isMemoryMode()) {
      const created = { _id: memoryStore.newRandomId(), ...payload, createdAt: new Date() };
      memoryStore.getState().travelPlans.unshift(created);
      planId = created._id;
    } else {
      const created = await new TravelPlan(payload).save();
      planId = created._id;
    }

    setFlash(res, "success", `Personalized itinerary saved for ${dest}!`);
    res.redirect(`/planner?planId=${planId}`);
  })
);

// Companion Chat Follow-up (Groq + Live Travel APIs + Itinerary Edit, authenticated owner only)
router.post(
  "/planner/:id/chat",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const message = (req.body.message || "").trim();
    if (!message) {
      return res.redirect(`/planner?planId=${id}`);
    }

    const plan = isMemoryMode()
      ? memoryStore.getState().travelPlans.find((p) => p._id === id)
      : await TravelPlan.findById(id);
    if (!ownsPlan(plan, req)) throw new ExpressError(403, "Unauthorized");

    const stays = await findAvailableListingsForTrip({
      destination: plan.destination,
      checkIn: plan.checkIn,
      checkOut: plan.checkOut,
      guests: plan.guests || 2,
      budget: plan.budget || 20000,
      nightsCount: Math.max(1, (plan.days || []).length),
    });

    const center = stays[0] ? await resolveCoordinates(stays[0]) : await geocodeLocation(plan.destination);
    let places = [];
    let weather = null;
    if (center) {
      const prefs = normalizePreferences({
        destination: plan.destination,
        interests: plan.vibes || [],
        budget: plan.budget,
        nightsCount: Math.max(1, (plan.days || []).length),
        maxDistanceKm: plan.maxDistanceKm || 8,
      });
      const [nearbyRes, forecast] = await Promise.all([
        fetchNearbyPlaces(center.lat, center.lng, prefs.maxDistanceMeters),
        fetchWeatherForecast(center.lat, center.lng),
      ]);
      weather = forecast;
      const filtered = filterPlacesByPreferences(nearbyRes.places || [], prefs);
      places = rankPlacesByMatch(filtered.length ? filtered : (nearbyRes.places || []).slice(0, 10), prefs);
    }

    const nights = Math.max(1, (plan.days || []).length);
    const avgNightly = stays[0] ? Number(stays[0].price || 0) : 4500;
    const baseStay = avgNightly * nights;
    const stayTotal = baseStay + Math.round(baseStay * 0.12) + Math.round(baseStay * 0.18);
    const expensesEstimate = {
      nights,
      guests: plan.guests || 2,
      avgNightly,
      stayTotal,
      foodEstimate: nights * (plan.guests || 2) * 900,
      transportEstimate: nights * 750,
      activitiesEstimate: nights * (plan.guests || 2) * 650,
      estimatedTotal: stayTotal + nights * (plan.guests || 2) * 1550 + nights * 750,
    };

    const result = await runTravelChat({
      message,
      history: (plan.messages || []).slice(-6),
      context: {
        authenticated: true,
        destination: plan.destination,
        interests: plan.vibes || [],
        stays,
        places,
        weather,
        expensesEstimate,
        activePlan: plan,
      },
    });

    if (result.itineraryAction) {
      const changed = applyItineraryAction(plan, result.itineraryAction);
      if (changed) {
        setFlash(res, "success", changed);
      }
    }

    plan.messages.push({ role: "user", text: message, createdAt: new Date() });
    plan.messages.push({ role: "assistant", text: result.reply, createdAt: new Date() });

    if (!isMemoryMode()) await plan.save();
    res.redirect(`/planner?planId=${id}`);
  })
);

// Add custom activity item to a day (authenticated owner only)
router.post(
  "/planner/:id/items",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const { dayIndex = 0, time = "15:00", title, category = "Activity", notes = "" } = req.body;
    if (!title || !title.trim()) {
      return res.redirect(`/planner?planId=${id}`);
    }

    const plan = isMemoryMode()
      ? memoryStore.getState().travelPlans.find((p) => p._id === id)
      : await TravelPlan.findById(id);
    if (!ownsPlan(plan, req)) throw new ExpressError(403, "Unauthorized");

    const idx = Math.max(0, Math.min((plan.days || []).length - 1, Number(dayIndex)));
    if (plan.days && plan.days[idx]) {
      plan.days[idx].items.push({
        time,
        duration: "2 hours",
        title: title.trim(),
        category,
        location: plan.destination,
        notes: notes.trim() || "Added by traveler",
        status: "Suggested",
        matchScore: 100,
      });
      if (!isMemoryMode()) await plan.save();
      setFlash(res, "success", `Added "${title.trim()}" to Day ${idx + 1}.`);
    }
    res.redirect(`/planner?planId=${id}`);
  })
);

// Delete itinerary item (authenticated owner only)
router.delete(
  "/planner/:id/items/:dayIdx/:itemIdx",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { id, dayIdx, itemIdx } = req.params;
    const plan = isMemoryMode()
      ? memoryStore.getState().travelPlans.find((p) => p._id === id)
      : await TravelPlan.findById(id);
    if (!ownsPlan(plan, req)) throw new ExpressError(403, "Unauthorized");

    const d = Number(dayIdx);
    const i = Number(itemIdx);
    if (plan.days?.[d]?.items?.[i]) {
      plan.days[d].items.splice(i, 1);
      if (!isMemoryMode()) await plan.save();
    }
    res.redirect(`/planner?planId=${id}`);
  })
);

// Delete entire saved itinerary (authenticated owner only)
router.delete(
  "/planner/:id",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (isMemoryMode()) {
      const plans = memoryStore.getState().travelPlans;
      const idx = plans.findIndex((p) => p._id === id);
      if (idx === -1 || !ownsPlan(plans[idx], req)) throw new ExpressError(403, "Unauthorized");
      plans.splice(idx, 1);
    } else {
      const plan = await TravelPlan.findById(id);
      if (!ownsPlan(plan, req)) throw new ExpressError(403, "Unauthorized");
      await TravelPlan.findByIdAndDelete(id);
    }
    setFlash(res, "success", "Saved itinerary removed.");
    res.redirect("/planner");
  })
);

router.delete(
  "/api/planner/plans/:id",
  requireAuthApi,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (isMemoryMode()) {
      const plans = memoryStore.getState().travelPlans;
      const idx = plans.findIndex((p) => p._id === id);
      if (idx === -1) return res.status(404).json({ error: "Itinerary not found" });
      if (!ownsPlan(plans[idx], req)) return res.status(403).json({ error: "Forbidden" });
      plans.splice(idx, 1);
    } else {
      const plan = await TravelPlan.findById(id);
      if (!plan) return res.status(404).json({ error: "Itinerary not found" });
      if (!ownsPlan(plan, req)) return res.status(403).json({ error: "Forbidden" });
      await TravelPlan.findByIdAndDelete(id);
    }
    res.json({ deleted: true, id });
  })
);

module.exports = router;
