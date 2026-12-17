// api/sce/router.js — Lab SCE (guía práctica Sophos Certified Engineer sobre Sophos Fusion)
// Se monta en server.js con: app.use('/api/sce', require('./api/sce/router'));
const createLabRouter = require('../lab/createLabRouter');

module.exports = createLabRouter({
  prefix: 'sc',
  slug: 'sce',
  tag: 'SC',
  bucket: 'sc-evidence',
  cookie: 'sc_pid',
  codePrefix: 'SCE',
  finalBadge: 'SCE_COMPLETED',
  defaultCohort: process.env.SC_DEFAULT_COHORT || 'SCE-SC-ATC-2027'
});
