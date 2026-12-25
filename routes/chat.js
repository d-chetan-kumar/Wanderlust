const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const TravelPlan = require("../models/travelPlan.js");
const { isMemoryMode } = require("../utils/auth.js");
const { CATEGORY_IDS } = require("../utils/constants.js");
const memoryStore = require("../utils/memoryStore.js");
const { getTodayStr, toDateStr, enumerateNights } = require("../utils/dates.js");
const { isRangeAvailable, getListingAvailability } = require("../utils/availability.js");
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
  generatePersonalizedItinerary,
} = require("../utils/itinerary.js");
const {
  GroqConciergeError,
  hasGroqKey,
  getGroqModel,
  verifyGroqModelAccess,
  runTravelChat,
} = require("../utils/groq.js");

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function summarizeListing(item, includeFull = false) {
  const reviews = item.reviews || [];
  const reviewCount = reviews.length;
  const avgRating = reviewCount
    ? Number((reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviewCount).toFixed(2))
    : null;
  const defaultImg =
    "https://images.unsplash.com/photo-1625505826533-5c80aca7d157?auto=format&fit=crop&w=1200&q=80";

  const base = {
    _id: String(item._id),
    title: item.title,
    location: item.location || "",
    country: item.country || "",
    category: item.category || "Trending",
    price: Number(item.price || 0),
    maxGuests: Number(item.maxGuests || 2),
    bedrooms: Number(item.bedrooms ?? 1),
    beds: Number(item.beds || 1),
    bathrooms: Number(item.bathrooms || 1),
    amenities: (item.amenities || []).slice(0, includeFull ? 12 : 6),
    imageUrl: (item.image && item.image.url) || defaultImg,
    avgRating,
    reviewCount,
    url: `/listings/${item._id}`,
  };

  if (includeFull) {
    base.description = item.description || "";
    base.hostName = item.hostName || "Wanderlust Host";
    base.geometry = item.geometry || null;
    base.reviews = reviews.slice(0, 6).map((r) => ({
      rating: r.rating,
      comment: r.comment,
      authorName: r.authorName || "Verified Guest",
    }));
  }
  return base;
}

