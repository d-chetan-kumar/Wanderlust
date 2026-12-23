const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const Listing = require("../models/listing.js");
const TravelPlan = require("../models/travelPlan.js");
const { setFlash, isMemoryMode } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");
const { toDateStr, getTodayStr, enumerateNights } = require("../utils/dates.js");
const { isRangeAvailable } = require("../utils/availability.js");
const { geocodeLocation, resolveCoordinates, fetchNearbyPlaces } = require("../utils/places.js");

function ownerFilter(req) {
  return req.user ? { user: req.user._id } : { guestKey: req.guestKey };
}

function ownsPlan(plan, req) {
  if (!plan) return false;
  if (req.user && plan.user && String(plan.user) === String(req.user._id)) return true;
  if (req.guestKey && plan.guestKey && plan.guestKey === req.guestKey) return true;
  return false;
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

  // Filter strictly against real date-wise availability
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

function buildGroundedDays({ destination, nights, pace, vibes, stays, places }) {
  const attractions = places.filter((p) => p.category === "Attractions");
  const dining = places.filter((p) => p.category === "Food & Dining");
  const transit = places.filter((p) => p.category === "Transit");

  const leadStay = stays[0];
  const dayCount = Math.min(7, Math.max(1, nights.length));
  const perDayCount = pace === "Packed" ? 4 : pace === "Relaxed" ? 2 : 3;

  const days = [];
  let attrIdx = 0;
  let foodIdx = 0;

  for (let d = 0; d < dayCount; d++) {
    const items = [];
    const dateStr = nights[d] || "";

    if (d === 0) {
      if (transit[0]) {
        items.push({
          time: "11:30",
          duration: "1 hour",
          title: `Arrive near ${transit[0].name}`,
          category: "Transit",
          location: destination,
          notes: `${transit[0].distanceLabel} from stay area (${transit[0].kind}).`,
          status: "Suggested",
        });
      }
      items.push({
        time: "14:00",
        duration: "1 hour",
        title: leadStay ? `Check in at ${leadStay.title}` : `Check in at your ${destination} stay`,
        category: "Stay",
        location: leadStay ? `${leadStay.location}, ${leadStay.country}` : destination,
        notes: leadStay
          ? `Available for your dates at ₹${Number(leadStay.price || 0).toLocaleString("en-IN")}/night.`
          : "Settle in and review local check-in notes.",
        status: "Suggested",
      });
    }

    while (items.length < perDayCount) {
      if (attrIdx < attractions.length) {
        const p = attractions[attrIdx++];
        items.push({
          time: items.length === 0 ? "09:30" : items.length === 1 ? "14:30" : "17:00",
          duration: "2 hours",
          title: p.name,
          category: p.category,
          location: p.address || destination,
          notes: `${p.kind} · ${p.distanceLabel} away (OpenStreetMap).`,
          status: "Suggested",
        });
      } else if (foodIdx < dining.length) {
        const f = dining[foodIdx++];
        items.push({
          time: items.length === 1 ? "13:00" : "19:30",
          duration: "1.5 hours",
          title: f.name,
          category: f.category,
          location: f.address || destination,
          notes: `${f.kind} · ${f.distanceLabel} away (OpenStreetMap).`,
          status: "Suggested",
        });
      } else {
        items.push({
          time: items.length === 0 ? "10:00" : "16:30",
          duration: "2 hours",
          title: `Explore ${destination} local neighborhoods (${vibes[0] || "Discovery"})`,
          category: "Exploration",
          location: destination,
          notes: "Flexible time slot based on your trip pace.",
          status: "Suggested",
        });
      }
    }

    if (foodIdx < dining.length && items.every((i) => i.category !== "Food & Dining")) {
      const f = dining[foodIdx++];
      items.push({
        time: "19:30",
        duration: "1.5 hours",
        title: f.name,
        category: f.category,
        location: f.address || destination,
        notes: `${f.kind} · ${f.distanceLabel} away (OpenStreetMap).`,
        status: "Suggested",
      });
    }

    days.push({
      day: d + 1,
      date: dateStr,
      theme: d === 0 ? "Arrival & Check-in" : d === dayCount - 1 ? "Final Highlights" : `${vibes[d % Math.max(1, vibes.length)] || "Explore"} Day`,
      items,
    });
  }

  return days;
}

async function maybeEnhanceWithAi({ destination, nights, guests, budget, vibes, pace, stays, places }) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey) return null;

  const groundedContext = {
    destination,
    dates: nights,
    guests,
    budgetInr: budget,
    vibes,
    pace,
    availableStays: stays.map((s) => ({
      title: s.title,
      location: `${s.location}, ${s.country}`,
      pricePerNightInr: s.price,
    })),
    realNearbyPlaces: places.slice(0, 15).map((p) => ({
      name: p.name,
      category: p.category,
      distance: p.distanceLabel,
    })),
  };

  const prompt = `You are Wanderlust AI Travel Companion. Create a realistic ${nights.length}-day itinerary using ONLY the real places and stays provided in context (do not invent venue names). Return valid JSON with keys: "summary" (string), "days" (array of { "day": number, "date": string, "theme": string, "items": [{ "time": string, "duration": string, "title": string, "category": string, "location": string, "notes": string, "status": "Suggested" }] }). Context: ${JSON.stringify(groundedContext)}`;

  try {
    if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed.days) && parsed.days.length) {
            return { source: "ai-gemini", summary: parsed.summary || "", days: parsed.days };
          }
        }
      }
    }

    if (openaiKey) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed.days) && parsed.days.length) {
            return { source: "ai-openai", summary: parsed.summary || "", days: parsed.days };
          }
        }
      }
    }
  } catch {
    // Fall back cleanly to grounded deterministic planner
  }
  return null;
}

