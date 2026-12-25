const crypto = require("crypto");
const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const { setSessionCookie, clearSessionCookie, setFlash, isMemoryMode } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");

function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSafeRedirect(redirect) {
  if (typeof redirect === "string" && redirect.startsWith("/") && !redirect.startsWith("//")) {
    return redirect;
  }
  return "/listings";
}

router.get("/api/auth/me", (req, res) => {
  res.json({
    authenticated: Boolean(req.user),
    user: req.user
      ? {
          id: String(req.user._id),
          username: req.user.username,
          email: req.user.email,
          fullName: req.user.fullName || "",
          lastLoginAt: req.user.lastLoginAt || null,
          loginCount: req.user.loginCount || 1,
          createdAt: req.user.createdAt || null,
        }
      : null,
    expiresAt: res.locals.sessionExpiresAt || null,
  });
});

router.get("/signup", (req, res) => {
  res.render("users/signup.ejs", { redirect: normalizeSafeRedirect(req.query.redirect) });
});

router.post(
  "/signup",
  wrapAsync(async (req, res) => {
    const { username, email, fullName, password, redirect } = req.body;
    const safeRedirect = normalizeSafeRedirect(redirect);
    const wantsJson = req.headers.accept && req.headers.accept.includes("application/json");
    if (!username || !email || !password || password.length < 6) {
      if (wantsJson) {
        return res.status(400).json({ error: "Provide username, email, and a password of at least 6 characters." });
      }
      setFlash(res, "error", "Provide username, email, and a password of at least 6 characters.");
      return res.redirect(`/signup?redirect=${encodeURIComponent(safeRedirect)}`);
    }

    let user;
    const now = new Date();
    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    const usernameRx = new RegExp(`^${escapeRegex(cleanUsername)}$`, "i");

    if (isMemoryMode()) {
      const users = memoryStore.getState().users;
      const existing = users.find(
        (u) => usernameRx.test(u.username || "") || (u.email || "").toLowerCase() === cleanEmail
      );
      if (existing) {
        if (wantsJson) return res.status(409).json({ error: "Username or email is already registered." });
        setFlash(res, "error", "Username or email is already registered.");
        return res.redirect(`/signup?redirect=${encodeURIComponent(safeRedirect)}`);
      }
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = crypto.scryptSync(password, salt, 64).toString("hex");
      user = {
        _id: memoryStore.newRandomId(),
        username: cleanUsername,
        email: cleanEmail,
        fullName: (fullName || "").trim(),
        passwordSalt: salt,
        passwordHash: hash,
        wishlist: [],
        lastLoginAt: now,
        loginCount: 1,
        createdAt: now,
      };
      users.push(user);
    } else {
      const existing = await User.findOne({
        $or: [{ username: usernameRx }, { email: cleanEmail }],
      });
      if (existing) {
        if (wantsJson) return res.status(409).json({ error: "Username or email is already registered." });
        setFlash(res, "error", "Username or email is already registered.");
        return res.redirect(`/signup?redirect=${encodeURIComponent(safeRedirect)}`);
      }

      user = new User({
        username: cleanUsername,
        email: cleanEmail,
        fullName: (fullName || "").trim(),
        lastLoginAt: now,
        loginCount: 1,
      });
      user.setPassword(password);
      await user.save();
    }

    setSessionCookie(res, user, req);
    if (wantsJson) {
      return res.status(201).json({
        authenticated: true,
        user: {
          id: String(user._id),
          username: user.username,
          email: user.email,
          fullName: user.fullName || "",
          lastLoginAt: user.lastLoginAt,
          loginCount: user.loginCount,
        },
      });
    }
    setFlash(res, "success", `Welcome to Wanderlust, ${user.username}!`);
    res.redirect(safeRedirect);
  })
);

router.get("/login", (req, res) => {
  res.render("users/login.ejs", { redirect: normalizeSafeRedirect(req.query.redirect) });
});

