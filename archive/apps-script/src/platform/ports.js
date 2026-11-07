'use strict';
// The platform ports (ARCHITECTURE §0.2, slice 1-003): the method names each adapter must offer, and the platform limits they share.
// Data only. A service gets a port as an argument; the Node tests give it an in-memory fake (tests/fakes), the web app gives it the
// Apps Script adapter. Both are checked against the same contract (tests/platform/contracts).
//
// Props is the Script Properties reader and is implemented by core/env, the only user of PropertiesService (ARC-04, D076).
// Cache epochs are durable counters: they never go backwards and eviction does not reset them. The Apps Script adapter (slice 1-004)
// must keep them somewhere that survives eviction.
const Ports = (function () {
  const METHODS = Object.freeze({
    clock: Object.freeze(['now', 'today']),
    ids: Object.freeze(['uuid']),
    lock: Object.freeze(['tryAcquire', 'release']),
    cache: Object.freeze(['get', 'put', 'remove', 'getEpoch', 'bumpEpoch']),
    props: Object.freeze(['get', 'keys']),
    mail: Object.freeze(['send', 'remainingQuota']),
    http: Object.freeze(['fetch']),
    fileStore: Object.freeze(['put', 'get', 'trash', 'list']),
    pdf: Object.freeze(['fromHtml']),
  });

  // Platform limits of the script cache (ARCHITECTURE §12). The 100 KB value size is still [VERIFY].
  const LIMITS = Object.freeze({ CACHE_MAX_KEY: 250, CACHE_MAX_VALUE_BYTES: 102400, CACHE_MAX_TTL_SECONDS: 21600 });

  return Object.freeze({ METHODS: METHODS, LIMITS: LIMITS });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Ports;
