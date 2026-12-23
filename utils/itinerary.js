const {
  haversineMeters,
  formatDistance,
  fetchNearbyPlaces,
  fetchWeatherForecast,
} = require("./places.js");

const INTEREST_OPTIONS = [
  { id: "adventure", label: "Adventure and trekking", icon: "fa-solid fa-person-hiking" },
  { id: "historical", label: "Historical places and monuments", icon: "fa-solid fa-landmark" },
  { id: "beaches", label: "Beaches and nature", icon: "fa-solid fa-umbrella-beach" },
  { id: "shopping", label: "Shopping and nightlife", icon: "fa-solid fa-bag-shopping" },
  { id: "food", label: "Food and cultural experiences", icon: "fa-solid fa-utensils" },
  { id: "spiritual", label: "Religious and spiritual places", icon: "fa-solid fa-place-of-worship" },
];

const INTEREST_LABEL_BY_ID = Object.fromEntries(INTEREST_OPTIONS.map((o) => [o.id, o.label]));

const LEGACY_TO_CANONICAL = {
  "cultural immersion": ["historical", "food"],
  "food & drink": ["food"],
  "outdoors": ["adventure", "beaches"],
  "relaxation": ["beaches", "spiritual"],
  "adventure and trekking": ["adventure"],
  "historical places and monuments": ["historical"],
  "beaches and nature": ["beaches"],
  "shopping and nightlife": ["shopping"],
  "food and cultural experiences": ["food"],
  "religious and spiritual places": ["spiritual"],
};

function normalizeInterests(rawList = []) {
  const arr = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];
  const out = new Set();
  for (const raw of arr) {
    const k = String(raw || "").trim().toLowerCase();
    if (!k) continue;
    if (INTEREST_LABEL_BY_ID[k]) {
      out.add(k);
    } else if (LEGACY_TO_CANONICAL[k]) {
      LEGACY_TO_CANONICAL[k].forEach((id) => out.add(id));
    } else {
      if (/trek|advent|hik|sport|climb/.test(k)) out.add("adventure");
      if (/hist|monument|museum|fort|palace|herit/.test(k)) out.add("historical");
      if (/beach|nature|park|lake|coast|wild/.test(k)) out.add("beaches");
      if (/shop|night|bar|mall|market|club/.test(k)) out.add("shopping");
      if (/food|cultur|din|cuisine|cafe|art/.test(k)) out.add("food");
      if (/relig|spirit|temple|church|mosque|shrine/.test(k)) out.add("spiritual");
    }
  }
  if (out.size === 0) {
    out.add("historical");
    out.add("food");
  }
  return Array.from(out);
}

function normalizePreferences({
  destination = "",
  interests = [],
  vibes = [],
  budget = 25000,
  nightsCount = 3,
  guests = 2,
  maxDistanceKm = 8,
  preferredActivities = "",
  pace = "Moderate",
} = {}) {
  const merged = [...(Array.isArray(interests) ? interests : interests ? [interests] : []), ...(Array.isArray(vibes) ? vibes : vibes ? [vibes] : [])];
  const interestIds = normalizeInterests(merged);
  const clampedKm = Math.max(1, Math.min(25, Number(maxDistanceKm) || 8));
  const activityTokens = String(preferredActivities || "")
    .toLowerCase()
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  const totalBudget = Math.max(0, Number(budget || 0));
  const days = Math.max(1, Number(nightsCount || 1));
  const perDayPerPerson = totalBudget / days / Math.max(1, Number(guests || 1));
  const budgetLevel = perDayPerPerson < 2200 ? "budget" : perDayPerPerson < 6000 ? "moderate" : "luxury";

  return {
    destination: String(destination || "").trim(),
    interestIds,
    interestLabels: interestIds.map((id) => INTEREST_LABEL_BY_ID[id]),
    maxDistanceKm: clampedKm,
    maxDistanceMeters: clampedKm * 1000,
    preferredActivities: String(preferredActivities || "").trim(),
    activityTokens,
    totalBudget,
    nightsCount: days,
    guests: Math.max(1, Number(guests || 1)),
    budgetLevel,
    pace: ["Relaxed", "Moderate", "Packed"].includes(pace) ? pace : "Moderate",
  };
}

