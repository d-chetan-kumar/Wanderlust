const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/user.js");
const memoryStore = require("./memoryStore.js");

function isMemoryMode() {
  return mongoose.connection.readyState !== 1;
}

const SESSION_SECRET = process.env.SESSION_SECRET || "wanderlust-airbnb-clone-secret-key";
const SESSION_COOKIE = "wl_session";
const FLASH_COOKIE = "wl_flash";
const GUEST_KEY_COOKIE = "wl_guest_id";

function parseCookies(cookieHeader = "") {
  const cookies = {};
  if (!cookieHeader) return cookies;
  cookieHeader.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  });
  return cookies;
}

function signPayload(payloadObj) {
  const data = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifyPayload(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function setSessionCookie(res, user) {
  const token = signPayload({
    userId: String(user._id),
    username: user.username,
    iat: Date.now(),
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(process.env.VERCEL),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE);
}

function setFlash(res, type, message) {
  const payload = Buffer.from(JSON.stringify({ type, message }), "utf8").toString("base64url");
  res.cookie(FLASH_COOKIE, payload, {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(process.env.VERCEL),
    maxAge: 60 * 1000,
  });
}

async function attachLocals(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  req.parsedCookies = cookies;

  let guestKey = cookies[GUEST_KEY_COOKIE];
  if (!guestKey || !/^[a-f0-9]{24}$/.test(guestKey)) {
    guestKey = crypto.randomBytes(12).toString("hex");
    res.cookie(GUEST_KEY_COOKIE, guestKey, {
      httpOnly: true,
      sameSite: "lax",
      secure: Boolean(process.env.VERCEL),
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
  req.guestKey = guestKey;

  // One-time flash message
  res.locals.success = null;
  res.locals.error = null;
  if (cookies[FLASH_COOKIE]) {
    try {
      const flash = JSON.parse(Buffer.from(cookies[FLASH_COOKIE], "base64url").toString("utf8"));
      if (flash.type === "success") res.locals.success = flash.message;
      if (flash.type === "error") res.locals.error = flash.message;
    } catch {
      // Ignore malformed flash cookie
    }
    res.clearCookie(FLASH_COOKIE);
  }

  // Current user from signed cookie
  res.locals.currUser = null;
  res.locals.wishlistIds = [];
  res.locals.currentPath = req.path || "/listings";
  res.locals.searchQuery = req.query.q || "";
  res.locals.activeCategory = req.query.category || "";

  const sessionData = verifyPayload(cookies[SESSION_COOKIE]);
  if (sessionData && sessionData.userId) {
    try {
      const user = isMemoryMode()
        ? memoryStore.getState().users.find((u) => u._id === sessionData.userId)
        : await User.findById(sessionData.userId).select("username email wishlist");
      if (user) {
        req.user = user;
        res.locals.currUser = user;
        res.locals.wishlistIds = (user.wishlist || []).map((id) => String(id));
      }
    } catch {
      // Proceed without user if lookup fails
    }
  }

  next();
}

function isLoggedIn(req, res, next) {
  if (!req.user) {
    setFlash(res, "error", "Please log in to continue.");
    const redirectTo = encodeURIComponent(req.originalUrl || "/listings");
    return res.redirect(`/login?redirect=${redirectTo}`);
  }
  next();
}

module.exports = {
  isMemoryMode,
  setSessionCookie,
  clearSessionCookie,
  setFlash,
  attachLocals,
  isLoggedIn,
};
