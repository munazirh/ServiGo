const nativeBcrypt = require("bcrypt");
const bcryptjs = require("bcryptjs");

const BCRYPT_COST = 12;
const MAX_CONCURRENT_BCRYPT = Number(process.env.MAX_CONCURRENT_BCRYPT || 24);

let activeOps = 0;

async function withConcurrencyGate(fn) {
  if (activeOps >= MAX_CONCURRENT_BCRYPT) {
    const err = new Error("Authentication service is busy. Please retry shortly.");
    err.status = 503;
    err.code = "AUTH_BUSY";
    err.retryAfterSec = 2;
    throw err;
  }
  activeOps += 1;
  try {
    return await fn();
  } finally {
    activeOps -= 1;
  }
}

async function hashPassword(password, rounds = BCRYPT_COST) {
  return withConcurrencyGate(() => nativeBcrypt.hash(String(password), rounds));
}

async function comparePassword(password, hash) {
  const cleanHash = String(hash || "");
  if (!cleanHash) return false;
  return withConcurrencyGate(async () => {
    try {
      return await nativeBcrypt.compare(String(password), cleanHash);
    } catch {
      return bcryptjs.compare(String(password), cleanHash);
    }
  });
}

function getHashRounds(hash) {
  try {
    return nativeBcrypt.getRounds(String(hash || ""));
  } catch {
    try {
      return bcryptjs.getRounds(String(hash || ""));
    } catch {
      return 0;
    }
  }
}

// Pre-computed dummy cost-12 hash used for constant-time comparison when user does not exist
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKxGhu5f5u2N6J4z7lF8H2o9M0rP1qS2tU3vW";

module.exports = {
  BCRYPT_COST,
  DUMMY_BCRYPT_HASH,
  hashPassword,
  comparePassword,
  getHashRounds,
};