function filterPlacesByPreferences(places = [], prefs) {
  const selectedSet = new Set(prefs.interestIds);
  const out = [];

  for (const place of places) {
    if (!place || !place.name) continue;
    // Skip non-itinerary utility stops
    if (place.category === "Essentials" || place.category === "Transit") continue;
    // Strict distance check
    if (Number(place.distanceMeters || 0) > prefs.maxDistanceMeters) continue;

    // Budget compatibility guard
    if (prefs.budgetLevel === "budget" && place.budgetTier === "premium") continue;

    const placeInterests = Array.isArray(place.interests) ? place.interests : [];
    const interestMatches = placeInterests.filter((id) => selectedSet.has(id));
    const tokenMatches = prefs.activityTokens.filter((tok) => (place.tagsText || place.name.toLowerCase()).includes(tok));

    // Strict preference adherence: exclude non-matching places
    if (interestMatches.length === 0 && tokenMatches.length === 0) continue;

    out.push({
      ...place,
      _interestMatches: interestMatches,
      _tokenMatches: tokenMatches,
    });
  }

  return out;
}

function rankPlacesByMatch(filteredPlaces = [], prefs) {
  const ranked = filteredPlaces.map((place) => {
    const interestHits = place._interestMatches?.length || 0;
    const tokenHits = place._tokenMatches?.length || 0;

    let score = 0;
    if (interestHits > 0) {
      score += 40 + Math.min(20, (interestHits - 1) * 15);
    }
    if (tokenHits > 0) {
      score += Math.min(25, tokenHits * 15);
    }
    const distRatio = Math.max(0, 1 - Number(place.distanceMeters || 0) / Math.max(1, prefs.maxDistanceMeters));
    score += Math.round(distRatio * 15);

    if (prefs.budgetLevel === "budget" && (place.budgetTier === "free" || place.budgetTier === "budget")) {
      score += 10;
    } else if (prefs.budgetLevel !== "budget" && place.budgetTier !== "free") {
      score += 6;
    } else {
      score += 4;
    }

    if (place.source === "OpenStreetMap" || place.source === "Wikipedia Geosearch") {
      score += 5;
    }

    const matchScore = Math.min(100, Math.max(1, Math.round(score)));
    const matchedInterests = (place._interestMatches || []).map((id) => INTEREST_LABEL_BY_ID[id]).filter(Boolean);

    const reasons = [];
    if (matchedInterests.length) reasons.push(matchedInterests.join(" & "));
    if (place._tokenMatches?.length) reasons.push(`Matches "${place._tokenMatches.join(", ")}"`);
    reasons.push(`${place.distanceLabel} away`);

    return {
      ...place,
      matchScore,
      matchedInterests,
      matchReason: reasons.join(" · "),
    };
  });

  ranked.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return Number(a.distanceMeters || 0) - Number(b.distanceMeters || 0);
  });

  return ranked;
}

const SLOT_ORDER = { morning: 0, afternoon: 1, any: 1, evening: 2 };

