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
const SESSION_TTL_MS = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24)) * 60 * 60 * 1000;

// In-memory JWT revocation list for logged-out tokens until their natural expiry
const revokedTokens = new Map();

function purgeExpiredRevocations() {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(jti);
  }
}

function isSecureCookie(req) {
  return Boolean(
    process.env.VERCEL ||
      (req && (req.secure || req.headers?.["x-forwarded-proto"] === "https"))
  );
}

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

// Standard HS256 JWT signing (header.payload.signature) using Node crypto
function signJwt(payloadObj) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8").toString("base64url");
  const payload = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const signingInput = `${header}.${payload}`;
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(signingInput).digest("base64url");
  return `${signingInput}.${sig}`;
}

function verifyJwt(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sig] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(signingInput).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    if (header.alg !== "HS256") return null;
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!payload || !payload.exp || Date.now() > Number(payload.exp)) {
      return null;
    }
    if (payload.jti && revokedTokens.has(payload.jti)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function extractSessionToken(req, cookies) {
  const authHeader = req.headers?.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return cookies[SESSION_COOKIE] || "";
}

function setSessionCookie(res, user, req = null) {
  const now = Date.now();
  const token = signJwt({
    sub: String(user._id),
    userId: String(user._id),
    username: user.username,
    jti: crypto.randomBytes(12).toString("hex"),
    iat: now,
    exp: now + SESSION_TTL_MS,
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookie(req),
    maxAge: SESSION_TTL_MS,
  });
  return token;
}

function clearSessionCookie(res, req = null) {
  if (req) {
    const cookies = req.parsedCookies || parseCookies(req.headers.cookie);
    const token = extractSessionToken(req, cookies);
    const payload = verifyJwt(token);
    if (payload && payload.jti && payload.exp) {
      purgeExpiredRevocations();
      revokedTokens.set(payload.jti, Number(payload.exp));
    }
  }
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookie(req),
  });
}

function setFlash(res, type, message, req = null) {
  const payload = Buffer.from(JSON.stringify({ type, message }), "utf8").toString("base64url");
  res.cookie(FLASH_COOKIE, payload, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookie(req),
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
      secure: isSecureCookie(req),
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

  // Current user from verified, non-expired JWT (httpOnly cookie or Bearer header)
  res.locals.currUser = null;
  res.locals.wishlistIds = [];
  res.locals.sessionExpiresAt = null;
  res.locals.currentPath = req.path || "/listings";
  res.locals.searchQuery = req.query.q || "";
  res.locals.activeCategory = req.query.category || "";

  const rawSession = extractSessionToken(req, cookies);
  const sessionData = verifyJwt(rawSession);
  if (cookies[SESSION_COOKIE] && !sessionData) {
    res.clearCookie(SESSION_COOKIE);
  }
  const uid = sessionData && (sessionData.sub || sessionData.userId);
  if (uid) {
    try {
      const user = isMemoryMode()
        ? memoryStore.getState().users.find((u) => u._id === uid)
        : await User.findById(uid).select("username email fullName wishlist lastLoginAt loginCount createdAt");
      if (user) {
        req.user = user;
        req.sessionData = sessionData;
        res.locals.currUser = user;
        res.locals.sessionExpiresAt = sessionData.exp;
        res.locals.wishlistIds = (user.wishlist || []).map((id) => String(id));
      } else {
        res.clearCookie(SESSION_COOKIE);
      }
    } catch {
      // Proceed without user if lookup fails
    }
  }

  next();
}

function wantsJsonResponse(req) {
  if (req.originalUrl && req.originalUrl.startsWith("/api/")) return true;
  if (req.xhr) return true;
  const accept = req.headers.accept || "";
  return accept.includes("application/json") && !accept.includes("text/html");
}

function safeRedirectTarget(req) {
  if (req.method === "GET" && req.originalUrl && req.originalUrl.startsWith("/") && !req.originalUrl.startsWith("//")) {
    return req.originalUrl;
  }
  if (req.params && req.params.id && req.originalUrl.includes("/listings/")) {
    return `/listings/${req.params.id}`;
  }
  if (req.originalUrl.includes("/planner")) return "/planner";
  if (req.originalUrl.includes("/budget")) return "/budget";
  return "/listings";
}

function isLoggedIn(req, res, next) {
  if (!req.user) {
    const redirectPath = safeRedirectTarget(req);
    const loginUrl = `/login?redirect=${encodeURIComponent(redirectPath)}`;
    if (wantsJsonResponse(req)) {
      return res.status(401).json({
        error: "Authentication required. Please log in to continue.",
        requiresAuth: true,
        loginUrl,
      });
    }
    setFlash(res, "error", "Please log in to continue.");
    return res.redirect(loginUrl);
  }
  next();
}

function requireAuthApi(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: "Authentication required. Please log in to continue.",
      requiresAuth: true,
      loginUrl: `/login?redirect=${encodeURIComponent(safeRedirectTarget(req))}`,
    });
  }
  next();
}

module.exports = {
  isMemoryMode,
  SESSION_TTL_MS,
  setSessionCookie,
  clearSessionCookie,
  setFlash,
  attachLocals,
  isLoggedIn,
  requireAuthApi,
};
