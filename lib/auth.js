const { signValue } = require("./utils");

function createAdminCookie(secret, ttlMs = 1000 * 60 * 60 * 12) {
  const expiresAt = Date.now() + ttlMs;
  const payload = String(expiresAt);
  const signature = signValue(payload, secret);
  return `${payload}.${signature}`;
}

function verifyAdminCookie(cookieValue, secret) {
  if (!cookieValue || !secret) {
    return false;
  }

  const [payload, signature] = cookieValue.split(".");
  if (!payload || !signature) {
    return false;
  }

  return signValue(payload, secret) === signature && Number(payload) > Date.now();
}

function parseCookies(headerValue = "") {
  return headerValue.split(";").reduce((accumulator, part) => {
    const [key, ...rest] = part.trim().split("=");
    if (!key) {
      return accumulator;
    }
    accumulator[key] = decodeURIComponent(rest.join("="));
    return accumulator;
  }, {});
}

function requireAdmin(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const isValid = verifyAdminCookie(cookies.filmera_admin, process.env.SESSION_SECRET || "dev-secret");
  if (!isValid) {
    return res.status(401).json({ error: "Admin authentication required." });
  }
  return next();
}

module.exports = {
  createAdminCookie,
  requireAdmin
};
