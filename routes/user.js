const express = require("express");
const router = express.Router();

const wrapAsync = require("../utils/wrapAsync.js");
const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const { setSessionCookie, clearSessionCookie, setFlash } = require("../utils/auth.js");

router.get("/signup", (req, res) => {
  res.render("users/signup.ejs", { redirect: req.query.redirect || "/listings" });
});

router.post(
  "/signup",
  wrapAsync(async (req, res) => {
    const { username, email, password, redirect } = req.body;
    if (!username || !email || !password || password.length < 6) {
      setFlash(res, "error", "Provide username, email, and a password of at least 6 characters.");
      return res.redirect("/signup");
    }

    const existing = await User.findOne({
      $or: [{ username: username.trim() }, { email: email.trim().toLowerCase() }],
    });
    if (existing) {
      setFlash(res, "error", "Username or email is already registered.");
      return res.redirect("/signup");
    }

    const user = new User({
      username: username.trim(),
      email: email.trim().toLowerCase(),
    });
    user.setPassword(password);
    await user.save();

    setSessionCookie(res, user);
    setFlash(res, "success", `Welcome to Wanderlust, ${user.username}!`);
    const safeRedirect = redirect && redirect.startsWith("/") ? redirect : "/listings";
    res.redirect(safeRedirect);
  })
);

router.get("/login", (req, res) => {
  res.render("users/login.ejs", { redirect: req.query.redirect || "/listings" });
});

router.post(
  "/login",
  wrapAsync(async (req, res) => {
    const { username, password, redirect } = req.body;
    const identifier = (username || "").trim();
    const user = await User.findOne({
      $or: [{ username: identifier }, { email: identifier.toLowerCase() }],
    });

    if (!user || !user.verifyPassword(password || "")) {
      setFlash(res, "error", "Invalid username/email or password.");
      return res.redirect("/login");
    }

    setSessionCookie(res, user);
    setFlash(res, "success", `Welcome back, ${user.username}!`);
    const safeRedirect = redirect && redirect.startsWith("/") ? redirect : "/listings";
    res.redirect(safeRedirect);
  })
);

router.post("/logout", (req, res) => {
  clearSessionCookie(res);
  setFlash(res, "success", "You have logged out.");
  res.redirect("/listings");
});

router.get("/logout", (req, res) => {
  clearSessionCookie(res);
  setFlash(res, "success", "You have logged out.");
  res.redirect("/listings");
});

router.get(
  "/wishlists",
  wrapAsync(async (req, res) => {
    let savedListings = [];
    if (req.user) {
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