function optimizeDayOrderFromAnchor(stops, anchorLat, anchorLng) {
  const remaining = [...stops];
  const ordered = [];
  let curLat = anchorLat;
  let curLng = anchorLng;
  let totalMeters = 0;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestCost = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const p = remaining[i];
      const d =
        curLat != null && curLng != null && p.lat != null && p.lng != null
          ? haversineMeters(curLat, curLng, p.lat, p.lng)
          : Number(p.distanceMeters || 0);
      // Small time-slot nudge so morning walks come before nightlife while keeping route tight
      const slotDiff = Math.abs((SLOT_ORDER[p.bestTimeSlot] ?? 1) - Math.min(2, ordered.length));
      const cost = d + slotDiff * 350;
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    const legMeters =
      curLat != null && curLng != null && chosen.lat != null && chosen.lng != null
        ? haversineMeters(curLat, curLng, chosen.lat, chosen.lng)
        : Number(chosen.distanceMeters || 0);
    totalMeters += legMeters;
    ordered.push({
      ...chosen,
      legDistanceMeters: legMeters,
      legDistanceLabel: formatDistance(legMeters),
    });
    if (chosen.lat != null && chosen.lng != null) {
      curLat = chosen.lat;
      curLng = chosen.lng;
    }
  }

  return {
    ordered,
    routeDistanceKm: Number((totalMeters / 1000).toFixed(1)),
  };
}

function optimizeRouteIntoDays(rankedPlaces, center, dayCount, perDayCount, leadStay) {
  const anchorLat = leadStay?.geometry?.lat != null ? Number(leadStay.geometry.lat) : center?.lat ?? null;
  const anchorLng = leadStay?.geometry?.lng != null ? Number(leadStay.geometry.lng) : center?.lng ?? null;

  const pool = rankedPlaces.slice(0, dayCount * perDayCount);
  const used = new Set();
  const dayBuckets = Array.from({ length: dayCount }, () => []);

  // Build geographically compact daily clusters starting from unvisited highest-ranked seed per day
  for (let d = 0; d < dayCount; d++) {
    const seed = pool.find((p) => !used.has(p.name));
    if (!seed) break;
    used.add(seed.name);
    dayBuckets[d].push(seed);

    while (dayBuckets[d].length < perDayCount) {
      const last = dayBuckets[d][dayBuckets[d].length - 1];
      let nearest = null;
      let nearestDist = Infinity;
      for (const candidate of pool) {
        if (used.has(candidate.name)) continue;
        const dist =
          last.lat != null && last.lng != null && candidate.lat != null && candidate.lng != null
            ? haversineMeters(last.lat, last.lng, candidate.lat, candidate.lng)
            : Number(candidate.distanceMeters || 0);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = candidate;
        }
      }
      if (!nearest) break;
      used.add(nearest.name);
      dayBuckets[d].push(nearest);
    }
  }

  return dayBuckets.map((bucket) => optimizeDayOrderFromAnchor(bucket, anchorLat, anchorLng));
}

function timeForSlot(idx, bestSlot) {
  if (bestSlot === "evening" && idx >= 1) return idx === 1 ? "18:30" : "20:00";
  const slots = ["09:30", "13:00", "16:30", "19:30"];
  return slots[Math.min(slots.length - 1, idx)];
}