async function generateCompanionReply({ plan, message, stays }) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (geminiKey || openaiKey) {
    const prompt = `You are the Wanderlust AI Travel Companion helping plan a trip to ${plan.destination} (${plan.checkIn} to ${plan.checkOut}, ${plan.guests} guests, ₹${plan.budget} budget). Available matching stays: ${JSON.stringify(stays.map((s) => ({ title: s.title, price: s.price, location: s.location })))}. Current itinerary days: ${JSON.stringify(plan.days)}. Answer the user's question concisely and accurately without inventing unavailable stays or unverified prices. User question: ${message}`;
    try {
      if (geminiKey) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) return text.trim();
        }
      }
      if (openaiKey) {
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content;
          if (text) return text.trim();
        }
      }
    } catch {
      // Fallback below
    }
  }

  // Grounded response from real DB stays and itinerary
  const q = message.toLowerCase();
  if (/stay|hotel|villa|room|price|cost|budget/.test(q)) {
    if (stays.length) {
      const top = stays[0];
      return `For ${plan.checkIn} to ${plan.checkOut}, ${stays.length} available stay(s) match ${plan.destination}. Top pick: "${top.title}" in ${top.location} at ₹${Number(top.price || 0).toLocaleString("en-IN")}/night (available on all selected nights).`;
    }
    return `Your target budget is ₹${Number(plan.budget || 0).toLocaleString("en-IN")} across ${(plan.days || []).length} day(s). Click "Open in Budget" to itemize accommodation, 18% GST, food, and transport.`;
  }
  const allItems = (plan.days || []).flatMap((d) => d.items || []);
  const food = allItems.find((i) => i.category === "Food & Dining");
  const attr = allItems.find((i) => i.category === "Attractions");
  if (/food|eat|restaurant|cafe|dinner/.test(q) && food) {
    return `From grounded OpenStreetMap data nearby, you can check out ${food.title} (${food.notes}).`;
  }
  if (attr) {
    return `For ${plan.destination}, your itinerary includes ${attr.title} (${attr.notes}). You can add or remove stops anytime using "+ Add activity".`;
  }
  return `Your ${plan.destination} plan covers ${(plan.days || []).length} day(s) with a ${plan.pace} pace. Ask about available stays, nearby dining, or budget breakdown!`;
}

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
    if (isMemoryMode()) {
      plans = memoryStore
        .getState()
        .travelPlans.filter((p) => ownsPlan(p, req))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else {
      plans = await TravelPlan.find(ownerFilter(req)).sort({ createdAt: -1 }).lean();
    }

    let activePlan = planId ? plans.find((p) => String(p._id) === String(planId)) : plans[0] || null;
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
      defaults: {
        checkIn: toDateStr(dIn),
        checkOut: toDateStr(dOut),
      },
      hasAiKey: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
    });
  })
);

