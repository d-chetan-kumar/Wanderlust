const Groq = require("groq-sdk");

const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const MODEL_CANDIDATES = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
];
let missingKeyWarned = false;
let resolvedModelCache = null;

class GroqConciergeError extends Error {
  constructor(statusCode, code, userMessage, detail = "") {
    super(userMessage);
    this.name = "GroqConciergeError";
    this.statusCode = statusCode;
    this.code = code;
    this.userMessage = userMessage;
    this.detail = detail;
  }
}

function getApiKey() {
  return (process.env.GROQ_API_KEY || "").trim();
}

function hasGroqKey() {
  return Boolean(getApiKey());
}

function getGroqModel() {
  return (process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL).trim();
}

async function resolveSupportedModel(client) {
  const configured = getGroqModel();
  if (
    resolvedModelCache &&
    resolvedModelCache.configured === configured &&
    Date.now() - resolvedModelCache.ts < 10 * 60 * 1000
  ) {
    return resolvedModelCache.model;
  }
  try {
    const list = await client.models.list();
    const available = new Set((list?.data || []).filter((m) => m.active !== false).map((m) => m.id));
    if (available.has(configured)) {
      resolvedModelCache = { configured, model: configured, ts: Date.now() };
      return configured;
    }
    const fallback = MODEL_CANDIDATES.find((m) => available.has(m));
    if (fallback) {
      console.warn(
        `[Wanderlust AI Concierge] Model "${configured}" is not enabled on this Groq account; automatically selecting supported model "${fallback}".`
      );
      resolvedModelCache = { configured, model: fallback, ts: Date.now() };
      return fallback;
    }
  } catch {
    // Let the actual chat call surface auth/rate/network errors cleanly
  }
  return configured;
}

function createGroqClient() {
  const apiKey = getApiKey();
  if (!apiKey) {
    if (!missingKeyWarned && process.env.NODE_ENV !== "test") {
      missingKeyWarned = true;
      console.warn(
        `[Wanderlust AI Concierge] GROQ_API_KEY is not configured. Add GROQ_API_KEY to your .env file or hosting Environment Variables to activate Groq (${getGroqModel()}).`
      );
    }
    throw new GroqConciergeError(
      503,
      "GROQ_NOT_CONFIGURED",
      "Wanderlust AI Concierge requires a Groq API key. Add GROQ_API_KEY to your server environment (.env or Vercel Environment Variables) and retry."
    );
  }

  return new Groq({
    apiKey,
    timeout: 20000,
    maxRetries: 1,
  });
}

function mapGroqSdkError(err) {
  if (err instanceof GroqConciergeError) return err;

  if (err instanceof Groq.AuthenticationError || err instanceof Groq.PermissionDeniedError) {
    console.error("[Groq Auth Error]", err.status, err.message);
    return new GroqConciergeError(
      502,
      "GROQ_AUTH_ERROR",
      "Groq API authentication failed on the server. Please verify GROQ_API_KEY."
    );
  }
  if (err instanceof Groq.RateLimitError) {
    console.warn("[Groq Rate Limit]", err.status, err.message);
    return new GroqConciergeError(
      429,
      "GROQ_RATE_LIMIT",
      "AI Concierge is temporarily rate-limited by Groq. Please wait a few seconds and ask again."
    );
  }
  if (err instanceof Groq.NotFoundError || err instanceof Groq.BadRequestError) {
    console.error("[Groq Model/Request Error]", err.status, err.message);
    return new GroqConciergeError(
      502,
      "GROQ_MODEL_OR_REQUEST_ERROR",
      `Groq rejected the request for model "${getGroqModel()}". Please verify GROQ_MODEL is supported for your account.`,
      err.message
    );
  }
  if (err instanceof Groq.APIConnectionTimeoutError || err?.name === "AbortError") {
    console.error("[Groq Timeout]", err.message);
    return new GroqConciergeError(
      504,
      "GROQ_TIMEOUT",
      "The AI service took too long to respond. Please try your question again."
    );
  }
  if (err instanceof Groq.APIConnectionError || err instanceof Groq.APIError) {
    console.error("[Groq API Error]", err.status, err.message);
    return new GroqConciergeError(
      502,
      "GROQ_API_ERROR",
      "Unable to reach Groq AI right now. Please try again shortly.",
      err.message
    );
  }

  console.error("[Groq Unexpected Error]", err);
  return new GroqConciergeError(
    502,
    "GROQ_UNKNOWN_ERROR",
    "Something went wrong while generating your AI response. Please try again."
  );
}

