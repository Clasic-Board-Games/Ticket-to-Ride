# Map generators (reference)

These are the one-off scripts that produced `tools/maps/*.json`. They are kept for the record; the JSON files are the
source of truth and `npm run maps` (tools/export-maps.mjs) turns them into the TypeScript map modules.

* `cities.js` built the Coast to Coast map (78 US cities, neighbouring-city routes that don't cross) from `us-atlas`
  (US Census, public domain) projected with d3-geo's Albers USA.
* `mapgen.js` built Old World, Seven Seas, Little USA and Haunted Hollow from `world-atlas` (Natural Earth, public
  domain) and hand-placed city lists.

They read and write fixed paths under `/tmp` and expect `d3-geo`, `topojson-client`, `us-atlas` and `world-atlas`
installed there. Change those hard-coded paths before running them again.
