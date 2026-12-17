// api/endpoint/router.js — Endpoint CTF (Sophos Endpoint · EDR/XDR)
// Se monta en server.js con: app.use('/api/endpoint', require('./api/endpoint/router'));
const createLabRouter = require('../lab/createLabRouter');

module.exports = createLabRouter({
  prefix: 'ep',
  slug: 'endpoint',
  tag: 'EP',
  bucket: 'ep-evidence',
  cookie: 'ep_pid',
  codePrefix: 'SEP',
  finalBadge: 'RANSOMWARE_SLAYER',
  defaultCohort: process.env.EP_DEFAULT_COHORT || 'SCE-EP-ATC-2027'
});
