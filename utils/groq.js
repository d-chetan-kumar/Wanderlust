const { formatDistance } = require("./places.js");

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

function hasGroqKey() {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim());
}

function getGroqModel() {
  return (process.env.GROQ_MODEL || "llama-3.3-70b-versatile").trim();
}

async function callGroqChat({ messages, temperature = 0.35, maxTokens = 900, jsonMode = false }) {
  const apiKey = (process.env.GROQ_API_KEY || "").trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const body = {
      model: getGroqModel(),
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    };

    const res = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;

    if (jsonMode) {
      try {
        return JSON.parse(content);
      } catch {
        return null;
      }
    }
    return String(content).trim();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function enhanceItinerarySummaryWithGroq({ destination, days, stays, weather, prefs }) {
  if (!hasGroqKey()) return null;

  const compactDays = days.map((d) => ({
    day: d.day,
    date: d.date,
    routeDistanceKm: d.routeDistanceKm,
    stops: (d.items || []).map((i) => ({ title: i.title, category: i.category, time: i.time })),
  }));

  const prompt = {
    destination,
    interests: prefs.interestLabels,
    pace: prefs.pace,
    budgetInr: prefs.totalBudget,
    weather: weather?.current || null,
    availableStaysCount: stays.length,
    leadStay: stays[0] ? { title: stays[0].title, pricePerNightInr: stays[0].price } : null,
    days: compactDays,
  };

  const parsed = await callGroqChat({
    jsonMode: true,
    maxTokens: 450,
    messages: [
      {
        role: "system",
        content:
          'You are Wanderlust AI Travel Planner. Given route-optimized stops from OpenStreetMap and available stays, write JSON: {"summary": "<2 concise sentences highlighting matched interests, route optimization, and stay/weather fit>", "dayThemes": ["<short theme per day>"]}. Never invent new venues.',
      },
      { role: "user", content: JSON.stringify(prompt) },
    ],
  });

  if (!parsed || typeof parsed.summary !== "string") return null;
  return {
    source: "groq-personalized",
    summary: parsed.summary.trim(),
    dayThemes: Array.isArray(parsed.dayThemes) ? parsed.dayThemes : [],
  };
}

function buildGroundedChatFallback({ message, context }) {
  const q = message.toLowerCase();
  const { destination, stays = [], places = [], weather, expensesEstimate, activePlan, authenticated } = context;
  const parts = [];

  // Itinerary modification detection when user explicitly requests edits
  let itineraryAction = null;
  if (activePlan) {
    const addMatch = message.match(/add\s+(.+?)(?:\s+to\s+day\s*(\d+))?$/i);
    const removeMatch = message.match(/(?:remove|delete)\s+(.+?)(?:\s+from\s+day\s*(\d+))?$/i);
    if (addMatch) {
      const title = addMatch[1].replace(/^["']|["']$/g, "").trim();
      const dayNumber = Number(addMatch[2] || 1);
      if (title.length >= 2) {
        itineraryAction = {
          type: "add_item",
          dayNumber,
          time: "16:30",
          title,
          category: "Activity",
          notes: "Added via Travel Chatbot",
        };
      }
    } else if (removeMatch) {
      itineraryAction = {
        type: "remove_item",
        dayNumber: removeMatch[2] ? Number(removeMatch[2]) : null,
        titleMatch: removeMatch[1].replace(/^["']|["']$/g, "").trim(),
      };
    }
  }

  if (itineraryAction) {
    if (!authenticated) {
      parts.push("Please log in so I can modify and save changes to your itinerary.");
      return { reply: parts.join(" "), itineraryAction: null, provider: "grounded-travel-assistant", model: "live-travel-apis" };
    }
    if (itineraryAction.type === "add_item") {
      parts.push(`Added "${itineraryAction.title}" to Day ${itineraryAction.dayNumber} of your ${activePlan.destination} itinerary.`);
      return { reply: parts.join(" "), itineraryAction, provider: "grounded-travel-assistant", model: "live-travel-apis" };
    }
    if (itineraryAction.type === "remove_item") {
      parts.push(`Updated your ${activePlan.destination} itinerary to remove items matching "${itineraryAction.titleMatch}".`);
      return { reply: parts.join(" "), itineraryAction, provider: "grounded-travel-assistant", model: "live-travel-apis" };
    }
  }

  if (/cost|expense|budget|price|spend|estimate|how much/.test(q) && expensesEstimate) {
    parts.push(
      `Estimated ${expensesEstimate.nights}-night trip budget${destination ? ` for ${destination}` : ""}: Stay ₹${expensesEstimate.stayTotal.toLocaleString("en-IN")} (incl. 12% fee & 18% GST), Food ~₹${expensesEstimate.foodEstimate.toLocaleString("en-IN")}, Local Transport ~₹${expensesEstimate.transportEstimate.toLocaleString("en-IN")}, Activities ~₹${expensesEstimate.activitiesEstimate.toLocaleString("en-IN")} → Total ~₹${expensesEstimate.estimatedTotal.toLocaleString("en-IN")}.`
    );
  }

  if (/weather|rain|temp|climate|forecast/.test(q) && weather?.current) {
    const today = weather.daily?.[0];
    parts.push(
      `Live weather${destination ? ` in ${destination}` : ""}: ${weather.current.tempC}°C (${weather.current.condition}, wind ${weather.current.windKmh} km/h).` +
        (today ? ` Forecast range ${today.minC}°C–${today.maxC}°C with ${today.precipPct}% rain probability.` : "")
    );
  }

  if (/stay|hotel|villa|room|book|accommodation|resort/.test(q) || (!parts.length && stays.length && !/place|attract|visit|food|eat|do|tim/.test(q))) {
    if (stays.length) {
      const top = stays.slice(0, 3).map(
        (s) => `"${s.title}" in ${s.location} (₹${Number(s.price || 0).toLocaleString("en-IN")}/night, up to ${s.maxGuests || 2} guests)`
      );
      parts.push(`Available Wanderlust stays${destination ? ` near ${destination}` : ""}: ${top.join("; ")}.`);
    } else if (destination) {
      parts.push(`I didn't find an exact Wanderlust stay match in "${destination}" right now — try browsing all stays or adjusting your dates.`);
    }
  }

  if (/place|attract|visit|sight|trek|beach|temple|shop|night|food|eat|cafe|restaurant|do|activity|tim|route/.test(q) || !parts.length) {
    if (places.length) {
      const topPlaces = places.slice(0, 4).map(
        (p) => `${p.name} (${p.kind}, ${p.distanceLabel || formatDistance(p.distanceMeters || 0)}, best in ${p.bestTimeSlot || "daytime"})`
      );
      parts.push(`Top grounded spots${destination ? ` around ${destination}` : ""} from OpenStreetMap: ${topPlaces.join("; ")}.`);
    } else if (stays.length) {
      parts.push(`Top available stay: "${stays[0].title}" in ${stays[0].location}, ${stays[0].country} at ₹${Number(stays[0].price || 0).toLocaleString("en-IN")}/night.`);
    }
  }

  if (weather?.current && !/weather|rain|temp/.test(q) && parts.length) {
    parts.push(`Weather right now is ${weather.current.tempC}°C (${weather.current.condition}).`);
  }

  if (!parts.length) {
    parts.push(
      "Ask me about destinations, available Wanderlust stays, OpenStreetMap attractions & best visiting times, live weather, estimated travel costs, or ask me to update a saved itinerary!"
    );
  }

  return {
    reply: parts.join(" "),
    itineraryAction: null,
    provider: "grounded-travel-assistant",
    model: "live-travel-apis",
  };
}

async function runTravelChat({ message, history = [], context }) {
  if (!hasGroqKey()) {
    return buildGroundedChatFallback({ message, context });
  }

  const systemPrompt = `You are Wanderlust AI Travel Concierge. Help travelers discover destinations, suggest real available hotels/stays and tourist attractions, recommend places matching user interests, answer questions about estimated expenses and visiting timings, and help modify existing itineraries.

Strict grounding rules:
- Use ONLY the live stays, OpenStreetMap/Wikipedia places, Open-Meteo weather, and server expense estimates supplied in LIVE_CONTEXT. Never invent fake hotels, prices, or venues.
- If live stays/places for the asked destination aren't in context, give honest general travel advice for timings/etiquette while clearly stating live local listing/API availability.
- If the user asks to add/remove/modify an item in their activePlan AND context.authenticated is true, return an "itineraryAction" object. If context.authenticated is false and they ask to save/modify an itinerary, remind them to log in first and set itineraryAction to null.

Always reply with valid JSON matching:
{
  "reply": "<concise helpful answer with real prices in INR (₹) and distances>",
  "itineraryAction": null | {
    "type": "add_item",
    "dayNumber": 1,
    "time": "16:30",
    "title": "<stop title>",
    "category": "<category>",
    "notes": "<short note>"
  } | {
    "type": "remove_item",
    "dayNumber": null,
    "titleMatch": "<name substring to remove>"
  }
}`;

  const compactContext = {
    authenticated: context.authenticated,
    destination: context.destination || null,
    interests: context.interests || [],
    availableStays: (context.stays || []).slice(0, 5).map((s) => ({
      id: String(s._id),
      title: s.title,
      location: `${s.location}, ${s.country}`,
      pricePerNightInr: s.price,
      maxGuests: s.maxGuests || 2,
    })),
    osmPlaces: (context.places || []).slice(0, 12).map((p) => ({
      name: p.name,
      category: p.category,
      kind: p.kind,
      interests: p.matchedInterests || p.interests,
      distance: p.distanceLabel,
      bestTimeSlot: p.bestTimeSlot,
    })),
    weather: context.weather || null,
    expensesEstimate: context.expensesEstimate || null,
    activePlan: context.activePlan
      ? {
          id: String(context.activePlan._id),
          destination: context.activePlan.destination,
          checkIn: context.activePlan.checkIn,
          checkOut: context.activePlan.checkOut,
          days: (context.activePlan.days || []).map((d) => ({
            day: d.day,
            date: d.date,
            items: (d.items || []).map((i) => ({ title: i.title, time: i.time, category: i.category })),
          })),
        }
      : null,
  };

  const chatHistory = (Array.isArray(history) ? history : [])
    .slice(-6)
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
    .map((m) => ({ role: m.role, content: m.text.slice(0, 600) }));

  const parsed = await callGroqChat({
    jsonMode: true,
    temperature: 0.35,
    maxTokens: 700,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "system", content: `LIVE_CONTEXT: ${JSON.stringify(compactContext)}` },
      ...chatHistory,
      { role: "user", content: message },
    ],
  });

  if (!parsed || typeof parsed.reply !== "string") {
    return buildGroundedChatFallback({ message, context });
  }

  return {
    reply: parsed.reply.trim(),
    itineraryAction: parsed.itineraryAction || null,
    provider: "groq",
    model: getGroqModel(),
  };
}

module.exports = {
  hasGroqKey,
  getGroqModel,
  callGroqChat,
  enhanceItinerarySummaryWithGroq,
  runTravelChat,
};
