const geoCache = new Map();
const nearbyCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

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

function classifyOsmTags(tags = {}) {
  if (tags.tourism && ["attraction", "museum", "viewpoint", "gallery", "theme_park"].includes(tags.tourism)) {
    return { category: "Attractions", kind: tags.tourism, icon: "fa-solid fa-camera" };
  }
  if (tags.leisure === "park" || tags.natural === "beach") {
    return { category: "Attractions", kind: tags.leisure || tags.natural, icon: "fa-solid fa-tree" };
  }
  if (tags.amenity && ["restaurant", "cafe"].includes(tags.amenity)) {
    return { category: "Food & Dining", kind: tags.amenity, icon: "fa-solid fa-utensils" };
  }
  if (
    tags.railway === "station" ||
    tags.railway === "subway_entrance" ||
    tags.aeroway === "aerodrome" ||
    tags.amenity === "bus_station"
  ) {
    return { category: "Transit", kind: tags.railway || tags.aeroway || tags.amenity, icon: "fa-solid fa-train-subway" };
  }
  if (tags.amenity && ["hospital", "pharmacy"].includes(tags.amenity)) {
    return { category: "Essentials", kind: tags.amenity, icon: "fa-solid fa-kit-medical" };
  }
  if (tags.shop === "supermarket") {
    return { category: "Essentials", kind: "supermarket", icon: "fa-solid fa-basket-shopping" };
  }
  return null;
}

async function fetchOverpass(lat, lng, radiusMeters) {
  const r = Math.min(2500, radiusMeters);
  const query = `[out:json][timeout:6];(node(around:${r},${lat},${lng})["tourism"~"attraction|museum|viewpoint|gallery"]["name"];node(around:${r},${lat},${lng})["amenity"~"restaurant|cafe|hospital|pharmacy"]["name"];node(around:${r},${lat},${lng})["railway"~"station|subway_entrance"]["name"];node(around:${r},${lat},${lng})["shop"="supermarket"]["name"];);out body 30;`;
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
      6500
    );
    const places = [];
    for (const el of data.elements || []) {
      const name = (el.tags && el.tags.name ? el.tags.name : "").trim();
      if (!name || el.lat == null || el.lon == null) continue;
      const meta = classifyOsmTags(el.tags);
      if (!meta) continue;
      const dist = haversineMeters(lat, lng, el.lat, el.lon);
      places.push({
        name,
        category: meta.category,
        kind: meta.kind,
        icon: meta.icon,
        lat: el.lat,
        lng: el.lon,
        distanceMeters: dist,
        distanceLabel: formatDistance(dist),
        address: el.tags["addr:street"] || el.tags.cuisine || "",
      });
    }
    return places;
  } catch {
    return null;
  }
}

async function fetchWikiLandmarks(lat, lng, radiusMeters) {
  const r = Math.min(10000, Math.max(3000, radiusMeters));
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat}|${lng}&gsradius=${r}&gslimit=12&format=json`;
    const data = await fetchJsonWithTimeout(
      url,
      { headers: { "User-Agent": "WanderlustTravelApp/1.0" } },
      4500
    );
    return (data?.query?.geosearch || [])
      .filter((item) => !/congressional district|census-designated|zip code/i.test(item.title || ""))
      .map((item) => {
      const dist = Math.round(item.dist || haversineMeters(lat, lng, item.lat, item.lon));
      return {
        name: item.title,
        category: "Attractions",
        kind: "landmark",
        icon: "fa-solid fa-landmark",
        lat: item.lat,
        lng: item.lon,
        distanceMeters: dist,
        distanceLabel: formatDistance(dist),
        address: "Verified landmark",
      };
    });
  } catch {
    return null;
  }
}

async function fetchNearbyPlaces(lat, lng, radiusMeters = 3500) {
  if (lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
    return { places: [], source: "OpenStreetMap Overpass API", unavailable: true };
  }

  const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)},${radiusMeters}`;
  const cached = nearbyCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.val;
  }

  const [osmPlaces, wikiPlaces] = await Promise.all([
    fetchOverpass(lat, lng, radiusMeters),
    fetchWikiLandmarks(lat, lng, radiusMeters),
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
    places: deduped.slice(0, 24),
    source: sources.join(" & ") || "External lookup unavailable",
    fetchedAt: new Date().toISOString(),
    unavailable: osmPlaces === null && wikiPlaces === null,
  };
  if (!val.unavailable) {
    nearbyCache.set(key, { val, ts: Date.now() });
  }
  return val;
}

module.exports = {
  geocodeLocation,
  resolveCoordinates,
  fetchNearbyPlaces,
};