router.post(
  "/login",
  wrapAsync(async (req, res) => {
    const { username, password, redirect } = req.body;
    const safeRedirect = normalizeSafeRedirect(redirect);
    const wantsJson = req.headers.accept && req.headers.accept.includes("application/json");
    const identifier = (username || "").trim();
    const idRx = identifier ? new RegExp(`^${escapeRegex(identifier)}$`, "i") : null;
    let user;
    let valid = false;
    if (isMemoryMode()) {
      user = memoryStore
        .getState()
        .users.find(
          (u) =>
            (idRx && idRx.test(u.username || "")) ||
            (u.email || "").toLowerCase() === identifier.toLowerCase()
        );
      if (user) {
        const hash = crypto.scryptSync(password || "", user.passwordSalt, 64);
        const stored = Buffer.from(user.passwordHash, "hex");
        valid = stored.length === hash.length && crypto.timingSafeEqual(stored, hash);
      }
    } else if (idRx) {
      user = await User.findOne({
        $or: [{ username: idRx }, { email: identifier.toLowerCase() }],
      });
      valid = Boolean(user && user.verifyPassword(password || ""));
    }

    if (!user || !valid) {
      if (wantsJson) return res.status(401).json({ error: "Invalid username/email or password." });
      setFlash(res, "error", "Invalid username/email or password.");
      return res.redirect(`/login?redirect=${encodeURIComponent(safeRedirect)}`);
    }

    // Atomically record login activity in MongoDB / memory store
    const loginNow = new Date();
    const nextCount = Number(user.loginCount || 0) + 1;
    user.lastLoginAt = loginNow;
    user.loginCount = nextCount;
    if (!isMemoryMode()) {
      await User.updateOne(
        { _id: user._id },
        { $set: { lastLoginAt: loginNow }, $inc: { loginCount: 1 } }
      );
    }

    setSessionCookie(res, user, req);
    if (wantsJson) {
      return res.json({
        authenticated: true,
        user: {
          id: String(user._id),
          username: user.username,
          email: user.email,
          fullName: user.fullName || "",
          lastLoginAt: user.lastLoginAt,
          loginCount: user.loginCount,
        },
      });
    }
    setFlash(res, "success", `Welcome back, ${user.username}!`);
    res.redirect(safeRedirect);
  })
);

router.post("/logout", (req, res) => {
  clearSessionCookie(res, req);
  if (req.headers.accept && req.headers.accept.includes("application/json")) {
    return res.json({ loggedOut: true });
  }
  setFlash(res, "success", "You have logged out.");
  res.redirect("/listings");
});

router.get("/logout", (req, res) => {
  clearSessionCookie(res, req);
  setFlash(res, "success", "You have logged out.");
  res.redirect("/listings");
});

router.get(
  "/wishlists",
  wrapAsync(async (req, res) => {
    let savedListings = [];
    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      const ids = req.user
        ? (req.user.wishlist || []).map(String)
        : String(req.query.ids || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
      savedListings = mem.listings
        .filter((l) => ids.includes(String(l._id)))
        .map((item) => {
          const obj = memoryStore.populateListing(item);
          const reviews = obj.reviews || [];
          return {
            ...obj,
            reviewCount: reviews.length,
            avgRating: reviews.length
              ? Number((reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviews.length).toFixed(2))
              : null,
          };
        });
    } else if (req.user) {
      const populatedUser = await User.findById(req.user._id).populate({
        path: "wishlist",
        populate: { path: "reviews", select: "rating" },
      });
      savedListings = (populatedUser?.wishlist || []).map((item) => {
        const obj = item.toObject();
        const reviews = obj.reviews || [];
        obj.reviewCount = reviews.length;
        obj.avgRating = reviews.length
          ? Number((reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviews.length).toFixed(2))
          : null;
        return obj;
      });
    } else if (req.query.ids) {
      const ids = String(req.query.ids)
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^[a-fA-F0-9]{24}$/.test(s));
      if (ids.length) {
        const raw = await Listing.find({ _id: { $in: ids } }).populate("reviews", "rating").lean();
        savedListings = raw.map((obj) => {
          const reviews = obj.reviews || [];
          return {
            ...obj,
            reviewCount: reviews.length,
            avgRating: reviews.length
              ? Number((reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviews.length).toFixed(2))
              : null,
          };
        });
      }
    }
    res.render("listings/wishlists.ejs", { savedListings });
  })
);

module.exports = router;
