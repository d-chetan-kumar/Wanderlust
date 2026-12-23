const geoCache = new Map();
const nearbyCache = new Map();
const weatherCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

const WMO_LABELS = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  61: "Light rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Light snow",
  73: "Moderate snow",
  75: "Heavy snow",
  80: "Rain showers",
  81: "Moderate rain showers",
  82: "Heavy rain showers",
  95: "Thunderstorm",
};

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatDistance(meters) {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 7500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeLocation(locationText) {
  const key = String(locationText || "").trim().toLowerCase();
  if (!key) return null;
  const cached = geoCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.val;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(locationText)}`;
    const results = await fetchJsonWithTimeout(
      url,
      { headers: { "User-Agent": "WanderlustTravelApp/1.0" } },
      5000
    );
    if (results && results[0]) {
      const val = { lat: parseFloat(results[0].lat), lng: parseFloat(results[0].lon) };
      geoCache.set(key, { val, ts: Date.now() });
      return val;
    }
  } catch {
    // Geocoding unavailable
  }
  return null;
}

async function resolveCoordinates(listing) {
  if (listing?.geometry?.lat != null && listing?.geometry?.lng != null) {
    return { lat: Number(listing.geometry.lat), lng: Number(listing.geometry.lng) };
  }
  const loc = [listing?.location, listing?.country].filter(Boolean).join(", ");
  return geocodeLocation(loc);
}

function inferInterestsFromText(text = "") {
  const s = text.toLowerCase();
  const found = new Set();
  if (/trek|trail|hike|hiking|peak|mountain|canyon|climb|waterfall|cave|surf|kayak|raft|adventure|zip|paragl|dive/.test(s)) {
    found.add("adventure");
  }
  if (/monument|castle|fort|palace|ruins|museum|historic|heritage|memorial|arch|citadel|tower|statue|archaeolog|gallery/.test(s)) {
    found.add("historical");
  }
  if (/beach|cove|bay|lagoon|coast|island|park|lake|garden|forest|botanical|reserve|wildlife|nature|sanctuary|scenic|cliff/.test(s)) {
    found.add("beaches");
  }
  if (/market|bazaar|mall|shop|boutique|nightlife|bar|pub|club|lounge|plaza|arcade|district|square|souvenir|artisan/.test(s)) {
    found.add("shopping");
  }
  if (/restaurant|cafe|coffee|bistro|bakery|kitchen|food|dining|street food|winery|brewery|cuisine|theatre|cultural|opera|arts/.test(s)) {
    found.add("food");
  }
  if (/temple|church|cathedral|mosque|shrine|basilica|monastery|pagoda|synagogue|gurudwara|abbey|chapel|spiritual|ashram/.test(s)) {
    found.add("spiritual");
  }
  return Array.from(found);
}

function classifyOsmTags(tags = {}, name = "") {
  const interests = new Set(inferInterestsFromText(`${name} ${Object.values(tags).join(" ")}`));
  let category = null;
  let kind = "";
  let icon = "fa-solid fa-map-pin";
  let budgetTier = "budget";
  let bestTimeSlot = "any";

  if (tags.amenity === "place_of_worship" || tags.religion) {
    category = "Attractions";
    kind = tags.religion ? `${tags.religion} shrine` : "place of worship";
    icon = "fa-solid fa-place-of-worship";
    interests.add("spiritual");
    budgetTier = "free";
    bestTimeSlot = "morning";
  } else if (tags.historic) {
    category = "Attractions";
    kind = tags.historic;
    icon = "fa-solid fa-landmark";
    interests.add("historical");
    if (["temple", "church", "mosque", "shrine", "monastery"].includes(tags.historic)) {
      interests.add("spiritual");
    }
    budgetTier = "budget";
    bestTimeSlot = "morning";
  } else if (
    tags.natural &&
    ["beach", "bay", "coastline", "lake", "wood", "spring"].includes(tags.natural)
  ) {
    category = "Attractions";
    kind = tags.natural;
    icon = tags.natural === "beach" || tags.natural === "bay" ? "fa-solid fa-umbrella-beach" : "fa-solid fa-tree";
    interests.add("beaches");
    if (["waterfall", "cave_entrance", "peak", "cliff"].includes(tags.natural)) {
      interests.add("adventure");
    }
    budgetTier = "free";
    bestTimeSlot = "morning";
  } else if (
    (tags.natural && ["peak", "cliff", "waterfall", "cave_entrance"].includes(tags.natural)) ||
    tags.sport ||
    tags.tourism === "camp_site"
  ) {
    category = "Attractions";
    kind = tags.natural || tags.sport || tags.tourism;
    icon = "fa-solid fa-person-hiking";
    interests.add("adventure");
    if (tags.natural) interests.add("beaches");
    budgetTier = tags.sport ? "moderate" : "free";
    bestTimeSlot = "morning";
  } else if (tags.leisure && ["park", "nature_reserve", "garden"].includes(tags.leisure)) {
    category = "Attractions";
    kind = tags.leisure;
    icon = "fa-solid fa-tree";
    interests.add("beaches");
    budgetTier = "free";
    bestTimeSlot = "afternoon";
  } else if (tags.leisure && ["water_park", "sports_centre"].includes(tags.leisure)) {
    category = "Attractions";
    kind = tags.leisure;
    icon = "fa-solid fa-person-swimming";
    interests.add("adventure");
    budgetTier = "moderate";
    bestTimeSlot = "afternoon";
  } else if (tags.tourism && ["museum", "gallery", "artwork"].includes(tags.tourism)) {
    category = "Attractions";
    kind = tags.tourism;
    icon = "fa-solid fa-building-columns";
    interests.add("historical");
    interests.add("food");
    budgetTier = "budget";
    bestTimeSlot = "afternoon";
  } else if (tags.tourism && ["attraction", "viewpoint", "theme_park", "zoo", "aquarium"].includes(tags.tourism)) {
    category = "Attractions";
    kind = tags.tourism;
    icon = tags.tourism === "viewpoint" ? "fa-solid fa-binoculars" : "fa-solid fa-camera";
    if (tags.tourism === "viewpoint") interests.add("beaches");
    if (tags.tourism === "theme_park") interests.add("adventure");
    if (interests.size === 0) interests.add("historical");
    budgetTier = tags.tourism === "viewpoint" ? "free" : "moderate";
    bestTimeSlot = tags.tourism === "viewpoint" ? "evening" : "afternoon";
  } else if (tags.amenity && ["bar", "pub", "nightclub"].includes(tags.amenity)) {
    category = "Food & Dining";
    kind = tags.amenity;
    icon = "fa-solid fa-martini-glass";
    interests.add("shopping");
    budgetTier = tags.amenity === "nightclub" ? "premium" : "moderate";
    bestTimeSlot = "evening";
  } else if (tags.amenity && ["theatre", "cinema", "arts_centre"].includes(tags.amenity)) {
    category = "Attractions";
    kind = tags.amenity;
    icon = "fa-solid fa-masks-theater";
    interests.add("shopping");
    interests.add("food");
    budgetTier = "moderate";
    bestTimeSlot = "evening";
  } else if (tags.shop && ["mall", "department_store", "boutique", "craft", "gift"].includes(tags.shop)) {
    category = "Attractions";
    kind = tags.shop;
    icon = "fa-solid fa-bag-shopping";
    interests.add("shopping");
    budgetTier = tags.shop === "mall" || tags.shop === "boutique" ? "premium" : "moderate";
    bestTimeSlot = "evening";
  } else if (tags.amenity === "marketplace") {
    category = "Attractions";
    kind = "marketplace";
    icon = "fa-solid fa-store";
    interests.add("shopping");
    interests.add("food");
    budgetTier = "budget";
    bestTimeSlot = "evening";
  } else if (tags.amenity && ["restaurant", "cafe", "food_court", "ice_cream"].includes(tags.amenity)) {
    category = "Food & Dining";
    kind = tags.amenity;
    icon = tags.amenity === "cafe" ? "fa-solid fa-mug-hot" : "fa-solid fa-utensils";
    interests.add("food");
    budgetTier = tags.amenity === "restaurant" ? "moderate" : "budget";
    bestTimeSlot = tags.amenity === "cafe" ? "morning" : "evening";
  } else if (
    tags.railway === "station" ||
    tags.railway === "subway_entrance" ||
    tags.aeroway === "aerodrome" ||
    tags.amenity === "bus_station"
  ) {
    category = "Transit";
    kind = tags.railway || tags.aeroway || tags.amenity;
    icon = "fa-solid fa-train-subway";
    budgetTier = "budget";
    bestTimeSlot = "morning";
  } else if (tags.amenity && ["hospital", "pharmacy"].includes(tags.amenity)) {
    category = "Essentials";
    kind = tags.amenity;
    icon = "fa-solid fa-kit-medical";
    budgetTier = "budget";
  } else if (tags.shop === "supermarket") {
    category = "Essentials";
    kind = "supermarket";
    icon = "fa-solid fa-basket-shopping";
    budgetTier = "budget";
  }

  if (!category) return null;
  return {
    category,
    kind,
    icon,
    interests: Array.from(interests),
    budgetTier,
    bestTimeSlot,
  };
}

async function fetchOverpass(lat, lng, radiusMeters) {
  const r = Math.max(1000, Math.min(15000, Number(radiusMeters) || 5000));
  const query = `[out:json][timeout:8];(
    node(around:${r},${lat},${lng})["tourism"~"attraction|museum|viewpoint|gallery|artwork|theme_park|zoo|aquarium|camp_site"]["name"];
    node(around:${r},${lat},${lng})["historic"]["name"];
    node(around:${r},${lat},${lng})["natural"~"beach|bay|peak|cliff|waterfall|cave_entrance|lake"]["name"];
    node(around:${r},${lat},${lng})["leisure"~"park|nature_reserve|garden|water_park"]["name"];
    node(around:${r},${lat},${lng})["amenity"~"restaurant|cafe|place_of_worship|bar|pub|nightclub|marketplace|theatre|arts_centre|hospital|pharmacy"]["name"];
    node(around:${r},${lat},${lng})["shop"~"mall|department_store|boutique|craft|gift|supermarket"]["name"];
    node(around:${r},${lat},${lng})["railway"~"station|subway_entrance"]["name"];
  );out body 75;`;
  try {
    const data = await fetchJsonWithTimeout(
      "https://overpass-api.de/api/interpreter",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "WanderlustTravelApp/1.0",
        },
        body: `data=${encodeURIComponent(query)}`,
      },
      7500
    );
    const places = [];
    for (const el of data.elements || []) {
      const name = (el.tags && el.tags.name ? el.tags.name : "").trim();
      if (!name || el.lat == null || el.lon == null) continue;
      const meta = classifyOsmTags(el.tags, name);
      if (!meta) continue;
      const dist = haversineMeters(lat, lng, el.lat, el.lon);
      places.push({
        name,
        category: meta.category,
        kind: meta.kind,
        icon: meta.icon,
        interests: meta.interests,
        budgetTier: meta.budgetTier,
        bestTimeSlot: meta.bestTimeSlot,
        tagsText: `${name} ${meta.kind} ${el.tags.cuisine || ""} ${el.tags.religion || ""} ${el.tags.historic || ""}`.toLowerCase(),
        lat: el.lat,
        lng: el.lon,
        distanceMeters: dist,
        distanceLabel: formatDistance(dist),
        address: el.tags["addr:street"] || el.tags.cuisine || "",
        source: "OpenStreetMap",
      });
    }
    return places;
  } catch {
    return null;
  }
}

async function fetchWikiLandmarks(lat, lng, radiusMeters) {
  const r = Math.min(10000, Math.max(3000, Number(radiusMeters) || 5000));
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat}|${lng}&gsradius=${r}&gslimit=25&format=json`;
    const data = await fetchJsonWithTimeout(
      url,
      { headers: { "User-Agent": "WanderlustTravelApp/1.0" } },
      5000
    );
    return (data?.query?.geosearch || [])
      .filter((item) => !/congressional district|census-designated|zip code|high school|elementary school/i.test(item.title || ""))
      .map((item) => {
        const dist = Math.round(item.dist || haversineMeters(lat, lng, item.lat, item.lon));
        const inferred = inferInterestsFromText(item.title);
        const interests = inferred.length ? inferred : ["historical"];
        return {
          name: item.title,
          category: "Attractions",
          kind: "landmark",
          icon: "fa-solid fa-landmark",
          interests,
          budgetTier: "budget",
          bestTimeSlot: interests.includes("shopping") ? "evening" : "afternoon",
          tagsText: `${item.title} landmark ${interests.join(" ")}`.toLowerCase(),
          lat: item.lat,
          lng: item.lon,
          distanceMeters: dist,
          distanceLabel: formatDistance(dist),
          address: "Verified landmark",
          source: "Wikipedia Geosearch",
        };
      });
  } catch {
    return null;
  }
}