async function generatePersonalizedItinerary({
  destination,
  nights,
  guests,
  budget,
  pace,
  interests,
  vibes,
  maxDistanceKm,
  preferredActivities,
  stays,
  center,
}) {
  const prefs = normalizePreferences({
    destination,
    interests,
    vibes,
    budget,
    nightsCount: nights.length,
    guests,
    maxDistanceKm,
    preferredActivities,
    pace,
  });

  // 1. Fetch Places & Weather
  const [nearbyRes, weather] = center
    ? await Promise.all([
        fetchNearbyPlaces(center.lat, center.lng, prefs.maxDistanceMeters),
        fetchWeatherForecast(center.lat, center.lng),
      ])
    : [{ places: [], source: "None" }, null];

  const fetchedPlaces = nearbyRes.places || [];

  // 2. Filter by user interests, distance, budget, and preferred activities
  const filteredPlaces = filterPlacesByPreferences(fetchedPlaces, prefs);

  // 3. Rank strictly matching places
  const rankedPlaces = rankPlacesByMatch(filteredPlaces, prefs);

  // 4. Optimize routes into day clusters minimizing zigzagging
  const leadStay = stays[0] || null;
  const dayCount = Math.min(7, Math.max(1, nights.length));
  const perDayCount = prefs.pace === "Packed" ? 4 : prefs.pace === "Relaxed" ? 2 : 3;
  const routedDays = optimizeRouteIntoDays(rankedPlaces, center, dayCount, perDayCount, leadStay);

  // 5. Generate Day-by-Day Itinerary
  const days = [];
  let totalRouteKm = 0;

  for (let d = 0; d < dayCount; d++) {
    const { ordered, routeDistanceKm } = routedDays[d] || { ordered: [], routeDistanceKm: 0 };
    totalRouteKm += routeDistanceKm;

    const items = [];
    if (d === 0 && leadStay) {
      items.push({
        time: "14:00",
        duration: "1 hour",
        title: `Check in at ${leadStay.title}`,
        category: "Stay",
        location: `${leadStay.location}, ${leadStay.country}`,
        notes: `Available for your dates at ₹${Number(leadStay.price || 0).toLocaleString("en-IN")}/night.`,
        status: "Suggested",
        matchScore: 100,
        matchedInterests: [],
        distanceLabel: "0 km",
      });
    }

    ordered.forEach((p, idx) => {
      items.push({
        time: timeForSlot(idx, p.bestTimeSlot),
        duration: p.category === "Food & Dining" ? "1.5 hours" : "2 hours",
        title: p.name,
        category: p.matchedInterests?.[0] || p.category,
        location: p.address || prefs.destination,
        notes: `${p.kind} · ${p.legDistanceLabel} from previous stop (${p.distanceLabel} from stay) · ${p.matchScore}% match (${p.source}).`,
        status: "Suggested",
        matchScore: p.matchScore,
        matchedInterests: p.matchedInterests || [],
        distanceLabel: p.distanceLabel,
        lat: p.lat,
        lng: p.lng,
      });
    });

    if (items.length === 0) {
      items.push({
        time: "10:00",
        duration: "2 hours",
        title: `No close ${prefs.interestLabels[0]} venues found within ${prefs.maxDistanceKm} km — widen distance or check top landmarks`,
        category: prefs.interestLabels[0] || "Discovery",
        location: prefs.destination,
        notes: `Strict interest filtering avoided unrelated places outside your selected preferences.`,
        status: "Suggested",
        matchScore: 0,
        matchedInterests: [],
        distanceLabel: "-",
      });
    }

    const dayForecast = weather?.daily?.find((w) => w.date === nights[d]) || weather?.daily?.[d];
    const themeBase = prefs.interestLabels[d % Math.max(1, prefs.interestLabels.length)] || "Personalized Discovery";

    days.push({
      day: d + 1,
      date: nights[d] || "",
      theme: d === 0 ? `Arrival & ${themeBase}` : themeBase,
      routeDistanceKm,
      weatherNote: dayForecast
        ? `${dayForecast.condition} (${dayForecast.minC}°C–${dayForecast.maxC}°C, ${dayForecast.precipPct}% rain)`
        : "",
      items,
    });
  }

  return {
    prefs,
    weather,
    days,
    rankedPlaces,
    pipelineStats: {
      fetchedCount: fetchedPlaces.length,
      filteredCount: filteredPlaces.length,
      selectedCount: routedDays.reduce((s, r) => s + r.ordered.length, 0),
      totalRouteKm: Number(totalRouteKm.toFixed(1)),
      interests: prefs.interestLabels,
      maxDistanceKm: prefs.maxDistanceKm,
      placeSource: nearbyRes.source || "OpenStreetMap",
    },
  };
}

module.exports = {
  INTEREST_OPTIONS,
  INTEREST_LABEL_BY_ID,
  normalizePreferences,
  filterPlacesByPreferences,
  rankPlacesByMatch,
  optimizeRouteIntoDays,
  generatePersonalizedItinerary,
};