const CONCIERGE_TOOLS = [
  {
    type: "function",
    function: {
      name: "search_listings",
      description:
        "Search Wanderlust's real MongoDB accommodation listings by destination, category, budget/price range, guest capacity, and optional check-in/checkout dates (verifies live per-night Inventory availability).",
      parameters: {
        type: "object",
        properties: {
          destination: {
            type: ["string", "null"],
            description: "City, region, or country (e.g. 'Malibu', 'Florence', 'Tokyo', 'Goa'). Leave null/empty to browse all top stays.",
          },
          category: {
            type: ["string", "null"],
            description:
              "Optional stay category from: Trending, Beachfront, Rooms, Iconic Cities, Mountains, Amazing Pools, Castles, Camping, Farms, Arctic, Domes, Boats. Only set if the user specifically requests a type. Leave null/empty for general requests like 'book a room'.",
          },
          minPrice: { type: ["number", "null"], description: "Minimum nightly rate in INR (₹)." },
          maxPrice: { type: ["number", "null"], description: "Maximum nightly rate in INR (₹)." },
          guests: { type: ["number", "null"], description: "Minimum guest capacity required." },
          checkIn: { type: ["string", "null"], description: "Check-in date YYYY-MM-DD (must be today or future)." },
          checkOut: { type: ["string", "null"], description: "Exclusive checkout date YYYY-MM-DD (must be after checkIn)." },
          sortBy: {
            type: ["string", "null"],
            description: "One of: relevance, price_asc, price_desc, rating_desc. Use 'price_asc' for budget stays or 'rating_desc' for top-rated recommendations.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_listing_availability",
      description:
        "Check live per-night Inventory availability and calculate exact accommodation pricing (base + 12% service fee + 18% GST) for a specific Wanderlust listing ID and date range.",
      parameters: {
        type: "object",
        properties: {
          listingId: { type: "string", description: "The 24-char listing ID." },
          checkIn: { type: "string", description: "Check-in date YYYY-MM-DD." },
          checkOut: { type: "string", description: "Exclusive checkout date YYYY-MM-DD." },
          guests: { type: ["number", "null"], description: "Guest count." },
        },
        required: ["listingId", "checkIn", "checkOut"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_nearby_places",
      description:
        "Fetch grounded nearby tourist attractions, restaurants, transit, and essentials from OpenStreetMap Overpass API and Wikipedia Geosearch around a destination or listing.",
      parameters: {
        type: "object",
        properties: {
          destination: { type: ["string", "null"], description: "City or location name." },
          listingId: { type: ["string", "null"], description: "Optional Wanderlust listing ID." },
          interests: {
            type: ["array", "null"],
            items: { type: "string" },
            description: "Interest IDs or labels (adventure, historical, beaches, shopping, food, spiritual).",
          },
          maxDistanceKm: { type: ["number", "null"], description: "Search radius in km (1 to 15)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_weather",
      description:
        "Fetch live Open-Meteo current weather and 7-day forecast (temperature, condition, wind, rain probability) for any destination or Wanderlust listing.",
      parameters: {
        type: "object",
        properties: {
          destination: { type: ["string", "null"], description: "City or destination name." },
          listingId: { type: ["string", "null"], description: "Optional listing ID." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "estimate_trip_expenses",
      description:
        "Calculate accommodation charges from actual Wanderlust listing prices (with 12% service fee and 18% GST) alongside clearly labelled food, transport, and activity cost estimates.",
      parameters: {
        type: "object",
        properties: {
          destination: { type: ["string", "null"] },
          listingId: { type: ["string", "null"] },
          nights: { type: ["number", "null"] },
          guests: { type: ["number", "null"] },
          budgetTier: { type: ["string", "null"], description: "Optional: budget, moderate, or luxury." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_itinerary",
      description:
        "Run Wanderlust's personalized OSM itinerary pipeline (filter -> rank -> nearest-neighbor route optimize) paired with date-checked available stays. Can save when save=true for logged-in users.",
      parameters: {
        type: "object",
        properties: {
          destination: { type: "string", description: "Trip destination." },
          checkIn: { type: ["string", "null"], description: "Check-in YYYY-MM-DD." },
          checkOut: { type: ["string", "null"], description: "Checkout YYYY-MM-DD." },
          nights: { type: ["number", "null"], description: "Number of days/nights if exact dates weren't provided (default 3)." },
          guests: { type: ["number", "null"] },
          budget: { type: ["number", "null"], description: "Total budget in INR." },
          pace: { type: ["string", "null"], description: "One of: Relaxed, Moderate, Packed." },
          interests: {
            type: ["array", "null"],
            items: { type: "string" },
            description: "Interests: adventure, historical, beaches, shopping, food, spiritual.",
          },
          preferredActivities: { type: ["string", "null"] },
          maxDistanceKm: { type: ["number", "null"] },
          save: { type: ["boolean", "null"], description: "Set true to save to user's account (requires login)." },
        },
        required: ["destination"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_user_trips_and_plans",
      description:
        "Retrieve the logged-in user's real Wanderlust bookings (upcoming, previous, cancelled) and saved itineraries.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "modify_saved_itinerary",
      description:
        "Add or remove an activity on a logged-in user's saved TravelPlan itinerary.",
      parameters: {
        type: "object",
        properties: {
          planId: { type: ["string", "null"], description: "Saved TravelPlan ID (optional if activePlan is loaded)." },
          action: { type: "string", enum: ["add_item", "remove_item"] },
          dayNumber: { type: ["number", "null"], description: "1-based day number." },
          time: { type: ["string", "null"], description: "24h or HH:MM time slot, e.g. '16:30'." },
          title: { type: ["string", "null"], description: "Activity title for add_item." },
          category: { type: ["string", "null"], description: "Category label." },
          notes: { type: ["string", "null"], description: "Short note." },
          titleMatch: { type: ["string", "null"], description: "Title substring to match for remove_item." },
        },
        required: ["action"],
      },
    },
  },
];

async function verifyGroqModelAccess() {
  const client = createGroqClient();
  const configured = getGroqModel();
  try {
    const list = await client.models.list();
    const models = (list?.data || []).filter((m) => m.active !== false).map((m) => m.id);
    const activeModel = await resolveSupportedModel(client);
    return {
      ok: true,
      configuredModel: configured,
      resolvedModel: activeModel,
      supported: models.includes(configured) || models.includes(activeModel),
      availableModelsCount: models.length,
    };
  } catch (err) {
    throw mapGroqSdkError(err);
  }
}

async function enhanceItinerarySummaryWithGroq({ destination, days, stays, weather, prefs }) {
  if (!hasGroqKey()) {
    console.info("[Wanderlust Planner] GROQ_API_KEY not configured; using deterministic personalized itinerary summary.");
    return null;
  }

  let client;
  try {
    client = createGroqClient();
    const model = await resolveSupportedModel(client);
    const compactDays = days.map((d) => ({
      day: d.day,
      date: d.date,
      routeDistanceKm: d.routeDistanceKm,
      stops: (d.items || []).map((i) => ({ title: i.title, category: i.category, time: i.time })),
    }));

    const completion = await client.chat.completions.create({
      model,
      temperature: 0.3,
      max_tokens: 1500,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'You are Wanderlust AI Travel Planner. Given route-optimized stops from OpenStreetMap and available stays, return JSON: {"summary": "<2 concise sentences highlighting matched interests, route distance, and stay/weather fit>", "dayThemes": ["<short theme per day>"]}. Never invent new venues.',
        },
        {
          role: "user",
          content: JSON.stringify({
            destination,
            interests: prefs.interestLabels,
            pace: prefs.pace,
            budgetInr: prefs.totalBudget,
            weather: weather?.current || null,
            availableStaysCount: stays.length,
            leadStay: stays[0] ? { title: stays[0].title, pricePerNightInr: stays[0].price } : null,
            days: compactDays,
          }),
        },
      ],
    });

    const content = completion?.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed.summary !== "string") return null;

    return {
      source: `groq-${model}`,
      summary: parsed.summary.trim(),
      dayThemes: Array.isArray(parsed.dayThemes) ? parsed.dayThemes : [],
    };
  } catch (err) {
    const mapped = mapGroqSdkError(err);
    console.warn("[Wanderlust Planner Groq Warning]", mapped.code, mapped.userMessage);
    return null;
  }
}

async function runTravelChat({ message, history = [], pageContext = {}, executeTool }) {
  const client = createGroqClient();
  const model = await resolveSupportedModel(client);

  const systemPrompt = `You are Wanderlust AI Concierge, a warm, precise, helpful hospitality and travel assistant for Wanderlust (a vacation-stay and travel-planning platform).

Today's date on server: ${pageContext.todayStr} (${pageContext.weekdayName}).
Auth status: ${pageContext.authenticated ? `Logged in as @${pageContext.username}` : "Guest (not logged in)"}.
${pageContext.currentListing ? `User is currently viewing listing: ${JSON.stringify(pageContext.currentListing)}` : ""}
${pageContext.activePlan ? `User has active itinerary open: ${JSON.stringify(pageContext.activePlan)}` : ""}

CRITICAL GROUNDING & MANDATORY TOOL RULES:
1. You do NOT know live weather, Wanderlust property records, availability, nearby OSM places, or exact INR quotes from memory. Whenever a user asks about stays/rooms/hotels, availability, weather, nearby places/attractions, trip cost/budget/estimates, bookings, or itineraries, you MUST call the corresponding tool(s) FIRST (you can call multiple tools in parallel, e.g. both get_weather and estimate_trip_expenses). Never answer live travel queries without calling tools first!
2. NEVER invent property titles, nightly prices, ratings, availability, or addresses. ALWAYS call search_listings or check_listing_availability to inspect actual Wanderlust database records.
3. When the user wants to book a room or stay recommendations:
   - Always call search_listings first (pass any destination, category, maxPrice, guests, or dates they mentioned; or call without destination so you see top real stays across Wanderlust).
   - If destination, check-in/checkout dates, guest count, or budget are missing, share helpful initial options/locations if relevant AND naturally ask follow-up questions for the missing details (e.g., destination, check-in & checkout dates, guests, approximate budget).
   - If checkIn & checkOut are provided, ONLY recommend stays where availableForDates is true! Include real prices in INR (₹), ratings, location, and clickable Wanderlust links (/listings/<id>).
   - If no properties in the database match the user's exact request (e.g., an unlisted city or overly tight price/guests filter), state honestly that no matching Wanderlust listing was found right now and suggest relaxing filters or trying available destinations returned by the tool.
4. For weather, attractions, expenses, and itineraries:
   - Call get_weather (Open-Meteo), get_nearby_places (OpenStreetMap + Wikipedia), estimate_trip_expenses, or generate_itinerary.
   - Whenever the user asks about trip cost, expenses, or budget, ALWAYS call estimate_trip_expenses so exact 12% service fee + 18% GST and structured expense breakdowns are returned.
   - Resolve relative dates like "next weekend" or "tomorrow" using Today's date (${pageContext.todayStr}).
   - In expense answers, clearly separate confirmed/quoted Accommodation (base stay + 12% service fee + 18% GST) from Estimated Food, Transport, and Activities.
   - If user asks to modify or save an itinerary while logged out, inform them clearly that they need to log in first (without claiming it was saved).
5. Keep replies clear, conversational, well-structured, and concise (avoid giant Markdown tables).`;

  const priorMessages = (Array.isArray(history) ? history : [])
    .slice(-8)
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string" && m.text.trim())
    .map((m) => ({
      role: m.role,
      content: m.text.trim().slice(0, 1200),
    }));

  const messages = [
    { role: "system", content: systemPrompt },
    ...priorMessages,
    { role: "user", content: message },
  ];

  const collector = {
    stays: [],
    places: [],
    weather: null,
    expensesEstimate: null,
    itineraryPreview: null,
    savedPlan: null,
    itineraryUpdated: false,
    actionSummary: null,
    requiresAuthForSave: false,
    toolsUsed: [],
  };

  try {
    for (let round = 0; round < 4; round++) {
      const response = await client.chat.completions.create({
        model,
        messages,
        tools: CONCIERGE_TOOLS,
        tool_choice: "auto",
        temperature: 0.15,
        max_tokens: 1800,
      });

      const choice = response?.choices?.[0];
      const msg = choice?.message;
      if (!msg) {
        throw new GroqConciergeError(502, "GROQ_EMPTY_RESPONSE", "Received an empty response from Groq AI.");
      }

      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (toolCalls.length === 0) {
        const text = (msg.content || "").trim();
        if (!text) {
          throw new GroqConciergeError(502, "GROQ_EMPTY_RESPONSE", "Groq returned an empty reply.");
        }
        return {
          reply: text,
          provider: "groq",
          model,
          ...collector,
        };
      }

      messages.push({
        role: "assistant",
        content: msg.content || "",
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        const fnName = tc?.function?.name;
        let fnArgs = {};
        try {
          fnArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          fnArgs = {};
        }
        collector.toolsUsed.push(fnName);

        let toolResult;
        try {
          toolResult = await executeTool(fnName, fnArgs, collector);
        } catch (toolErr) {
          toolResult = { error: toolErr.message || "Tool execution failed." };
        }

        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult),
        });
      }
    }

    // Final synthesis pass if 4 tool rounds elapsed without plain text reply
    const finalResp = await client.chat.completions.create({
      model,
      messages,
      temperature: 0.35,
      max_tokens: 1600,
    });
    const finalText = (finalResp?.choices?.[0]?.message?.content || "").trim();
    if (!finalText) {
      throw new GroqConciergeError(502, "GROQ_EMPTY_RESPONSE", "Unable to finalize response from Groq AI.");
    }
    return {
      reply: finalText,
      provider: "groq",
      model,
      ...collector,
    };
  } catch (err) {
    throw mapGroqSdkError(err);
  }
}

module.exports = {
  GroqConciergeError,
  hasGroqKey,
  getGroqModel,
  verifyGroqModelAccess,
  enhanceItinerarySummaryWithGroq,
  runTravelChat,
};
