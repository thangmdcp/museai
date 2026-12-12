"use strict";
function createStandardAccess() {
  const check = () => ({ valid: true, standard: true, expiresAt: null });
  return { check, refresh: async () => check(), activate: async () => check() };
}
module.exports = { createStandardAccess };