async function fetchCatalogListings() {
  if (isMemoryMode()) {
    return memoryStore.getState().listings.map((raw) => memoryStore.populateListing(raw));
  }
  return Listing.find({})
    .populate({ path: "reviews", select: "rating comment authorName" })
    .lean();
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
      notes: action.notes || "Added via Wanderlust AI Concierge",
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

function computeStayQuote(nightlyRate, nightsCount) {
  const base = Number(nightlyRate || 0) * nightsCount;
  const serviceFee = Math.round(base * 0.12);
  const taxes = Math.round(base * 0.18);
  return {
    nights: nightsCount,
    nightlyRate: Number(nightlyRate || 0),
    baseStayCost: base,
    serviceFee,
    taxes,
    totalPrice: base + serviceFee + taxes,
  };
}

function compactListingForLlm(s) {
  return {
    id: s._id,
    title: s.title,
    loc: [s.location, s.country].filter(Boolean).join(", "),
    cat: s.category,
    price: s.price,
    guests: s.maxGuests,
    ...(s.avgRating != null ? { rating: s.avgRating } : {}),
    ...(s.availableForDates != null ? { avail: s.availableForDates } : {}),
    ...(s.quote ? { totalInr: s.quote.totalPrice, nights: s.quote.nights } : {}),
  };
}

function createToolExecutor({ req, activePlan, focusedListing }) {
  const todayStr = getTodayStr();
  let cachedCatalog = null;

  async function getCatalog() {
    if (!cachedCatalog) {
      cachedCatalog = await fetchCatalogListings();
    }
    return cachedCatalog;
  }

  async function resolveTargetCoordinates(destination, listingId) {
    const catalog = await getCatalog();
    if (listingId) {
      const item = catalog.find((l) => String(l._id) === String(listingId));
      if (item) {
        const coords = await resolveCoordinates(item);
        return { coords, listing: item, label: `${item.location}, ${item.country}` };
      }
    }
    if (destination) {
      const rx = new RegExp(escapeRegex(destination), "i");
      const matched = catalog.find(
        (l) => rx.test(l.location || "") || rx.test(l.country || "") || rx.test(l.title || "")
      );
      if (matched) {
        const coords = await resolveCoordinates(matched);
        if (coords) return { coords, listing: matched, label: destination };
      }
      const coords = await geocodeLocation(destination);
      return { coords, listing: null, label: destination };
    }
    if (focusedListing) {
      const coords = await resolveCoordinates(focusedListing);
      return { coords, listing: focusedListing, label: `${focusedListing.location}, ${focusedListing.country}` };
    }
    return { coords: null, listing: null, label: "" };
  }

  return async function executeTool(name, args = {}, collector) {
    switch (name) {
      case "get_all_listings": {
        const catalog = await getCatalog();
        const sortBy = args.sortBy || "relevance";
        const all = catalog.map((item) => summarizeListing(item));

        if (sortBy === "price_asc") {
          all.sort((a, b) => a.price - b.price);
        } else if (sortBy === "price_desc") {
          all.sort((a, b) => b.price - a.price);
        } else if (sortBy === "rating_desc") {
          all.sort((a, b) => (b.avgRating || 0) - (a.avgRating || 0));
        }

        const categoriesSummary = {};
        const destinationsSet = new Set();
        for (const item of all) {
          categoriesSummary[item.category] = (categoriesSummary[item.category] || 0) + 1;
          if (item.location || item.country) {
            destinationsSet.add([item.location, item.country].filter(Boolean).join(", "));
          }
        }

        collector.stays = all.slice(0, 6);
        return {
          totalListings: all.length,
          readOnly: true,
          categoriesSummary,
          destinations: Array.from(destinationsSet),
          listings: all.map(compactListingForLlm),
        };
      }

      case "get_listing_details": {
        const catalog = await getCatalog();
        let match = null;
        if (args.listingId) {
          match = catalog.find((l) => String(l._id) === String(args.listingId).trim()) || null;
        }
        if (!match && args.title) {
          const rx = new RegExp(escapeRegex(String(args.title).trim()), "i");
          match = catalog.find((l) => rx.test(l.title || "") || rx.test(l.location || "")) || null;
        }
        if (!match && focusedListing) {
          match = catalog.find((l) => String(l._id) === String(focusedListing._id)) || focusedListing;
        }
        if (!match) {
          return { error: "Listing not found. Call get_all_listings or search_listings to see valid stays." };
        }

        const full = summarizeListing(match, true);
        const avail = await getListingAvailability(match._id);
        collector.stays = [full];
        return {
          readOnly: true,
          listing: full,
          availability: {
            today: avail.today,
            bookedDates: avail.bookedDates,
            heldDates: avail.heldDates,
            exclusiveCheckoutRule: "Checkout date is exclusive.",
          },
        };
      }

      case "search_listings": {
        const catalog = await getCatalog();
        const dest = String(args.destination || "").trim();
        const rawCategory = String(args.category || "").trim().toLowerCase();
        const category = rawCategory
          ? CATEGORY_IDS.find((c) => c.toLowerCase() === rawCategory) || ""
          : "";
        const guests = args.guests ? Math.max(1, Number(args.guests)) : null;
        const minPrice = args.minPrice != null ? Math.max(0, Number(args.minPrice)) : null;
        const maxPrice = args.maxPrice != null ? Math.max(0, Number(args.maxPrice)) : null;
        const sortBy = args.sortBy || "relevance";
        const limit = args.limit ? Math.max(1, Math.min(35, Number(args.limit))) : 20;

        const rawIn = toDateStr(args.checkIn);
        const rawOut = toDateStr(args.checkOut);
        let nights = null;
        if (args.checkIn && args.checkOut) {
          if (!rawIn || !rawOut || rawIn < todayStr) {
            return { error: `Invalid dates: check-in must be today (${todayStr}) or later, with check-out after check-in.` };
          }
          nights = enumerateNights(rawIn, rawOut, 60);
          if (!nights || !nights.length) {
            return { error: "Checkout date must be strictly after check-in date (max 60 nights)." };
          }
        }

        let matches = catalog.filter((item) => {
          if (dest) {
            const rx = new RegExp(escapeRegex(dest), "i");
            const hit =
              rx.test(item.location || "") ||
              rx.test(item.country || "") ||
              rx.test(item.title || "") ||
              rx.test(item.description || "");
            if (!hit) return false;
          }
          if (category && item.category !== category) {
            return false;
          }
          if (guests && Number(item.maxGuests || 2) < guests) {
            return false;
          }
          const price = Number(item.price || 0);
          if (minPrice != null && price < minPrice) return false;
          if (maxPrice != null && price > maxPrice) return false;
          return true;
        });

        // Sort before availability checks
        if (sortBy === "price_asc") {
          matches.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        } else if (sortBy === "price_desc") {
          matches.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        } else if (sortBy === "rating_desc") {
          matches.sort((a, b) => (summarizeListing(b).avgRating || 0) - (summarizeListing(a).avgRating || 0));
        }

        const results = [];
        for (const item of matches) {
          const summary = summarizeListing(item);
          if (nights) {
            const available = await isRangeAvailable(item._id, rawIn, rawOut);
            if (!available) continue; // Strictly exclude unavailable properties for requested dates
            summary.availableForDates = true;
            summary.checkIn = rawIn;
            summary.checkOut = rawOut;
            summary.quote = computeStayQuote(summary.price, nights.length);
          } else {
            const availInfo = await getListingAvailability(item._id);
            summary.availableForDates = null;
            summary.upcomingBookedNightsCount = (availInfo.bookedDates || []).length + (availInfo.heldDates || []).length;
          }
          results.push(summary);
          if (results.length >= limit) break;
        }

        if (results.length) {
          collector.stays = results.slice(0, 6);
        }

        const allDestinations = Array.from(
          new Set(catalog.map((l) => `${l.location}, ${l.country}`).filter(Boolean))
        );

        return {
          readOnly: true,
          totalCatalogCount: catalog.length,
          totalMatched: results.length,
          availabilityCheckedForDates: Boolean(nights),
          requestedCriteria: {
            destination: dest || null,
            category: category || null,
            guests,
            maxPrice,
            checkIn: nights ? rawIn : null,
            checkOut: nights ? rawOut : null,
          },
          missingDetails: {
            needsDestination: !dest,
            needsDates: !nights,
            needsGuests: !guests,
          },
          listings: results.map(compactListingForLlm),
          availableCatalogDestinations: results.length === 0 || !dest ? allDestinations : undefined,
        };
      }

      case "check_listing_availability": {
        const catalog = await getCatalog();
        const item = catalog.find((l) => String(l._id) === String(args.listingId));
        if (!item) return { error: "Listing not found." };

        const rawIn = toDateStr(args.checkIn);
        const rawOut = toDateStr(args.checkOut);
        if (!rawIn || !rawOut || rawIn < todayStr) {
          return { available: false, reason: `Check-in date must be today (${todayStr}) or in the future.` };
        }
        const nights = enumerateNights(rawIn, rawOut, 60);
        if (!nights || !nights.length) {
          return { available: false, reason: "Checkout must be strictly after check-in (exclusive checkout)." };
        }
        const numGuests = args.guests ? Number(args.guests) : 1;
        if (item.maxGuests && numGuests > item.maxGuests) {
          return {
            available: false,
            reason: `This stay allows at most ${item.maxGuests} guests.`,
          };
        }

        const available = await isRangeAvailable(item._id, rawIn, rawOut);
        const summary = summarizeListing(item);
        summary.availableForDates = available;
        summary.checkIn = rawIn;
        summary.checkOut = rawOut;
        if (available) {
          summary.quote = computeStayQuote(summary.price, nights.length);
          collector.stays = [summary];
        }
        return {
          available,
          listing: summary,
          exclusiveCheckoutNote: `Checkout date ${rawOut} is exclusive; occupied nights checked: ${nights.join(", ")}.`,
        };
      }

      case "get_nearby_places": {
        const target = await resolveTargetCoordinates(args.destination, args.listingId);
        if (!target.coords) {
          return { error: `Could not resolve geographic coordinates for "${args.destination || "location"}".` };
        }
        const maxKm = Math.max(1, Math.min(15, Number(args.maxDistanceKm || 6)));
        const nearbyRes = await fetchNearbyPlaces(target.coords.lat, target.coords.lng, maxKm * 1000);
        const rawPlaces = nearbyRes.places || [];
        let ranked = rawPlaces;
        if (Array.isArray(args.interests) && args.interests.length) {
          const prefs = normalizePreferences({
            destination: target.label,
            interests: args.interests,
            maxDistanceKm: maxKm,
          });
          const filtered = filterPlacesByPreferences(rawPlaces, prefs);
          ranked = rankPlacesByMatch(filtered.length ? filtered : rawPlaces.slice(0, 12), prefs);
        }
        const top = ranked.slice(0, 10).map((p) => ({
          name: p.name,
          category: p.category,
          kind: p.kind,
          distanceLabel: p.distanceLabel,
          interests: p.matchedInterests || p.interests,
          source: p.source,
        }));
        collector.places = top.slice(0, 6);
        return {
          location: target.label,
          source: nearbyRes.source,
          unavailable: nearbyRes.unavailable,
          count: top.length,
          places: top,
        };
      }

      case "get_weather": {
        const target = await resolveTargetCoordinates(args.destination, args.listingId);
        if (!target.coords) {
          return { error: `Unable to locate "${args.destination || "destination"}" for weather lookup.` };
        }
        const forecast = await fetchWeatherForecast(target.coords.lat, target.coords.lng);
        if (!forecast) {
          return { unavailable: true, error: "Open-Meteo weather forecast is temporarily unavailable." };
        }
        collector.weather = { destination: target.label, ...forecast };
        return {
          destination: target.label,
          source: "Open-Meteo",
          current: forecast.current,
          dailyForecast: (forecast.daily || []).slice(0, 5),
        };
      }

      case "estimate_trip_expenses": {
        const catalog = await getCatalog();
        const nights = Math.max(1, Math.min(30, Number(args.nights || 3)));
        const guests = Math.max(1, Math.min(20, Number(args.guests || 2)));

        let matchedListing = null;
        if (args.listingId) {
          matchedListing = catalog.find((l) => String(l._id) === String(args.listingId)) || null;
        } else if (args.destination) {
          const rx = new RegExp(escapeRegex(args.destination), "i");
          matchedListing =
            catalog.find((l) => rx.test(l.location || "") || rx.test(l.country || "")) || null;
        } else if (focusedListing) {
          matchedListing = focusedListing;
        }

        let nightlyRate;
        let pricingBasis;
        if (matchedListing) {
          nightlyRate = Number(matchedListing.price || 0);
          pricingBasis = `Confirmed Wanderlust rate from "${matchedListing.title}" (${matchedListing.location})`;
          const sSummary = summarizeListing(matchedListing);
          sSummary.quote = computeStayQuote(nightlyRate, nights);
          if (!collector.stays.length) collector.stays = [sSummary];
        } else {
          const tier = args.budgetTier || "moderate";
          nightlyRate = tier === "budget" ? 1800 : tier === "luxury" ? 5500 : 3200;
          pricingBasis = `Illustrative ${tier} nightly estimate (no matching Wanderlust listing selected yet)`;
        }

        const accomQuote = computeStayQuote(nightlyRate, nights);
        const dailyFoodPerGuest = args.budgetTier === "luxury" ? 1600 : args.budgetTier === "budget" ? 550 : 900;
        const foodEstimate = nights * guests * dailyFoodPerGuest;
        const transportEstimate = nights * 750;
        const activitiesEstimate = nights * guests * 650;
        const estimatedTotal = accomQuote.totalPrice + foodEstimate + transportEstimate + activitiesEstimate;

        const breakdown = {
          destination: args.destination || (matchedListing ? matchedListing.location : null),
          nights,
          guests,
          pricingBasis,
          accommodationConfirmedFormula: {
            nightlyRate: accomQuote.nightlyRate,
            baseStayCost: accomQuote.baseStayCost,
            serviceFee12Pct: accomQuote.serviceFee,
            taxes18PctGst: accomQuote.taxes,
            stayTotal: accomQuote.totalPrice,
          },
          estimatedVariableExpenses: {
            foodEstimate,
            transportEstimate,
            activitiesEstimate,
            note: "Food, local transport, and activity amounts are estimates and not confirmed charges.",
          },
          estimatedGrandTotal: estimatedTotal,
        };
        collector.expensesEstimate = {
          nights,
          guests,
          stayTotal: accomQuote.totalPrice,
          foodEstimate,
          transportEstimate,
          activitiesEstimate,
          estimatedTotal,
          isRealListingPrice: Boolean(matchedListing),
        };
        return breakdown;
      }

      case "generate_itinerary": {
        const dest = String(args.destination || "").trim();
        if (!dest) return { error: "Destination is required." };

        const numDays = Math.max(1, Math.min(7, Number(args.nights || 3)));
        const dInDate = new Date();
        dInDate.setDate(dInDate.getDate() + 2);
        const checkIn = toDateStr(args.checkIn) || toDateStr(dInDate);
        const checkOutDate = new Date(checkIn + "T12:00:00");
        checkOutDate.setDate(checkOutDate.getDate() + numDays);
        const checkOut = toDateStr(args.checkOut) || toDateStr(checkOutDate);
        const nights = enumerateNights(checkIn, checkOut, 14) || [checkIn];

        const guests = Math.max(1, Number(args.guests || 2));
        const budget = Math.max(1000, Number(args.budget || 25000));
        const pace = ["Relaxed", "Moderate", "Packed"].includes(args.pace) ? args.pace : "Moderate";
        const maxDistanceKm = Math.max(1, Math.min(18, Number(args.maxDistanceKm || 8)));

        const catalog = await getCatalog();
        const rx = new RegExp(escapeRegex(dest), "i");
        const candidates = catalog.filter(
          (l) =>
            (rx.test(l.location || "") || rx.test(l.country || "") || rx.test(l.title || "")) &&
            Number(l.maxGuests || 2) >= guests
        );
        const stays = [];
        for (const c of candidates) {
          if (await isRangeAvailable(c._id, checkIn, checkOut)) {
            stays.push(c);
          }
        }
        stays.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));

        let center = stays[0] ? await resolveCoordinates(stays[0]) : null;
        if (!center) center = await geocodeLocation(dest);

        const personalized = await generatePersonalizedItinerary({
          destination: dest,
          nights,
          guests,
          budget,
          pace,
          interests: args.interests || [],
          maxDistanceKm,
          preferredActivities: args.preferredActivities || "",
          stays,
          center,
        });

        if (stays.length) {
          collector.stays = stays.slice(0, 3).map(summarizeListing);
        }
        if (personalized.weather) {
          collector.weather = { destination: dest, ...personalized.weather };
        }

        let savedPlan = null;
        if (args.save) {
          if (!req.user) {
            collector.requiresAuthForSave = true;
            return {
              saved: false,
              requiresAuth: true,
              error: "User is not logged in. Saving an itinerary requires logging in.",
              previewDays: personalized.days,
              pipelineStats: personalized.pipelineStats,
            };
          }

          const payload = {
            user: req.user._id,
            destination: dest,
            checkIn,
            checkOut,
            guests,
            budget,
            vibes: personalized.prefs.interestLabels,
            maxDistanceKm,
            preferredActivities: personalized.prefs.preferredActivities,
            pace,
            source: `groq-${getGroqModel()}`,
            summary: `AI Concierge personalized ${nights.length}-night itinerary for ${dest}.`,
            pipelineStats: personalized.pipelineStats,
            days: personalized.days,
            recommendedListingIds: stays.slice(0, 6).map((s) => s._id),
            messages: [{ role: "assistant", text: `Generated itinerary for ${dest}.` }],
          };

          if (isMemoryMode()) {
            const created = { _id: memoryStore.newRandomId(), ...payload, createdAt: new Date() };
            memoryStore.getState().travelPlans.unshift(created);
            savedPlan = { _id: created._id, url: `/planner?planId=${created._id}`, destination: dest };
          } else {
            const created = await new TravelPlan(payload).save();
            savedPlan = { _id: String(created._id), url: `/planner?planId=${created._id}`, destination: dest };
          }
          collector.savedPlan = savedPlan;
        } else {
          collector.itineraryPreview = { destination: dest, days: personalized.days, pipelineStats: personalized.pipelineStats };
        }

        return {
          saved: Boolean(savedPlan),
          savedPlan,
          destination: dest,
          checkIn,
          checkOut,
          pace,
          availableStays: stays.slice(0, 3).map(summarizeListing),
          pipelineStats: personalized.pipelineStats,
          days: personalized.days,
        };
      }

      case "get_user_trips_and_plans": {
        if (!req.user) {
          return {
            authenticated: false,
            requiresAuth: true,
            error: "Authentication required. Please log in to view your bookings and saved itineraries.",
          };
        }
        let bookings = [];
        let plans = [];
        if (isMemoryMode()) {
          const mem = memoryStore.getState();
          bookings = mem.bookings
            .filter((b) => b.user && String(b.user) === String(req.user._id))
            .map((b) => ({
              _id: b._id,
              status: b.status,
              checkIn: b.checkInStr,
              checkOut: b.checkOutStr,
              nights: b.nights,
              totalPrice: b.totalPrice,
              listingTitle: mem.listings.find((l) => l._id === String(b.listing))?.title || "Stay",
            }));
          plans = mem.travelPlans
            .filter((p) => p.user && String(p.user) === String(req.user._id))
            .map((p) => ({
              _id: p._id,
              destination: p.destination,
              checkIn: p.checkIn,
              checkOut: p.checkOut,
              pace: p.pace,
              daysCount: (p.days || []).length,
              days: p.days,
              url: `/planner?planId=${p._id}`,
            }));
        } else {
          const [bDocs, pDocs] = await Promise.all([
            Booking.find({ user: req.user._id }).populate("listing", "title location country").sort({ createdAt: -1 }).lean(),
            TravelPlan.find({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
          ]);
          bookings = bDocs.map((b) => ({
            _id: String(b._id),
            status: b.status,
            checkIn: b.checkInStr || toDateStr(b.checkIn),
            checkOut: b.checkOutStr || toDateStr(b.checkOut),
            nights: b.nights,
            totalPrice: b.totalPrice,
            listingTitle: b.listing ? `${b.listing.title} (${b.listing.location})` : "Stay",
          }));
          plans = pDocs.map((p) => ({
            _id: String(p._id),
            destination: p.destination,
            checkIn: p.checkIn,
            checkOut: p.checkOut,
            pace: p.pace,
            daysCount: (p.days || []).length,
            days: p.days,
            url: `/planner?planId=${p._id}`,
          }));
        }
        return { authenticated: true, bookings, savedItineraries: plans };
      }

      case "modify_saved_itinerary": {
        if (!req.user) {
          collector.requiresAuthForSave = true;
          return {
            updated: false,
            requiresAuth: true,
            error: "Authentication required. Please log in to modify your saved itinerary.",
          };
        }

        let plan = activePlan;
        const targetId = args.planId || (plan ? String(plan._id) : null);
        if (isMemoryMode()) {
          const plans = memoryStore.getState().travelPlans;
          plan = targetId
            ? plans.find((p) => p._id === String(targetId) && String(p.user) === String(req.user._id))
            : plans.find((p) => String(p.user) === String(req.user._id));
        } else {
          plan = targetId
            ? await TravelPlan.findOne({ _id: targetId, user: req.user._id })
            : await TravelPlan.findOne({ user: req.user._id }).sort({ createdAt: -1 });
        }

        if (!plan) {
          return { updated: false, error: "No saved itinerary found for your account to modify." };
        }

        const summary = applyItineraryAction(plan, {
          type: args.action,
          dayNumber: args.dayNumber,
          time: args.time,
          title: args.title,
          category: args.category,
          notes: args.notes,
          titleMatch: args.titleMatch,
        });

        if (!summary) {
          return { updated: false, error: "Could not find a matching day or activity to update." };
        }

        if (!isMemoryMode()) await plan.save();
        collector.itineraryUpdated = true;
        collector.actionSummary = summary;
        collector.savedPlan = { _id: String(plan._id), url: `/planner?planId=${plan._id}`, destination: plan.destination };

        return {
          updated: true,
          planId: String(plan._id),
          actionSummary: summary,
          days: plan.days,
        };
      }

      default:
        return { error: `Unknown tool "${name}"` };
    }
  };
}

router.get(
  "/api/chat/status",
  wrapAsync(async (req, res) => {
    const base = {
      provider: "groq",
      model: getGroqModel(),
      groqConfigured: hasGroqKey(),
      authenticated: Boolean(req.user),
    };

    if (req.query.verify === "1") {
      try {
        const health = await verifyGroqModelAccess();
        return res.json({ ...base, verified: true, health });
      } catch (err) {
        const status = err instanceof GroqConciergeError ? err.statusCode : 502;
        return res.status(status).json({
          ...base,
          verified: false,
          error: err.userMessage || err.message,
          code: err.code || "GROQ_VERIFY_FAILED",
        });
      }
    }

    res.json(base);
  })
);

router.post(
  "/api/chat",
  wrapAsync(async (req, res) => {
    const {
      message = "",
      history = [],
      planId = null,
      listingId = null,
    } = req.body || {};

    const trimmedMsg = String(message || "").trim();
    if (!trimmedMsg) {
      return res.status(400).json({ error: "Please enter a travel question." });
    }

    // Load saved itinerary strictly for authenticated owner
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

    let focusedListing = null;
    if (listingId) {
      if (isMemoryMode()) {
        const raw = memoryStore.getState().listings.find((l) => l._id === String(listingId));
        focusedListing = raw ? memoryStore.populateListing(raw) : null;
      } else {
        focusedListing = await Listing.findById(listingId).populate("reviews", "rating").lean();
      }
    }

    const now = new Date();
    const pageContext = {
      todayStr: getTodayStr(),
      weekdayName: WEEKDAYS[now.getDay()],
      authenticated: Boolean(req.user),
      username: req.user ? req.user.username : null,
      currentListing: focusedListing ? summarizeListing(focusedListing) : null,
      activePlan: activePlan
        ? {
            _id: String(activePlan._id),
            destination: activePlan.destination,
            checkIn: activePlan.checkIn,
            checkOut: activePlan.checkOut,
            guests: activePlan.guests,
            budget: activePlan.budget,
            pace: activePlan.pace,
            vibes: activePlan.vibes,
            days: activePlan.days,
          }
        : null,
    };

    const executeTool = createToolExecutor({ req, activePlan, focusedListing });

    try {
      const result = await runTravelChat({
        message: trimmedMsg,
        history,
        pageContext,
        executeTool,
      });

      if (activePlan && req.user) {
        activePlan.messages.push({ role: "user", text: trimmedMsg, createdAt: new Date() });
        activePlan.messages.push({ role: "assistant", text: result.reply, createdAt: new Date() });
        if (!isMemoryMode()) await activePlan.save();
      }

      return res.json({
        reply: result.reply,
        provider: result.provider,
        model: result.model,
        stays: result.stays,
        places: result.places,
        weather: result.weather,
        expensesEstimate: result.expensesEstimate,
        savedPlan: result.savedPlan,
        itineraryPreview: result.itineraryPreview,
        itineraryUpdated: result.itineraryUpdated,
        actionSummary: result.actionSummary,
        requiresAuthForSave: result.requiresAuthForSave,
        toolsUsed: result.toolsUsed,
      });
    } catch (err) {
      if (err instanceof GroqConciergeError) {
        return res.status(err.statusCode).json({
          error: err.userMessage,
          code: err.code,
          provider: "groq",
          model: getGroqModel(),
        });
      }
      throw err;
    }
  })
);

module.exports = router;
module.exports.applyItineraryAction = applyItineraryAction;
module.exports.createToolExecutor = createToolExecutor;