async function fetchNearbyPlaces(lat, lng, radiusMeters = 5000) {
  if (lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
    return { places: [], source: "OpenStreetMap Overpass API", unavailable: true };
  }

  const r = Math.max(1000, Math.min(15000, Number(radiusMeters) || 5000));
  const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)},${r}`;
  const cached = nearbyCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.val;
  }

  const [osmPlaces, wikiPlaces] = await Promise.all([
    fetchOverpass(lat, lng, r),
    fetchWikiLandmarks(lat, lng, r),
  ]);

  const combined = [...(osmPlaces || []), ...(wikiPlaces || [])];
  const seen = new Set();
  const deduped = [];
  for (const p of combined) {
    const k = p.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(p);
  }
  deduped.sort((a, b) => a.distanceMeters - b.distanceMeters);

  const sources = [];
  if (osmPlaces !== null) sources.push("OpenStreetMap");
  if (wikiPlaces !== null) sources.push("Wikipedia Geosearch");

  const val = {
    places: deduped.slice(0, 60),
    source: sources.join(" & ") || "External lookup unavailable",
    fetchedAt: new Date().toISOString(),
    unavailable: osmPlaces === null && wikiPlaces === null,
  };
  if (!val.unavailable) {
    nearbyCache.set(key, { val, ts: Date.now() });
  }
  return val;
}

async function fetchWeatherForecast(lat, lng) {
  if (lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
    return null;
  }
  const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.val;
  }
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7&timezone=auto`;
    const data = await fetchJsonWithTimeout(url, {}, 5000);
    const current = data.current
      ? {
          tempC: Math.round(data.current.temperature_2m),
          condition: WMO_LABELS[data.current.weather_code] || "Mild conditions",
          windKmh: Math.round(data.current.wind_speed_10m || 0),
        }
      : null;
    const daily = (data.daily?.time || []).map((date, idx) => ({
      date,
      minC: Math.round(data.daily.temperature_2m_min?.[idx] ?? 20),
      maxC: Math.round(data.daily.temperature_2m_max?.[idx] ?? 28),
      precipPct: Math.round(data.daily.precipitation_probability_max?.[idx] ?? 0),
      condition: WMO_LABELS[data.daily.weather_code?.[idx]] || "Clear",
    }));
    const val = { current, daily, source: "Open-Meteo", timezone: data.timezone || "UTC" };
    weatherCache.set(key, { val, ts: Date.now() });
    return val;
  } catch {
    return null;
  }
}

module.exports = {
  haversineMeters,
  formatDistance,
  geocodeLocation,
  resolveCoordinates,
  fetchNearbyPlaces,
  fetchWeatherForecast,
};
