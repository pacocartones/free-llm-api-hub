// The weekly report of `npm run verify-quotes`: did each quoted passage still appear on its page when it was read again?
//
// It is a data file (data/quotes-report.json) written by a person's run on the server, committed through a normal pull request, and checked by
// validate.mjs; nothing regenerates it by itself.
// The report as data is a module of its own (lib/quotes-report-data.mjs); it is re-exported here so callers of this module
// keep working.
export { RESULTS, AMBER_DAYS, RED_DAYS, PERSISTENT_RUNS, verifyEntries, buildReport, buildJsonReport, humanReportLines, reportErrors, reportCoverage, reportAge } from './quotes-report-data.mjs';
