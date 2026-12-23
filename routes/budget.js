const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const { TripBudget, EXPENSE_CATEGORIES } = require("../models/budget.js");
const Booking = require("../models/booking.js");
const { setFlash, isMemoryMode } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");

function ownerFilter(req) {
  return req.user ? { user: req.user._id } : { guestKey: req.guestKey };
}

function ownsBudget(budget, req) {
  if (!budget) return false;
  if (req.user && budget.user && String(budget.user) === String(req.user._id)) return true;
  if (req.guestKey && budget.guestKey && budget.guestKey === req.guestKey) return true;
  return false;
}

function summarizeBudget(budget) {
  const accommodationBase = Number(budget.accommodationCost || 0);
  const serviceFee = Number(budget.serviceFee || 0);
  const taxes = Number(budget.taxes || 0);
  const accommodationTotal = accommodationBase + serviceFee + taxes;

  const categoryTotals = {
    Accommodation: accommodationTotal,
    Food: 0,
    Transport: 0,
    Activities: 0,
    Shopping: 0,
    Misc: 0,
  };

  for (const exp of budget.expenses || []) {
    const cat = EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : "Misc";
    categoryTotals[cat] = (categoryTotals[cat] || 0) + Number(exp.amount || 0);
  }

  const totalSpent = Object.values(categoryTotals).reduce((s, v) => s + v, 0);
  const totalBudget = Number(budget.totalBudget || 0);
  const remaining = totalBudget - totalSpent;
  const pctUsed = totalBudget > 0 ? Math.min(100, Math.round((totalSpent / totalBudget) * 100)) : 0;

  const palette = {
    Accommodation: "#ff385c",
    Food: "#0ea5e9",
    Transport: "#10b981",
    Activities: "#f59e0b",
    Shopping: "#8b5cf6",
    Misc: "#64748b",
  };

  const slices = Object.entries(categoryTotals)
    .filter(([, amount]) => amount > 0)
    .map(([category, amount]) => ({
      category,
      amount,
      pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
      color: palette[category] || "#64748b",
    }));

  return {
    accommodationTotal,
    totalSpent,
    remaining,
    pctUsed,
    slices,
  };
}

// Budget Dashboard
router.get(
  "/budget",
  wrapAsync(async (req, res) => {
    const { budgetId, bookingId } = req.query;
    let budgets = [];
    let bookings = [];

    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      budgets = mem.budgets
        .filter((b) => ownsBudget(b, req))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      bookings = mem.bookings
        .filter((b) => b.status === "Confirmed")
        .map((b) => ({
          ...b,
          listing: mem.listings.find((l) => l._id === String(b.listing)) || null,
        }));
    } else {
      budgets = await TripBudget.find(ownerFilter(req)).sort({ createdAt: -1 }).lean();
      if (req.user) {
        bookings = await Booking.find({ user: req.user._id, status: "Confirmed" })
          .populate("listing")
          .sort({ createdAt: -1 })
          .lean();
      } else {
        const guestIds = (() => {
          try {
            return JSON.parse(req.parsedCookies?.wl_guest_bookings || "[]");
          } catch {
            return [];
          }
        })();
        if (Array.isArray(guestIds) && guestIds.length) {
          bookings = await Booking.find({ _id: { $in: guestIds }, status: "Confirmed" })
            .populate("listing")
            .sort({ createdAt: -1 })
            .lean();
        }
      }
    }

    // If bookingId is passed and no budget exists for it yet, auto-create one from the confirmed booking
    let activeBudget = null;
    if (bookingId) {
      activeBudget = budgets.find((b) => String(b.booking) === String(bookingId));
      if (!activeBudget) {
        const matchedBooking = bookings.find((b) => String(b._id) === String(bookingId));
        if (matchedBooking) {
          const baseStay = Number(matchedBooking.nightlyRate || 0) * Number(matchedBooking.nights || 1);
          const payload = {
            ...(req.user ? { user: req.user._id } : { guestKey: req.guestKey }),
            booking: matchedBooking._id,
            listing: matchedBooking.listing ? matchedBooking.listing._id : undefined,
            title: matchedBooking.listing ? `${matchedBooking.listing.title} Budget` : "Trip Budget",
            destination: matchedBooking.listing
              ? `${matchedBooking.listing.location}, ${matchedBooking.listing.country}`
              : "",
            totalBudget: Math.max(Number(matchedBooking.totalPrice || 0) + 6000, 15000),
            days: Number(matchedBooking.nights || 3),
            accommodationCost: baseStay,
            serviceFee: Number(matchedBooking.serviceFee || 0),
            taxes: Number(matchedBooking.taxes || 0),
            expenses: [],
          };

          if (isMemoryMode()) {
            activeBudget = { _id: memoryStore.newRandomId(), ...payload, createdAt: new Date() };
            memoryStore.getState().budgets.unshift(activeBudget);
          } else {
            const created = await new TripBudget(payload).save();
            activeBudget = created.toObject();
          }
          budgets.unshift(activeBudget);
        }
      }
    }

    if (!activeBudget && budgetId) {
      activeBudget = budgets.find((b) => String(b._id) === String(budgetId));
    }
    if (!activeBudget && budgets.length) {
      activeBudget = budgets[0];
    }

    // Seed an empty editable starter view object if user hasn't created one yet
    const summary = activeBudget
      ? summarizeBudget(activeBudget)
      : { accommodationTotal: 0, totalSpent: 0, remaining: 0, pctUsed: 0, slices: [] };

    res.render("budget/index.ejs", {
      budgets,
      activeBudget,
      summary,
      bookings,
      categories: EXPENSE_CATEGORIES,
    });
  })
);