// Generate New Grounded / AI Travel Plan
router.post(
  "/planner/generate",
  wrapAsync(async (req, res) => {
    const { destination, checkIn, checkOut, guests = 2, budget = 25000, pace = "Moderate" } = req.body;
    let vibes = req.body.vibes;
    if (typeof vibes === "string") vibes = [vibes];
    if (!Array.isArray(vibes) || !vibes.length) vibes = ["Cultural Immersion", "Food & Drink"];

    const dest = (destination || "").trim();
    const today = getTodayStr();
    const nights = enumerateNights(checkIn, checkOut, 14);
    if (!dest || !nights || !nights.length || toDateStr(checkIn) < today) {
      setFlash(res, "error", "Enter a destination and valid future check-in/check-out dates (max 14 nights).");
      return res.redirect("/planner");
    }

    const numGuests = Math.max(1, Number(guests || 2));
    const numBudget = Math.max(0, Number(budget || 25000));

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
    const nearbyResult = center ? await fetchNearbyPlaces(center.lat, center.lng, 4500) : { places: [] };
    const places = nearbyResult.places || [];

    const aiPlan = await maybeEnhanceWithAi({
      destination: dest,
      nights,
      guests: numGuests,
      budget: numBudget,
      vibes,
      pace,
      stays,
      places,
    });

    const days = aiPlan
      ? aiPlan.days
      : buildGroundedDays({ destination: dest, nights, pace, vibes, stays, places });

    const source = aiPlan ? aiPlan.source : "grounded-planner";
    const summary =
      (aiPlan && aiPlan.summary) ||
      `Planned ${nights.length} night(s) in ${dest} with ${stays.length} available stay match(es) and ${places.length} grounded local place(s).`;

    const initialMessages = [
      {
        role: "user",
        text: `Plan a ${nights.length}-night ${pace.toLowerCase()} trip to ${dest} for ${numGuests} guest(s) with a ₹${numBudget.toLocaleString("en-IN")} budget.`,
        createdAt: new Date(),
      },
      {
        role: "assistant",
        text: summary,
        createdAt: new Date(),
      },
    ];

    const payload = {
      ...(req.user ? { user: req.user._id } : { guestKey: req.guestKey }),
      destination: dest,
      checkIn: toDateStr(checkIn),
      checkOut: toDateStr(checkOut),
      guests: numGuests,
      budget: numBudget,
      vibes,
      pace,
      source,
      summary,
      days,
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

    setFlash(res, "success", `Itinerary generated for ${dest}!`);
    res.redirect(`/planner?planId=${planId}`);
  })
);

// Companion Chat Follow-up
router.post(
  "/planner/:id/chat",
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

    const reply = await generateCompanionReply({ plan, message, stays });
    plan.messages.push({ role: "user", text: message, createdAt: new Date() });
    plan.messages.push({ role: "assistant", text: reply, createdAt: new Date() });

    if (!isMemoryMode()) await plan.save();
    res.redirect(`/planner?planId=${id}`);
  })
);

// Add custom activity item to a day
router.post(
  "/planner/:id/items",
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
      });
      if (!isMemoryMode()) await plan.save();
      setFlash(res, "success", `Added "${title.trim()}" to Day ${idx + 1}.`);
    }
    res.redirect(`/planner?planId=${id}`);
  })
);

// Delete itinerary item
router.delete(
  "/planner/:id/items/:dayIdx/:itemIdx",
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

module.exports = router;