// Create or update a TripBudget
router.post(
  "/budget",
  wrapAsync(async (req, res) => {
    const { budgetId, title, destination, totalBudget, days, accommodationCost } = req.body;
    const parsedTotal = Math.max(0, Number(totalBudget || 0));
    const parsedDays = Math.max(1, Number(days || 3));
    const parsedAccom = Math.max(0, Number(accommodationCost || 0));

    if (budgetId) {
      if (isMemoryMode()) {
        const b = memoryStore.getState().budgets.find((x) => x._id === budgetId);
        if (!ownsBudget(b, req)) throw new ExpressError(403, "Unauthorized");
        b.title = (title || b.title).trim();
        b.destination = (destination || "").trim();
        b.totalBudget = parsedTotal;
        b.days = parsedDays;
        await Promise.resolve();
        setFlash(res, "success", "Budget settings updated.");
        return res.redirect(`/budget?budgetId=${b._id}`);
      }
      const b = await TripBudget.findById(budgetId);
      if (!ownsBudget(b, req)) throw new ExpressError(403, "Unauthorized");
      b.title = (title || b.title).trim();
      b.destination = (destination || "").trim();
      b.totalBudget = parsedTotal;
      b.days = parsedDays;
      await b.save();
      setFlash(res, "success", "Budget settings updated.");
      return res.redirect(`/budget?budgetId=${b._id}`);
    }

    const payload = {
      ...(req.user ? { user: req.user._id } : { guestKey: req.guestKey }),
      title: (title || "My Trip Budget").trim(),
      destination: (destination || "").trim(),
      totalBudget: parsedTotal || 25000,
      days: parsedDays,
      accommodationCost: parsedAccom,
      serviceFee: 0,
      taxes: 0,
      expenses: [],
    };

    let createdId;
    if (isMemoryMode()) {
      const created = { _id: memoryStore.newRandomId(), ...payload, createdAt: new Date() };
      memoryStore.getState().budgets.unshift(created);
      createdId = created._id;
    } else {
      const created = await new TripBudget(payload).save();
      createdId = created._id;
    }

    setFlash(res, "success", "Trip budget created!");
    res.redirect(`/budget?budgetId=${createdId}`);
  })
);

// Add expense to a TripBudget
router.post(
  "/budget/:id/expenses",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const { title, category, amount, isEstimate } = req.body;
    const parsedAmount = Number(amount);
    if (!title || Number.isNaN(parsedAmount) || parsedAmount < 0) {
      setFlash(res, "error", "Provide an expense name and valid non-negative amount.");
      return res.redirect(`/budget?budgetId=${id}`);
    }

    const exp = {
      title: title.trim(),
      category: EXPENSE_CATEGORIES.includes(category) ? category : "Misc",
      amount: parsedAmount,
      isEstimate: isEstimate === "on" || isEstimate === "true",
      createdAt: new Date(),
    };

    if (isMemoryMode()) {
      const b = memoryStore.getState().budgets.find((x) => x._id === id);
      if (!ownsBudget(b, req)) throw new ExpressError(403, "Unauthorized");
      b.expenses.unshift({ _id: memoryStore.newRandomId(), ...exp });
      setFlash(res, "success", "Expense added.");
      return res.redirect(`/budget?budgetId=${id}`);
    }

    const b = await TripBudget.findById(id);
    if (!ownsBudget(b, req)) throw new ExpressError(403, "Unauthorized");
    b.expenses.unshift(exp);
    await b.save();
    setFlash(res, "success", "Expense added.");
    res.redirect(`/budget?budgetId=${id}`);
  })
);

// Delete expense
router.delete(
  "/budget/:id/expenses/:expenseId",
  wrapAsync(async (req, res) => {
    const { id, expenseId } = req.params;
    if (isMemoryMode()) {
      const b = memoryStore.getState().budgets.find((x) => x._id === id);
      if (!ownsBudget(b, req)) throw new ExpressError(403, "Unauthorized");
      b.expenses = b.expenses.filter((e) => String(e._id) !== expenseId);
      setFlash(res, "success", "Expense removed.");
      return res.redirect(`/budget?budgetId=${id}`);
    }

    const b = await TripBudget.findById(id);
    if (!ownsBudget(b, req)) throw new ExpressError(403, "Unauthorized");
    b.expenses = b.expenses.filter((e) => String(e._id) !== expenseId);
    await b.save();
    setFlash(res, "success", "Expense removed.");
    res.redirect(`/budget?budgetId=${id}`);
  })
);

module.exports = router;
