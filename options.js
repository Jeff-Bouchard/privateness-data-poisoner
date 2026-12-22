function normalizeMode(m){
  const s = String(m||'').toLowerCase();
  if (['baseline','conservative','light'].includes(s)) return 'baseline';
  if (['moderate','standard','balanced','aggressive'].includes(s)) return 'moderate';
  if (['strict','maximum','max','active_data_poisoning','attribution_resistance'].includes(s)) return 'strict';
  return 'moderate';
}

let benjiEndpointBindings = [];
let latestEndpointEvents = [];
let emercoinPasswordDirty = false;
let justArmedBenjiId = '';
let benjiToastTimer = 0;
const announcedBenjiProofs = new Set();
let collectorCatalog = [];
let collectorCatalogUpdated = '';
let collectorDeletionCases = {};
let showArmedCollectorsFirst = false;
let cleanupPacketCollectorId = '';
let wormPublishToken = '';
let wormPublishSelectionSnapshot = '';

const COUNTERPLAY_PRESETS = {
  full: {
    impact: 'This collector will receive a broad transformed profile wherever its existing payload has supported fields.',
    values: { screenGeometry:true, browserIdentity:true, directIdentifiers:true, privateUrls:true, geography:true, organizations:true, reputation:true }
  },
  identity: {
    impact: 'This collector will see a transformed device, browser, direct identity, and location while supported organization and reputation fields stay unchanged.',
    values: { screenGeometry:true, browserIdentity:true, directIdentifiers:true, privateUrls:false, geography:true, organizations:false, reputation:false }
  },
  trail: {
    impact: 'This collector will see a diverted trail through supported private URL, location, organization, and reputation fields while device fields stay unchanged.',
    values: { screenGeometry:false, browserIdentity:false, directIdentifiers:false, privateUrls:true, geography:true, organizations:true, reputation:true }
  }
};

function applyCounterplayPreset(name){
  const preset = COUNTERPLAY_PRESETS[name] || COUNTERPLAY_PRESETS.full;
  const ids = {
    screenGeometry:'benjiPoisonScreenGeometry', browserIdentity:'benjiPoisonBrowserIdentity',
    directIdentifiers:'benjiPoisonDirectIdentifiers', privateUrls:'benjiPoisonPrivateUrls',
    geography:'benjiPoisonGeography', organizations:'benjiPoisonOrganizations', reputation:'benjiPoisonReputation'
  };
  for (const [key, id] of Object.entries(ids)) {
    const input = document.getElementById(id);
    if (input) input.checked = preset.values[key];
  }
  document.querySelectorAll('.counterplay-option').forEach(button => button.setAttribute('aria-pressed', button.dataset.counterplay === name ? 'true' : 'false'));
  const impact = document.getElementById('counterplayImpact');
  if (impact) impact.textContent = preset.impact;
  updateWormTemplate();
}

function counterplayName(poisoning){
  const policy = normalizeBenjiPoisoning(poisoning);
  if (policy.replacementUrl || policy.organizationNames.length) return 'Custom counterplay';
  const matches = values => Object.entries(values).every(([key, value]) => policy[key] === value);
  if (matches(COUNTERPLAY_PRESETS.full.values)) return 'Full counterplay';
  if (matches(COUNTERPLAY_PRESETS.identity.values)) return 'Identity shuffle';
  if (matches(COUNTERPLAY_PRESETS.trail.values)) return 'Trail diversion';
  return 'Custom counterplay';
}

function readBenjiPoisoningControls(){
  const replacementUrlInput = String(document.getElementById('benjiPoisonReplacementUrl')?.value || '').trim();
  let replacementUrl = '';
  if (replacementUrlInput) replacementUrl = normalizeBenjiEndpoint(replacementUrlInput);
  return {
    screenGeometry: !!document.getElementById('benjiPoisonScreenGeometry')?.checked,
    browserIdentity: !!document.getElementById('benjiPoisonBrowserIdentity')?.checked,
    directIdentifiers: !!document.getElementById('benjiPoisonDirectIdentifiers')?.checked,
    privateUrls: !!document.getElementById('benjiPoisonPrivateUrls')?.checked,
    geography: !!document.getElementById('benjiPoisonGeography')?.checked,
    organizations: !!document.getElementById('benjiPoisonOrganizations')?.checked,
    reputation: !!document.getElementById('benjiPoisonReputation')?.checked,
    replacementUrl,
    organizationNames: String(document.getElementById('benjiPoisonOrganizationNames')?.value || '')
      .split(',').map(value => value.trim()).filter(Boolean)
  };
}

function normalizeBenjiPoisoning(value){
  const input = value && typeof value === 'object' ? value : {};
  return {
    screenGeometry: input.screenGeometry !== false,
    browserIdentity: input.browserIdentity !== false,
    directIdentifiers: input.directIdentifiers !== false,
    privateUrls: input.privateUrls !== false,
    geography: input.geography !== false,
    organizations: input.organizations !== false,
    reputation: input.reputation !== false,
    replacementUrl: String(input.replacementUrl || ''),
    organizationNames: Array.isArray(input.organizationNames) ? input.organizationNames.map(value => String(value)) : []
  };
}

function normalizeBenjiEndpoint(value){
  const u = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Endpoint must use HTTP or HTTPS');
  if (u.username || u.password) throw new Error('Endpoint cannot contain credentials');
  return u.origin + (u.pathname || '/');
}

function collectorForUrl(value){
  let hostname = '';
  try { hostname = new URL(String(value || '').trim()).hostname.toLowerCase().replace(/\.$/, ''); }
  catch { return null; }
  let best = null;
  let bestDomainLength = -1;
  for (const record of collectorCatalog) {
    for (const domainValue of record.domains || []) {
      const domain = String(domainValue || '').toLowerCase().replace(/\.$/, '');
      if ((hostname === domain || hostname.endsWith(`.${domain}`)) && domain.length > bestDomainLength) {
        best = record;
        bestDomainLength = domain.length;
      }
    }
  }
  return best;
}

function createExternalLink(label, href){
  const link = document.createElement('a');
  link.textContent = label;
  link.href = href;
  link.target = '_blank';
  link.rel = 'noreferrer noopener';
  return link;
}

function routeAudienceLabel(routeFor){
  if (routeFor === 'site_owner') return 'Deletion route: contact the website or app operator';
  if (routeFor === 'both') return 'Deletion route: collector and website/app operator';
  return 'Deletion route: direct consumer request';
}

function renderCollectorIdentity(options = {}){
  const target = document.getElementById('collectorIdentity');
  const endpointInput = document.getElementById('benjiEndpointUrl');
  const labelInput = document.getElementById('benjiEndpointLabel');
  if (!target || !endpointInput) return null;
  target.textContent = '';
  const raw = String(endpointInput.value || '').trim();
  if (!raw) {
    target.hidden = true;
    target.classList.remove('known');
    if (labelInput?.dataset.catalogLabel && labelInput.value === labelInput.dataset.catalogLabel) labelInput.value = '';
    if (labelInput) delete labelInput.dataset.catalogLabel;
    return null;
  }
  let hostname = '';
  try { hostname = new URL(raw).hostname; }
  catch {
    target.hidden = true;
    target.classList.remove('known');
    return null;
  }
  const record = collectorForUrl(raw);
  target.hidden = false;
  if (!record) {
    target.classList.remove('known');
    const heading = document.createElement('strong');
    heading.textContent = 'Collector owner not identified yet';
    const domain = document.createElement('code');
    domain.className = 'collector-identity-domain';
    domain.textContent = hostname;
    const note = document.createElement('span');
    note.className = 'small';
    note.textContent = 'PrivateNESS shows the complete network domain but will not guess who owns it. You can still name and wire it, then add verified ownership evidence to the catalog later.';
    target.append(heading, domain, note);
    if (labelInput?.dataset.catalogLabel && labelInput.value === labelInput.dataset.catalogLabel) labelInput.value = '';
    if (labelInput) delete labelInput.dataset.catalogLabel;
    return null;
  }
  target.classList.add('known');
  const previousCatalogLabel = labelInput?.dataset.catalogLabel || '';
  if (labelInput && options.autoFill !== false && (!labelInput.value.trim() || labelInput.value === previousCatalogLabel || labelInput.value === hostname)) {
    labelInput.value = record.organization;
    labelInput.dataset.catalogLabel = record.organization;
  }
  const heading = document.createElement('strong');
  heading.textContent = `${record.organization} identified`;
  const domain = document.createElement('code');
  domain.className = 'collector-identity-domain';
  domain.textContent = hostname;
  const product = document.createElement('span');
  product.className = 'small';
  product.textContent = `${record.product} | ${record.category}`;
  const links = document.createElement('span');
  links.className = 'collector-links small';
  links.append(
    createExternalLink('Website', record.website),
    createExternalLink('Privacy policy', record.privacy),
    createExternalLink(record.requestLabel, record.request)
  );
  const attribution = document.createElement('span');
  attribution.className = 'collector-attribution small';
  attribution.textContent = `${routeAudienceLabel(record.routeFor)}. Catalog checked ${collectorCatalogUpdated}.`;
  target.append(heading, domain, product, links, attribution);
  return record;
}

function collectorIsArmed(record){
  return benjiEndpointBindings.some(binding => collectorForUrl(binding.endpoint)?.id === record.id);
}

async function saveCollectorCase(recordId, status){
  if (status === 'not_started') delete collectorDeletionCases[recordId];
  else collectorDeletionCases[recordId] = { status, updatedAt: new Date().toISOString() };
  await chrome.storage.local.set({ collector_deletion_cases: collectorDeletionCases });
  renderCollectorDirectory();
}

function deletionStatusLabel(status){
  return ({ route_opened:'Official route opened', request_sent:'Request sent', follow_up:'Follow up', complete:'Complete' })[status] || 'Not started';
}

function setCleanupPacketStatus(message, ok = false){
  const status = document.getElementById('cleanupPacketStatus');
  if (!status) return;
  status.textContent = message;
  status.className = ok ? 'small ok' : 'small';
}

function openCleanupPacketBuilder(record){
  const builder = document.getElementById('cleanupPacketBuilder');
  const collector = document.getElementById('cleanupPacketCollector');
  if (!builder || !collector) return;
  cleanupPacketCollectorId = record.id;
  collector.textContent = `${record.organization} | ${record.product} | official route: ${record.request}`;
  builder.hidden = false;
  setCleanupPacketStatus('Nothing leaves the browser until you hand the exported packet to the cleanup MCP service.');
  builder.scrollIntoView({ behavior:'smooth', block:'center' });
  document.getElementById('cleanupPacketReferences')?.focus();
}

function closeCleanupPacketBuilder(){
  const builder = document.getElementById('cleanupPacketBuilder');
  if (builder) builder.hidden = true;
  cleanupPacketCollectorId = '';
  for (const id of ['cleanupPacketReferences', 'cleanupPacketRequestText']) {
    const input = document.getElementById(id);
    if (input) input.value = '';
  }
  setCleanupPacketStatus('');
}

function createCleanupPacket(){
  const record = collectorCatalog.find(item => item.id === cleanupPacketCollectorId);
  if (!record) throw new Error('Choose a collector from the directory first');
  const action = String(document.getElementById('cleanupPacketAction')?.value || 'suppression');
  const referenceType = String(document.getElementById('cleanupPacketReferenceType')?.value || 'record_id');
  const references = [...new Set(String(document.getElementById('cleanupPacketReferences')?.value || '')
    .split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
  if (!references.length) throw new Error('Add at least one exact collector reference');
  if (references.length > 25) throw new Error('A cleanup packet can contain at most 25 references');
  if (references.some(value => value.length < 3 || value.length > 512)) throw new Error('Each collector reference must contain 3 to 512 characters');
  const requestText = String(document.getElementById('cleanupPacketRequestText')?.value || '').trim();
  return {
    format: 'privateness-cleanup-packet-v1',
    tool: 'cleanup_prepare',
    arguments: {
      collector_id: record.id,
      action,
      records: references.map(reference => ({ reference_type: referenceType, reference })),
      request_text: requestText,
      confirmation: 'I AUTHORIZE THIS CLEANUP REQUEST'
    },
    collector: {
      organization: record.organization,
      product: record.product,
      official_route: record.request,
      catalog_checked: collectorCatalogUpdated
    }
  };
}

function cleanupPacketJSON(){
  return JSON.stringify(createCleanupPacket(), null, 2) + '\n';
}

function downloadCleanupPacket(){
  const packet = createCleanupPacket();
  const payload = JSON.stringify(packet, null, 2) + '\n';
  const objectUrl = URL.createObjectURL(new Blob([payload], { type:'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `privateness-cleanup-${packet.arguments.collector_id}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
  setCleanupPacketStatus(`${packet.arguments.records.length} independent reference${packet.arguments.records.length === 1 ? '' : 's'} authorized for MCP preparation. Packet downloaded; nothing was submitted yet.`, true);
}

function renderCollectorDirectory(){
  const directory = document.getElementById('collectorDirectory');
  const searchInput = document.getElementById('collectorDirectorySearch');
  const status = document.getElementById('collectorDirectoryStatus');
  const summary = document.getElementById('deletionDeskSummary');
  if (!directory || !status) return;
  directory.textContent = '';
  const query = String(searchInput?.value || '').trim().toLowerCase();
  const records = collectorCatalog.filter(record => {
    const haystack = [record.organization, record.product, record.category, ...(record.domains || [])].join(' ').toLowerCase();
    return !query || haystack.includes(query);
  }).sort((a, b) => {
    if (showArmedCollectorsFirst) {
      const armedDifference = Number(collectorIsArmed(b)) - Number(collectorIsArmed(a));
      if (armedDifference) return armedDifference;
    }
    return a.organization.localeCompare(b.organization) || a.product.localeCompare(b.product);
  });
  const activeCases = Object.values(collectorDeletionCases).filter(item => item?.status && item.status !== 'not_started').length;
  status.textContent = `${records.length} of ${collectorCatalog.length} verified collector records shown. Directory updated ${collectorCatalogUpdated}. Case progress stays in this browser.`;
  if (summary) summary.textContent = activeCases ? `${activeCases} deletion case${activeCases === 1 ? '' : 's'} in progress` : 'Know who collects. Take the next step.';
  for (const record of records) {
    const row = document.createElement('section');
    row.className = 'collector-record';
    row.dataset.collectorId = record.id;
    const identity = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = record.organization;
    const product = document.createElement('div');
    product.className = 'collector-product';
    product.textContent = record.product;
    const category = document.createElement('span');
    category.className = 'collector-category';
    category.textContent = record.category;
    identity.append(title, product, category);
    if (collectorIsArmed(record)) {
      const seen = document.createElement('div');
      seen.className = 'collector-seen';
      seen.textContent = 'Benji is armed for this collector';
      identity.appendChild(seen);
    }

    const information = document.createElement('div');
    const domains = document.createElement('code');
    domains.className = 'collector-domains';
    domains.textContent = (record.domains || []).join(', ');
    const guidance = document.createElement('div');
    guidance.className = 'collector-guidance';
    guidance.textContent = record.guidance;
    const links = document.createElement('div');
    links.className = 'collector-links small';
    links.append(
      createExternalLink('Website', record.website),
      createExternalLink('Privacy', record.privacy),
      createExternalLink('Evidence', record.evidence)
    );
    information.append(domains, guidance, links);

    const caseControls = document.createElement('div');
    caseControls.className = 'collector-case';
    const packetButton = document.createElement('button');
    packetButton.className = 'secondary';
    packetButton.type = 'button';
    packetButton.textContent = 'Prepare cleanup packet';
    packetButton.addEventListener('click', () => openCleanupPacketBuilder(record));
    const requestLink = createExternalLink(record.requestLabel, record.request);
    requestLink.className = 'button-link';
    requestLink.addEventListener('click', () => {
      if (!collectorDeletionCases[record.id]) saveCollectorCase(record.id, 'route_opened').catch(() => {});
    });
    const statusLabel = document.createElement('label');
    statusLabel.textContent = 'Your local case status';
    const select = document.createElement('select');
    const statuses = [
      ['not_started', 'Not started'], ['route_opened', 'Official route opened'],
      ['request_sent', 'Request sent'], ['follow_up', 'Follow up'], ['complete', 'Complete']
    ];
    for (const [value, label] of statuses) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    }
    select.value = collectorDeletionCases[record.id]?.status || 'not_started';
    select.setAttribute('aria-label', `${record.organization} deletion case status`);
    select.addEventListener('change', () => saveCollectorCase(record.id, select.value).catch(() => {}));
    statusLabel.appendChild(select);
    const route = document.createElement('span');
    route.className = 'collector-route-note';
    route.textContent = routeAudienceLabel(record.routeFor);
    caseControls.append(packetButton, requestLink, statusLabel, route);
    row.append(identity, information, caseControls);
    directory.appendChild(row);
  }
  if (!records.length) {
    const empty = document.createElement('div');
    empty.className = 'small';
    empty.style.padding = '16px 0';
    empty.textContent = 'No verified collector record matches that search.';
    directory.appendChild(empty);
  }
}

async function loadCollectorCatalog(){
  try {
    const response = await fetch('collector-catalog.json', { cache:'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (payload?.schemaVersion !== 1 || !Array.isArray(payload.entries)) throw new Error('Unsupported collector catalog');
    collectorCatalog = payload.entries.filter(record => {
      try {
        if (!record?.id || !record.organization || !Array.isArray(record.domains) || !record.domains.length) return false;
        for (const key of ['website', 'privacy', 'request', 'evidence']) {
          if (new URL(record[key]).protocol !== 'https:') return false;
        }
        return record.domains.every(domain => /^[a-z0-9.-]+$/i.test(domain));
      } catch { return false; }
    });
    collectorCatalogUpdated = String(payload.updated || 'unknown');
    const stored = await chrome.storage.local.get({ collector_deletion_cases:{} });
    collectorDeletionCases = stored.collector_deletion_cases && typeof stored.collector_deletion_cases === 'object' ? stored.collector_deletion_cases : {};
    renderCollectorIdentity();
    renderCollectorDirectory();
    renderBenjiEndpoints();
  } catch (error) {
    const status = document.getElementById('collectorDirectoryStatus');
    if (status) status.textContent = `Collector directory unavailable: ${String(error?.message || error)}`;
  }
}

function benjiEndpointMatches(binding, event){
  try {
    if (binding.endpointId && event.request?.endpointId) return binding.endpointId === event.request.endpointId;
    const bound = new URL(binding.endpoint);
    const request = new URL(event.request?.url || '');
    if (bound.origin !== request.origin) return false;
    const boundPath = bound.pathname || '/';
    const requestPath = request.pathname || '/';
    return requestPath === boundPath;
  } catch { return false; }
}

function isProvedBenjiEvent(binding, event){
  return benjiEndpointMatches(binding, event)
    && !!event.comparisonId
    && String(event?.ruleId || '') === 'benji_endpoint'
    && String(event?.action || '') === 'benji_modify';
}

function updateBenjiScoreboard(){
  const armed = benjiEndpointBindings.filter(binding => binding.enabled !== false);
  const proved = armed.filter(binding => latestEndpointEvents.some(event => isProvedBenjiEvent(binding, event)));
  const delivered = latestEndpointEvents.filter(event => armed.some(binding => isProvedBenjiEvent(binding, event)));
  const armedCount = document.getElementById('benjiArmedCount');
  const provedCount = document.getElementById('benjiProvedCount');
  const armedLabel = document.getElementById('benjiArmedLabel');
  const provedLabel = document.getElementById('benjiProvedLabel');
  const summary = document.getElementById('advancedToolsSummary');
  const track = document.getElementById('benjiProofTrack');
  const fill = document.getElementById('benjiProofFill');
  if (armedCount) armedCount.textContent = String(armed.length);
  if (provedCount) provedCount.textContent = String(delivered.length);
  if (armedLabel) armedLabel.textContent = armed.length === 1 ? 'collector armed' : 'collectors armed';
  if (provedLabel) provedLabel.textContent = delivered.length === 1 ? 'request changed' : 'requests changed';
  if (summary) summary.textContent = armed.length ? `${armed.length} collector${armed.length === 1 ? '' : 's'} targeted` : 'You choose what collectors get';
  if (track) {
    track.setAttribute('aria-valuemax', String(armed.length));
    track.setAttribute('aria-valuenow', String(proved.length));
  }
  if (fill) fill.style.width = armed.length ? `${Math.round((proved.length / armed.length) * 100)}%` : '0%';
}

function showBenjiConfirmation(binding, title, detail){
  const toast = document.getElementById('benjiToast');
  const heading = document.getElementById('benjiToastTitle');
  const messageElement = document.getElementById('benjiToastMessage');
  if (!toast || !heading || !messageElement || !binding) return;
  heading.textContent = title || 'Benji armed';
  messageElement.textContent = detail || `${binding.label} is on the wire. Its next matching request gets ${counterplayName(binding.poisoning)}.`;
  toast.classList.remove('show');
  void toast.offsetWidth;
  toast.classList.add('show');
  clearTimeout(benjiToastTimer);
  benjiToastTimer = setTimeout(() => toast.classList.remove('show'), 4200);
}

function setBenjiEndpointStatus(text, ok){
  const status = document.getElementById('benjiEndpointStatus');
  if (!status) return;
  status.textContent = text || '';
  status.className = ok ? 'small ok' : 'small';
}

async function persistBenjiEndpoints(){
  const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', config: { benjiEndpoints: benjiEndpointBindings } });
  if (!response || !response.ok) throw new Error(response?.error || 'Configuration update failed');
  benjiEndpointBindings = Array.isArray(response.config?.benjiEndpoints) ? response.config.benjiEndpoints : benjiEndpointBindings;
  return response;
}

function renderBenjiEndpoints(){
  const map = document.getElementById('benjiEndpointMap');
  const empty = document.getElementById('benjiEndpointEmpty');
  if (!map || !empty) return;
  map.textContent = '';
  empty.style.display = benjiEndpointBindings.length ? 'none' : '';
  updateBenjiScoreboard();

  for (const binding of benjiEndpointBindings) {
    const enabled = binding.enabled !== false;
    const row = document.createElement('div');
    row.className = `benji-binding${enabled ? '' : ' paused'}`;
    if (binding.id === justArmedBenjiId) row.classList.add('just-armed');

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `benji-endpoint-button${enabled ? '' : ' off'}`;
    button.textContent = enabled ? 'Benji armed' : 'Benji paused';
    button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    button.setAttribute('aria-describedby', 'benjiTermsHelp');
    button.title = enabled
      ? 'Active and waiting for this exact URL. Select to pause; no traffic is created.'
      : 'Saved but inactive. Select to arm this rule for the exact URL shown.';
    button.addEventListener('click', async () => {
      binding.enabled = !enabled;
      try {
        const response = await persistBenjiEndpoints();
        renderBenjiEndpoints();
        setBenjiEndpointStatus(response.benjiDnr?.ok
          ? `${binding.label}: ${binding.enabled ? 'armed and waiting' : 'paused'}.`
          : `${binding.label}: saved, but browser protection could not be updated (${response.benjiDnr?.error || 'unknown error'}).`, !!response.benjiDnr?.ok);
      } catch (error) {
        binding.enabled = enabled;
        setBenjiEndpointStatus(String(error?.message || error), false);
      }
    });

    const wire = document.createElement('div');
    wire.className = 'benji-wire';
    wire.setAttribute('aria-hidden', 'true');

    const detail = document.createElement('div');
    detail.className = 'benji-endpoint-detail';
    const label = document.createElement('div');
    label.className = 'benji-endpoint-label';
    label.textContent = binding.label;
    const endpoint = document.createElement('code');
    endpoint.className = 'benji-endpoint-url';
    endpoint.textContent = binding.endpoint;
    const identifiedCollector = collectorForUrl(binding.endpoint);
    const collectorAttribution = document.createElement('span');
    collectorAttribution.className = 'collector-attribution small';
    if (identifiedCollector) {
      collectorAttribution.append(document.createTextNode(`Identified infrastructure: ${identifiedCollector.organization} (${identifiedCollector.product}). `));
      collectorAttribution.append(
        createExternalLink('Website', identifiedCollector.website),
        document.createTextNode(' | '),
        createExternalLink(identifiedCollector.requestLabel, identifiedCollector.request)
      );
    } else {
      collectorAttribution.textContent = `Unidentified infrastructure owner. Network domain: ${new URL(binding.endpoint).hostname}`;
    }
    const observed = enabled && latestEndpointEvents.slice().reverse().find(event => isProvedBenjiEvent(binding, event));
    let newProof = false;
    let proofKey = '';
    if (observed) {
      row.classList.add('delivered');
      proofKey = observed.comparisonId || `${binding.id}:${observed.ts || observed.time || ''}`;
      newProof = !!proofKey && !announcedBenjiProofs.has(proofKey);
      if (newProof) row.classList.add('just-delivered');
    }
    const state = document.createElement('span');
    state.className = 'benji-endpoint-state small';
    if (observed) {
      const deliveredTitle = document.createElement('span');
      deliveredTitle.className = 'benji-delivered-title';
      deliveredTitle.textContent = 'Request changed';
      state.append(deliveredTitle, document.createTextNode(` at ${timeStr(observed.time ?? observed.ts)}. The browser prepared a modified request. A server receipt is not available.`));
      if (observed.comparisonId) {
        const proof = document.createElement('button');
        proof.type = 'button';
        proof.className = 'benji-proof-button';
        proof.textContent = 'Compare before and after';
        proof.addEventListener('click', () => openPreview(observed.comparisonId, { endpointId: observed.request?.endpointId || '', method: observed.request?.method || '' }));
        state.appendChild(proof);
      }
      if (newProof) {
        announcedBenjiProofs.add(proofKey);
        showBenjiConfirmation(binding, 'Request changed', `${binding.label} matched this rule. Compare the changes below.`);
      }
    } else {
      state.textContent = enabled
        ? `Benji armed. Its next matching request gets ${counterplayName(binding.poisoning)}.`
        : 'Paused. This collector currently receives no Benji counterplay.';
    }
    detail.append(label, endpoint, collectorAttribution, state);

    const actions = document.createElement('div');
    actions.className = 'benji-binding-actions';

    const publish = document.createElement('button');
    publish.type = 'button';
    publish.className = 'secondary';
    publish.textContent = 'Publish WORM';
    publish.title = `Open the verified Emercoin publishing form for ${binding.label}`;
    publish.disabled = !enabled;
    publish.addEventListener('click', () => {
      document.getElementById('benjiToast')?.classList.remove('show');
      clearTimeout(benjiToastTimer);
      const technical = document.getElementById('advancedTools');
      const workshop = document.getElementById('wormWorkshop');
      if (technical) technical.open = true;
      if (workshop) workshop.open = true;
      prefillWormPublish(binding, true);
      document.getElementById('wormPublishPanel')?.scrollIntoView({ block:'start' });
    });

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary';
    edit.textContent = 'Edit wiring';
    edit.title = `Change the exact network URL or name for ${binding.label}`;
    edit.setAttribute('aria-expanded', 'false');

    const editor = document.createElement('div');
    editor.className = 'benji-edit-panel';
    editor.hidden = true;
    const editLabel = document.createElement('label');
    editLabel.textContent = 'Rule name';
    const editLabelInput = document.createElement('input');
    editLabelInput.type = 'text';
    editLabelInput.value = binding.label;
    editLabel.appendChild(editLabelInput);
    const editUrl = document.createElement('label');
    editUrl.textContent = 'Exact network URL Benji watches';
    const editUrlInput = document.createElement('input');
    editUrlInput.type = 'url';
    editUrlInput.value = binding.endpoint;
    editUrl.appendChild(editUrlInput);
    const editActions = document.createElement('div');
    editActions.className = 'benji-edit-actions';
    const saveEdit = document.createElement('button');
    saveEdit.type = 'button';
    saveEdit.className = 'primary';
    saveEdit.textContent = 'Save new wiring';
    const cancelEdit = document.createElement('button');
    cancelEdit.type = 'button';
    cancelEdit.className = 'secondary';
    cancelEdit.textContent = 'Cancel';
    editActions.append(saveEdit, cancelEdit);
    const editNote = document.createElement('div');
    editNote.className = 'benji-edit-note';
    editNote.textContent = 'The old URL stops being watched as soon as the new wiring is saved. This Benji keeps its current poisoning choices.';
    editor.append(editLabel, editUrl, editActions, editNote);

    edit.addEventListener('click', () => {
      editor.hidden = !editor.hidden;
      edit.setAttribute('aria-expanded', editor.hidden ? 'false' : 'true');
      edit.textContent = editor.hidden ? 'Edit wiring' : 'Editing';
      if (!editor.hidden) editUrlInput.focus();
    });
    cancelEdit.addEventListener('click', () => {
      editor.hidden = true;
      edit.setAttribute('aria-expanded', 'false');
      edit.textContent = 'Edit wiring';
      editLabelInput.value = binding.label;
      editUrlInput.value = binding.endpoint;
    });
    saveEdit.addEventListener('click', async () => {
      const previous = { ...binding };
      try {
        const nextEndpoint = normalizeBenjiEndpoint(editUrlInput.value);
        const duplicate = benjiEndpointBindings.find(item => item.id !== binding.id && item.endpoint === nextEndpoint);
        if (duplicate) throw new Error('That exact URL already has a Benji. Edit the existing one instead.');
        const nextLabel = String(editLabelInput.value || '').trim() || new URL(nextEndpoint).hostname;
        binding.endpoint = nextEndpoint;
        binding.label = nextLabel;
        binding.wormObject = createWormObject(nextLabel, nextEndpoint, binding.poisoning);
        const response = await persistBenjiEndpoints();
        const savedBinding = benjiEndpointBindings.find(item => item.id === binding.id);
        if (!savedBinding) throw new Error('Updated wiring could not be found after saving');
        justArmedBenjiId = savedBinding.id;
        renderBenjiEndpoints();
        setTimeout(() => { justArmedBenjiId = ''; }, 1200);
        const template = document.getElementById('wormTemplate');
        if (template) template.value = savedBinding.wormObject;
        setWormValidationStatus(savedBinding.wormObject);
        prefillWormPublish(savedBinding, true);
        setBenjiEndpointStatus(response.benjiDnr?.ok
          ? `${savedBinding.endpoint}: wiring updated and armed.`
          : `${savedBinding.endpoint}: saved, but browser protection could not be armed (${response.benjiDnr?.error || 'unknown error'}).`, !!response.benjiDnr?.ok);
        if (response.benjiDnr?.ok) showBenjiConfirmation(savedBinding, 'Wiring switched', `${previous.endpoint} is off the wire. ${savedBinding.endpoint} is now armed.`);
      } catch (error) {
        Object.assign(binding, previous);
        setBenjiEndpointStatus(String(error?.message || error), false);
      }
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'Remove';
    remove.title = `Remove the endpoint binding for ${binding.label}`;
    remove.addEventListener('click', async () => {
      const previous = benjiEndpointBindings;
      benjiEndpointBindings = benjiEndpointBindings.filter(item => item.id !== binding.id);
      try {
        await persistBenjiEndpoints();
        renderBenjiEndpoints();
        setBenjiEndpointStatus(`${binding.label}: removed`, true);
      } catch (error) {
        benjiEndpointBindings = previous;
        setBenjiEndpointStatus(String(error?.message || error), false);
      }
    });

    actions.append(publish, edit, remove);
    row.append(button, wire, detail, actions, editor);
    map.appendChild(row);
  }
  populateWormPublishBindings();
}

async function wireBenjiEndpoint(rawEndpoint, rawLabel, rawPoisoning){
  const endpoint = normalizeBenjiEndpoint(rawEndpoint);
  const poisoning = normalizeBenjiPoisoning(rawPoisoning || readBenjiPoisoningControls());
  const catalogLabel = collectorForUrl(endpoint)?.organization || '';
  const resolvedLabel = String(rawLabel || '').trim() || catalogLabel || new URL(endpoint).hostname;
  const wormObject = createWormObject(resolvedLabel, endpoint, poisoning);
  const existing = benjiEndpointBindings.find(binding => binding.endpoint === endpoint);
  if (existing) {
    existing.enabled = true;
    if (String(rawLabel || '').trim()) existing.label = String(rawLabel).trim();
    existing.poisoning = poisoning;
    existing.wormObject = wormObject;
  } else {
    const url = new URL(endpoint);
    benjiEndpointBindings.push({
      id: crypto.randomUUID(),
      label: resolvedLabel || url.hostname,
      endpoint,
      enabled: true,
      poisoning,
      wormObject
    });
  }
  const response = await persistBenjiEndpoints();
  const savedBinding = benjiEndpointBindings.find(binding => binding.endpoint === endpoint);
  justArmedBenjiId = savedBinding?.id || '';
  renderBenjiEndpoints();
  setTimeout(() => { justArmedBenjiId = ''; }, 1200);
  const template = document.getElementById('wormTemplate');
  if (template) template.value = savedBinding?.wormObject || wormObject;
  setWormValidationStatus(savedBinding?.wormObject || wormObject);
  if (savedBinding) prefillWormPublish(savedBinding, true);
  setBenjiEndpointStatus(response.benjiDnr?.ok ? `${savedBinding.label}: Benji armed with ${counterplayName(savedBinding.poisoning)}. Its verified WORM object is ready.` : `${endpoint}: saved, but browser protection could not be armed (${response.benjiDnr?.error || 'unknown error'}).`, !!response.benjiDnr?.ok);
  if (response.benjiDnr?.ok) showBenjiConfirmation(savedBinding, 'Benji armed', `${savedBinding.label} is on the wire. Its next matching request gets ${counterplayName(savedBinding.poisoning)}. Its verified WORM object is ready to publish when you choose.`);
  return savedBinding;
}

document.getElementById('benjiEndpointAdd')?.addEventListener('click', async () => {
  const endpointInput = document.getElementById('benjiEndpointUrl');
  const labelInput = document.getElementById('benjiEndpointLabel');
  try {
    await wireBenjiEndpoint(endpointInput?.value || '', labelInput?.value || '', readBenjiPoisoningControls());
    if (endpointInput) endpointInput.value = '';
    if (labelInput) { labelInput.value = ''; delete labelInput.dataset.catalogLabel; }
    renderCollectorIdentity();
  } catch (error) {
    setBenjiEndpointStatus(String(error?.message || error), false);
  }
});

function prepareBenjiTarget(endpoint, label){
  const fightBack = document.getElementById('fightBack');
  const endpointInput = document.getElementById('benjiEndpointUrl');
  const labelInput = document.getElementById('benjiEndpointLabel');
  if (fightBack) fightBack.open = true;
  if (endpointInput) endpointInput.value = endpoint;
  const catalogLabel = collectorForUrl(endpoint)?.organization || '';
  if (labelInput) {
    labelInput.value = catalogLabel || label || new URL(endpoint).hostname;
    if (catalogLabel) labelInput.dataset.catalogLabel = catalogLabel;
    else delete labelInput.dataset.catalogLabel;
  }
  renderCollectorIdentity();
  updateWormTemplate();
  fightBack?.scrollIntoView({ behavior:'smooth', block:'start' });
  setBenjiEndpointStatus(`${endpoint}: collector selected. Choose its counterplay, then Wire Benji.`, true);
}

document.getElementById('benjiOpenActivity')?.addEventListener('click', () => {
  const activity = document.getElementById('recentActivity');
  if (!activity) return;
  if (document.getElementById('loggingActions').hidden) {
    document.getElementById('toggleActivityLogging').focus();
    document.getElementById('activityFeedback').textContent = 'Turn on logging to see new requests.';
    return;
  }
  activity.open = true;
  activity.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

document.getElementById('benjiEnterAnyUrl')?.addEventListener('click', () => {
  const input = document.getElementById('benjiEndpointUrl');
  input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  input?.focus({ preventScroll: true });
});

document.querySelectorAll('.counterplay-option').forEach(button => {
  button.addEventListener('click', () => applyCounterplayPreset(button.dataset.counterplay));
});

const wormWorkshop = document.getElementById('wormWorkshop');
const technicalWorkshopContent = document.getElementById('technicalWorkshopContent');
if (wormWorkshop && technicalWorkshopContent) {
  const intro = technicalWorkshopContent.querySelector('.advanced-intro');
  intro?.insertAdjacentElement('afterend', wormWorkshop);
}

function escapeXmlAttribute(value){
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function createWormObject(label, endpoint, poisoning){
  const policy = normalizeBenjiPoisoning(poisoning);
  const booleanAttribute = value => value ? 'true' : 'false';
  const poisoningAttributes = [
    `screen-geometry="${booleanAttribute(policy.screenGeometry)}"`,
    `browser-identity="${booleanAttribute(policy.browserIdentity)}"`,
    `direct-identifiers="${booleanAttribute(policy.directIdentifiers)}"`,
    `private-urls="${booleanAttribute(policy.privateUrls)}"`,
    `geography="${booleanAttribute(policy.geography)}"`,
    `organizations="${booleanAttribute(policy.organizations)}"`,
    `reputation="${booleanAttribute(policy.reputation)}"`
  ];
  if (policy.replacementUrl) poisoningAttributes.push(`replacement-url="${escapeXmlAttribute(policy.replacementUrl)}"`);
  if (policy.organizationNames.length) poisoningAttributes.push(`organization-names="${escapeXmlAttribute(policy.organizationNames.join(','))}"`);
  const source = `<worm version="1">\n  <!-- Store as the value of an Emercoin NVS name beginning with worm: -->\n  <hub type="privateness-benji" name="PrivateNESS endpoint policies" tags="deterministic-events,data-poisoning">\n    <!-- One node per exact endpoint URL. Nothing is wired until the user inspects and confirms it. -->\n    <node type="benji-endpoint" name="${escapeXmlAttribute(label)}" url="${escapeXmlAttribute(endpoint)}" tags="deterministic-events,data-poisoning">\n      <!-- true enables transformation for that category; false preserves it. Optional replacement values apply only to recognized existing fields. -->\n      <poisoning ${poisoningAttributes.join(' ')}/>\n    </node>\n  </hub>\n</worm>\n`;
  validateWormObject(source);
  return source;
}

function updateWormTemplate(){
  const label = String(document.getElementById('benjiEndpointLabel')?.value || '').trim();
  const rawEndpoint = String(document.getElementById('benjiEndpointUrl')?.value || '').trim();
  let template = `<!-- EXAMPLE ONLY: store as the value of a worm: NVS name and replace the reserved .example URL. -->\n<worm version="1">\n  <hub type="privateness-benji" name="PrivateNESS endpoint policies" tags="deterministic-events,data-poisoning">\n    <!-- Each node targets one exact endpoint. Resolved objects are inspected before explicit wiring. -->\n    <node type="benji-endpoint" name="Example analytics endpoint" url="https://telemetry.example/events" tags="deterministic-events,data-poisoning">\n      <!-- Categories set to false remain unchanged. Optional replacement attributes are omitted here. -->\n      <poisoning screen-geometry="true" browser-identity="true" direct-identifiers="true" private-urls="true" geography="false" organizations="true" reputation="true"/>\n    </node>\n  </hub>\n</worm>\n`;
  try {
    const endpoint = normalizeBenjiEndpoint(rawEndpoint);
    const name = label || new URL(endpoint).hostname;
    template = createWormObject(name, endpoint, readBenjiPoisoningControls());
  } catch {}
  const output = document.getElementById('wormTemplate');
  if (output) output.value = template;
  setWormValidationStatus(template);
}

const WORM_BOOLEAN_ATTRIBUTES = [
  'screen-geometry', 'browser-identity', 'direct-identifiers', 'private-urls',
  'geography', 'organizations', 'reputation'
];

function assertWormAttributes(element, allowed, required){
  const allowedNames = new Set(allowed);
  for (const attribute of element.attributes) {
    if (!allowedNames.has(attribute.name)) throw new Error(`<${element.localName}> has unsupported attribute "${attribute.name}"`);
  }
  for (const name of required) {
    if (!element.hasAttribute(name) || !String(element.getAttribute(name) || '').trim()) throw new Error(`<${element.localName}> requires attribute "${name}"`);
  }
}

function assertWormStructuralContent(element){
  for (const child of element.childNodes) {
    if (child.nodeType === Node.TEXT_NODE && child.nodeValue.trim()) throw new Error(`<${element.localName}> contains text where only WORM elements are allowed`);
    if (![Node.TEXT_NODE, Node.ELEMENT_NODE, Node.COMMENT_NODE].includes(child.nodeType)) throw new Error(`<${element.localName}> contains an unsupported XML node`);
  }
}

function validateWormObject(value){
  const source = String(value || '');
  if (!source.trim()) throw new Error('WORM XML is empty');
  if (source.length > 65536) throw new Error('WORM XML exceeds the 64 KiB limit');
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('WORM XML cannot contain a document type or entity declaration');
  const documentValue = new DOMParser().parseFromString(source, 'application/xml');
  if (documentValue.querySelector('parsererror')) throw new Error('WORM XML is not well formed');
  if ([...documentValue.childNodes].some(child => child.nodeType === Node.PROCESSING_INSTRUCTION_NODE)) throw new Error('WORM XML cannot contain processing instructions');
  const root = documentValue.documentElement;
  if (!root || root.localName !== 'worm' || root.namespaceURI) throw new Error('WORM XML must have one un-namespaced <worm> root');
  assertWormAttributes(root, ['version'], []);
  if (root.hasAttribute('version') && root.getAttribute('version') !== '1') throw new Error('Unsupported WORM schema version');
  assertWormStructuralContent(root);
  const rootChildren = [...root.children];
  if (rootChildren.length !== 1 || rootChildren[0].localName !== 'hub') throw new Error('<worm> must contain exactly one <hub>');
  const hub = rootChildren[0];
  assertWormAttributes(hub, ['type', 'name', 'tags'], ['type', 'name']);
  if (hub.getAttribute('type') !== 'privateness-benji') throw new Error('<hub type> must be "privateness-benji"');
  if (hub.getAttribute('name').length > 200) throw new Error('<hub name> is too long');
  if (String(hub.getAttribute('tags') || '').length > 500) throw new Error('<hub tags> is too long');
  assertWormStructuralContent(hub);
  const nodes = [...hub.children];
  if (!nodes.length) throw new Error('<hub> must contain at least one <node>');
  if (nodes.length > 100) throw new Error('<hub> cannot contain more than 100 endpoint nodes');
  const endpoints = [];
  const seenEndpoints = new Set();
  for (const node of nodes) {
    if (node.localName !== 'node') throw new Error('<hub> can contain only <node> elements');
    assertWormAttributes(node, ['type', 'name', 'url', 'tags'], ['type', 'name', 'url']);
    if (node.getAttribute('type') !== 'benji-endpoint') throw new Error('<node type> must be "benji-endpoint"');
    if (node.getAttribute('name').length > 200) throw new Error('<node name> is too long');
    if (String(node.getAttribute('tags') || '').length > 500) throw new Error('<node tags> is too long');
    assertWormStructuralContent(node);
    const nodeChildren = [...node.children];
    if (nodeChildren.length !== 1 || nodeChildren[0].localName !== 'poisoning') throw new Error('<node> must contain exactly one <poisoning> element');
    const endpoint = normalizeBenjiEndpoint(node.getAttribute('url') || '');
    if (seenEndpoints.has(endpoint)) throw new Error(`Duplicate WORM endpoint URL: ${endpoint}`);
    seenEndpoints.add(endpoint);
    const label = String(node.getAttribute('name'));
    const poisoningNode = nodeChildren[0];
    assertWormAttributes(poisoningNode, [...WORM_BOOLEAN_ATTRIBUTES, 'replacement-url', 'organization-names'], WORM_BOOLEAN_ATTRIBUTES);
    assertWormStructuralContent(poisoningNode);
    if (poisoningNode.children.length) throw new Error('<poisoning> cannot contain child elements');
    for (const name of WORM_BOOLEAN_ATTRIBUTES) {
      if (!['true', 'false'].includes(poisoningNode.getAttribute(name))) throw new Error(`<poisoning ${name}> must be "true" or "false"`);
    }
    const replacementUrl = String(poisoningNode.getAttribute('replacement-url') || '').trim();
    if (replacementUrl) {
      const parsedReplacement = new URL(replacementUrl);
      if (!['http:', 'https:'].includes(parsedReplacement.protocol)) throw new Error('<poisoning replacement-url> must use HTTP or HTTPS');
      if (parsedReplacement.username || parsedReplacement.password) throw new Error('<poisoning replacement-url> cannot contain credentials');
    }
    const organizationNames = String(poisoningNode.getAttribute('organization-names') || '').split(',').map(item => item.trim()).filter(Boolean);
    if (organizationNames.length > 50 || organizationNames.some(item => item.length > 200)) throw new Error('<poisoning organization-names> exceeds its limits');
    const attributeBoolean = name => poisoningNode.getAttribute(name) === 'true';
    const poisoning = normalizeBenjiPoisoning({
      screenGeometry: attributeBoolean('screen-geometry'),
      browserIdentity: attributeBoolean('browser-identity'),
      directIdentifiers: attributeBoolean('direct-identifiers'),
      privateUrls: attributeBoolean('private-urls'),
      geography: attributeBoolean('geography'),
      organizations: attributeBoolean('organizations'),
      reputation: attributeBoolean('reputation'),
      replacementUrl,
      organizationNames
    });
    endpoints.push({ label, endpoint, poisoning });
  }
  return { source, document: documentValue, endpoints, version: root.getAttribute('version') || '1' };
}

function parseWormEndpoints(value){
  return validateWormObject(value).endpoints;
}

function setWormValidationStatus(value){
  const status = document.getElementById('wormValidationStatus');
  if (!status) return false;
  try {
    const validated = validateWormObject(value);
    status.textContent = `Valid WORM Benji XML v${validated.version}: ${validated.endpoints.length} endpoint node${validated.endpoints.length === 1 ? '' : 's'}`;
    status.className = 'worm-validation';
    return true;
  } catch (error) {
    status.textContent = `Invalid WORM XML: ${String(error?.message || error)}`;
    status.className = 'worm-validation invalid';
    return false;
  }
}

function setWormStatus(text, ok){
  const status = document.getElementById('wormStatus');
  if (!status) return;
  status.textContent = text || '';
  status.className = ok ? 'small ok' : 'small';
}

function setWormPublishStatus(text, ok){
  const status = document.getElementById('wormPublishStatus');
  if (!status) return;
  status.textContent = text || '';
  status.className = ok ? 'small ok' : 'small';
}

function wormPublishSlug(value){
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'collector';
}

function defaultWormNvsName(binding){
  return `worm:privateness-benji:${wormPublishSlug(binding.label)}:${binding.id}`;
}

function invalidateWormPublishPlan(){
  wormPublishToken = '';
  const preview = document.getElementById('wormPublishPreview');
  const confirmation = document.getElementById('wormPublishConfirmation');
  const commit = document.getElementById('wormPublishCommit');
  if (preview) { preview.hidden = true; preview.classList.remove('ready'); }
  if (confirmation) confirmation.value = '';
  if (commit) commit.disabled = true;
}

function prefillWormPublish(binding, forceName){
  if (!binding) return;
  const select = document.getElementById('wormPublishBinding');
  const selectedUrl = document.getElementById('wormPublishSelectedUrl');
  const nameInput = document.getElementById('wormPublishName');
  const template = document.getElementById('wormTemplate');
  if (select) select.value = binding.id;
  if (selectedUrl) selectedUrl.textContent = binding.endpoint;
  const nextName = defaultWormNvsName(binding);
  if (nameInput && (forceName || !nameInput.value.trim() || nameInput.value === nameInput.dataset.autoName)) {
    nameInput.value = nextName;
    nameInput.dataset.autoName = nextName;
  }
  const xml = binding.wormObject || createWormObject(binding.label, binding.endpoint, binding.poisoning);
  wormPublishSelectionSnapshot = `${binding.id}\n${binding.wormObject || ''}`;
  if (template) template.value = xml;
  setWormValidationStatus(xml);
  invalidateWormPublishPlan();
  setWormPublishStatus(`${binding.label}: canonical WORM XML and NVS fields are ready for local Core inspection.`, true);
}

function populateWormPublishBindings(preferredId){
  const select = document.getElementById('wormPublishBinding');
  const prepare = document.getElementById('wormPublishPrepare');
  if (!select) return;
  const previous = preferredId || select.value;
  const armed = benjiEndpointBindings.filter(binding => binding.enabled !== false);
  select.textContent = '';
  if (!armed.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Wire and arm a Benji first';
    select.appendChild(option);
    if (prepare) prepare.disabled = true;
    const selectedUrl = document.getElementById('wormPublishSelectedUrl');
    if (selectedUrl) selectedUrl.textContent = '';
    invalidateWormPublishPlan();
    return;
  }
  for (const binding of armed) {
    const option = document.createElement('option');
    option.value = binding.id;
    option.textContent = `${binding.label} | ${binding.endpoint}`;
    select.appendChild(option);
  }
  const selected = armed.find(binding => binding.id === previous) || armed[0];
  select.value = selected.id;
  if (prepare) prepare.disabled = false;
  const snapshot = `${selected.id}\n${selected.wormObject || ''}`;
  if (preferredId || snapshot !== wormPublishSelectionSnapshot) prefillWormPublish(selected, false);
  wormPublishSelectionSnapshot = snapshot;
}

function selectedWormPublishBinding(){
  const id = document.getElementById('wormPublishBinding')?.value || '';
  return benjiEndpointBindings.find(binding => binding.id === id && binding.enabled !== false) || null;
}

function wormSourceLabel(response){
  return response?.source === 'local_emercoin_core' ? 'local Emercoin Core' : String(response?.source || 'Public lookup') + ' fallback';
}

function renderResolvedWormRecord(record, source){
  const results = document.getElementById('wormResults');
  if (!results) return;
  results.textContent = '';
  let endpoints;
  try { endpoints = parseWormEndpoints(record?.value); }
  catch (error) {
    setWormStatus(`${record?.name || 'Record'} resolved through ${source}; ${String(error?.message || error)}`, false);
    return;
  }
  if (!endpoints.length) {
    setWormStatus(`${record.name} resolved through ${source}; no benji-endpoint nodes found`, false);
    return;
  }
  for (const item of endpoints) {
    const row = document.createElement('div');
    row.className = 'worm-result';
    const label = document.createElement('strong');
    label.textContent = item.label;
    const endpoint = document.createElement('code');
    endpoint.textContent = item.endpoint;
    const wire = document.createElement('button');
    wire.type = 'button';
    wire.className = 'secondary';
    wire.textContent = 'Wire';
    wire.disabled = record.expired === true;
    wire.title = record.expired === true ? 'This Emercoin NVS record is expired' : `Wire ${item.label}`;
    wire.addEventListener('click', async () => {
      try {
        await wireBenjiEndpoint(item.endpoint, item.label, item.poisoning);
        wire.textContent = 'Wired';
        wire.disabled = true;
      } catch (error) { setWormStatus(String(error?.message || error), false); }
    });
    row.append(label, endpoint, wire);
    results.appendChild(row);
  }
  setWormStatus(`${record.name}: valid WORM Benji XML with ${endpoints.length} endpoint node${endpoints.length === 1 ? '' : 's'} from ${source}${record.expired ? '; record expired' : ''}`, !record.expired);
}

async function resolveWormRecord(name){
  setWormStatus('Resolving WORM record...', true);
  const response = await chrome.runtime.sendMessage({ type: 'RESOLVE_WORM_NVS_RECORD', name });
  if (!response?.ok) throw new Error(response?.error || 'WORM record resolution failed');
  renderResolvedWormRecord(response.record, wormSourceLabel(response));
}

document.getElementById('wormResolveRecord')?.addEventListener('click', async () => {
  try { await resolveWormRecord(document.getElementById('wormNvsName')?.value || ''); }
  catch (error) { setWormStatus(String(error?.message || error), false); }
});

document.getElementById('wormListRecords')?.addEventListener('click', async () => {
  const results = document.getElementById('wormResults');
  try {
    setWormStatus('Reading WORM listing...', true);
    const prefix = document.getElementById('wormNvsName')?.value || 'worm:';
    const response = await chrome.runtime.sendMessage({ type: 'LIST_WORM_NVS_RECORDS', prefix });
    if (!response?.ok) throw new Error(response?.error || 'WORM listing failed');
    if (results) results.textContent = '';
    for (const record of response.records || []) {
      const row = document.createElement('div');
      row.className = 'worm-result';
      const name = document.createElement('code');
      name.textContent = record.name;
      const state = document.createElement('span');
      state.className = 'small';
      state.textContent = record.expired ? 'Expired' : (record.expires_in === null ? 'Expiry unavailable' : `${record.expires_in} blocks remaining`);
      const inspect = document.createElement('button');
      inspect.type = 'button';
      inspect.className = 'secondary';
      inspect.textContent = 'Inspect';
      inspect.addEventListener('click', () => resolveWormRecord(record.name).catch(error => setWormStatus(String(error?.message || error), false)));
      row.append(name, state, inspect);
      results?.appendChild(row);
    }
    setWormStatus(`${(response.records || []).length} record(s) from ${wormSourceLabel(response)}`, true);
  } catch (error) {
    if (results) results.textContent = '';
    setWormStatus(String(error?.message || error), false);
  }
});

document.getElementById('wormPublishBinding')?.addEventListener('change', () => {
  const binding = selectedWormPublishBinding();
  if (binding) prefillWormPublish(binding, true);
});

['wormPublishName', 'wormPublishDays'].forEach(id => document.getElementById(id)?.addEventListener('input', () => {
  invalidateWormPublishPlan();
  setWormPublishStatus('Publish fields changed. Prepare the write again before any on-chain action.', false);
}));

document.getElementById('wormPublishConfirmation')?.addEventListener('input', event => {
  const commit = document.getElementById('wormPublishCommit');
  if (commit) commit.disabled = !(wormPublishToken && event.currentTarget.value === 'PUBLISH');
});

document.getElementById('wormPublishPrepare')?.addEventListener('click', async () => {
  invalidateWormPublishPlan();
  try {
    const binding = selectedWormPublishBinding();
    if (!binding) throw new Error('Wire and arm a Benji before preparing an NVS write');
    const validated = validateWormObject(binding.wormObject || '');
    if (validated.endpoints.length !== 1 || validated.endpoints[0].endpoint !== binding.endpoint) throw new Error('The armed Benji WORM does not match its exact endpoint');
    const valueBytes = new TextEncoder().encode(validated.source).byteLength;
    if (valueBytes > 20 * 1024) throw new Error('WORM XML exceeds Emercoin NVS 20 KiB value limit');
    const name = String(document.getElementById('wormPublishName')?.value || '').trim();
    if (!name.startsWith('worm:')) throw new Error('The NVS record name must begin with worm:');
    if (new TextEncoder().encode(name).byteLength > 512) throw new Error('Emercoin NVS names cannot exceed 512 UTF-8 bytes');
    const days = Number(document.getElementById('wormPublishDays')?.value);
    if (!Number.isInteger(days) || days < 1 || days > 9999) throw new Error('Lease days must be a whole number from 1 to 9999');
    await saveEmercoinConnection(false);
    setWormPublishStatus('Checking the exact name and wallet ownership through local Emercoin Core...', true);
    const response = await chrome.runtime.sendMessage({
      type:'PREPARE_WORM_NVS_PUBLISH', bindingId:binding.id, name, days
    });
    if (!response?.ok) throw new Error(response?.error || 'WORM write preparation failed');
    const prepared = response.prepared;
    if (prepared.source !== 'local_emercoin_core' || prepared.xml !== validated.source || prepared.schemaVersion !== '1') throw new Error('Local Core preparation did not return the exact verified WORM schema-v1 value');
    wormPublishToken = prepared.token;
    const template = document.getElementById('wormTemplate');
    if (template) template.value = prepared.xml;
    const preview = document.getElementById('wormPublishPreview');
    if (preview) { preview.hidden = false; preview.classList.add('ready'); }
    const operation = document.getElementById('wormPublishOperation');
    if (operation) operation.textContent = prepared.operation === 'name_new'
      ? 'Ready to create a new on-chain NVS record with name_new'
      : 'Ready to update your wallet-owned on-chain NVS record with name_update';
    const previewName = document.getElementById('wormPublishPreviewName');
    const previewBytes = document.getElementById('wormPublishPreviewBytes');
    const previewDaysLabel = document.getElementById('wormPublishPreviewDaysLabel');
    const previewDays = document.getElementById('wormPublishPreviewDays');
    const previewHash = document.getElementById('wormPublishPreviewHash');
    if (previewName) previewName.textContent = prepared.name;
    if (previewBytes) previewBytes.textContent = `${prepared.valueBytes} of 20480 bytes | WORM schema v${prepared.schemaVersion}`;
    if (previewDaysLabel) previewDaysLabel.textContent = prepared.operation === 'name_new' ? 'Initial lease' : 'Extension';
    if (previewDays) previewDays.textContent = `${prepared.days} days`;
    if (previewHash) previewHash.textContent = prepared.hash;
    setWormPublishStatus(`Prepared through local Emercoin Core. This authorization expires at ${new Date(prepared.expiresAt).toLocaleTimeString()}.`, true);
  } catch (error) {
    invalidateWormPublishPlan();
    setWormPublishStatus(String(error?.message || error), false);
  }
});

document.getElementById('wormPublishCommit')?.addEventListener('click', async () => {
  const commit = document.getElementById('wormPublishCommit');
  const confirmation = document.getElementById('wormPublishConfirmation');
  const token = wormPublishToken;
  if (!token || confirmation?.value !== 'PUBLISH') return;
  if (commit) commit.disabled = true;
  try {
    setWormPublishStatus('Revalidating the armed Benji and writing through local Emercoin Core...', true);
    const response = await chrome.runtime.sendMessage({ type:'COMMIT_WORM_NVS_PUBLISH', token, confirmation:'PUBLISH' });
    wormPublishToken = '';
    if (!response?.ok) throw new Error(response?.error || 'Emercoin NVS write failed');
    const published = response.published;
    const result = document.getElementById('wormPublishResult');
    if (result) {
      result.textContent = '';
      const title = document.createElement('strong');
      title.textContent = published.operation === 'name_new' ? 'WORM creation submitted to Emercoin' : 'WORM update submitted to Emercoin';
      const details = document.createElement('div');
      details.className = 'small';
      const daysDescription = published.operation === 'name_new' ? `${published.days} initial lease days` : `${published.days} days added`;
      details.textContent = `NVS name: ${published.name} | SHA-256: ${published.hash} | ${published.valueBytes} bytes | ${daysDescription}${published.transactionId ? ` | Transaction: ${published.transactionId}` : ''}`;
      result.append(title, details);
    }
    if (confirmation) confirmation.value = '';
    setWormPublishStatus('Local Emercoin Core accepted the on-chain transaction. Confirmation now depends on the Emercoin network.', true);
  } catch (error) {
    wormPublishToken = '';
    if (confirmation) confirmation.value = '';
    setWormPublishStatus(String(error?.message || error), false);
  }
});

document.getElementById('emercoinLocalRpcPassword')?.addEventListener('input', () => { emercoinPasswordDirty = true; });
async function saveEmercoinConnection(announce){
    const emercoinNvs = {
      localRpcUrl: document.getElementById('emercoinLocalRpcUrl')?.value || '',
      localRpcUser: document.getElementById('emercoinLocalRpcUser')?.value || '',
      publicFallbackUrl: document.getElementById('emercoinPublicFallbackUrl')?.value || '',
      publicFallbackEnabled: !!document.getElementById('emercoinPublicFallbackEnabled')?.checked,
      wormRecordPrefix: document.getElementById('wormNvsName')?.value || 'worm:'
    };
    const saved = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', config: { emercoinNvs } });
    if (!saved?.ok) throw new Error(saved?.error || 'Connection settings were not saved');
    if (emercoinPasswordDirty) {
      const password = document.getElementById('emercoinLocalRpcPassword')?.value || '';
      const secret = await chrome.runtime.sendMessage({ type: 'SET_EMERCOIN_RPC_PASSWORD', password });
      if (!secret?.ok) throw new Error(secret?.error || 'RPC password was not saved');
      emercoinPasswordDirty = false;
      const passwordInput = document.getElementById('emercoinLocalRpcPassword');
      if (passwordInput) passwordInput.value = '';
    }
    const state = await chrome.runtime.sendMessage({ type: 'GET_EMERCOIN_RPC_PASSWORD_STATE' });
    const stateElement = document.getElementById('emercoinPasswordState');
    if (stateElement) stateElement.textContent = state?.passwordStored ? 'Password stored locally' : 'No password stored';
    if (announce !== false) setWormStatus('Emercoin connection saved', true);
    return saved.config?.emercoinNvs || emercoinNvs;
}
document.getElementById('emercoinSaveConnection')?.addEventListener('click', async () => {
  try { await saveEmercoinConnection(true); }
  catch (error) { setWormStatus(String(error?.message || error), false); }
});

document.getElementById('wormCopyTemplate')?.addEventListener('click', async () => {
  try {
    const payload = document.getElementById('wormTemplate')?.value || '';
    const validated = validateWormObject(payload);
    await navigator.clipboard.writeText(validated.source);
    setWormStatus(`Validated WORM XML copied (${validated.endpoints.length} endpoint node${validated.endpoints.length === 1 ? '' : 's'})`, true);
  } catch (error) { setWormStatus(String(error?.message || error), false); }
});

document.getElementById('wormDownloadTemplate')?.addEventListener('click', () => {
  try {
    const validated = validateWormObject(document.getElementById('wormTemplate')?.value || '');
    const objectUrl = URL.createObjectURL(new Blob([validated.source], { type: 'application/xml' }));
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = 'benji-endpoint-controls.worm.xml';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
    setWormStatus(`Validated WORM XML downloaded (${validated.endpoints.length} endpoint node${validated.endpoints.length === 1 ? '' : 's'})`, true);
  } catch (error) { setWormStatus(String(error?.message || error), false); }
});

document.getElementById('benjiEndpointLabel')?.addEventListener('input', updateWormTemplate);
document.getElementById('benjiEndpointUrl')?.addEventListener('input', () => {
  renderCollectorIdentity();
  updateWormTemplate();
});
document.getElementById('collectorDirectorySearch')?.addEventListener('input', renderCollectorDirectory);
document.getElementById('cleanupPacketClose')?.addEventListener('click', closeCleanupPacketBuilder);
document.getElementById('cleanupPacketDownload')?.addEventListener('click', () => {
  try { downloadCleanupPacket(); }
  catch (error) { setCleanupPacketStatus(String(error?.message || error), false); }
});
document.getElementById('cleanupPacketCopy')?.addEventListener('click', async () => {
  try {
    const payload = cleanupPacketJSON();
    await navigator.clipboard.writeText(payload);
    const packet = JSON.parse(payload);
    setCleanupPacketStatus(`${packet.arguments.records.length} independent reference${packet.arguments.records.length === 1 ? '' : 's'} authorized for MCP preparation. Packet copied; nothing was submitted yet.`, true);
  } catch (error) { setCleanupPacketStatus(String(error?.message || error), false); }
});
document.getElementById('collectorShowArmed')?.addEventListener('click', event => {
  showArmedCollectorsFirst = !showArmedCollectorsFirst;
  event.currentTarget.setAttribute('aria-pressed', showArmedCollectorsFirst ? 'true' : 'false');
  event.currentTarget.textContent = showArmedCollectorsFirst ? 'Armed collectors first' : 'Show armed first';
  renderCollectorDirectory();
});
document.getElementById('collectorClearCases')?.addEventListener('click', async () => {
  collectorDeletionCases = {};
  await chrome.storage.local.remove('collector_deletion_cases');
  renderCollectorDirectory();
  const status = document.getElementById('collectorDirectoryStatus');
  if (status) status.textContent = 'Local deletion-case history cleared. The bundled collector directory was not changed.';
});
[
  'benjiPoisonScreenGeometry', 'benjiPoisonBrowserIdentity', 'benjiPoisonDirectIdentifiers',
  'benjiPoisonPrivateUrls', 'benjiPoisonGeography', 'benjiPoisonOrganizations',
  'benjiPoisonReputation', 'benjiPoisonReplacementUrl', 'benjiPoisonOrganizationNames'
].forEach(id => document.getElementById(id)?.addEventListener('input', () => {
  document.querySelectorAll('.counterplay-option').forEach(button => button.setAttribute('aria-pressed', 'false'));
  const impact = document.getElementById('counterplayImpact');
  if (impact) impact.textContent = 'Custom counterplay: this collector will receive exactly the supported transformations selected under Tune the details.';
  updateWormTemplate();
}));
updateWormTemplate();
loadCollectorCatalog();

// Robust time formatters
function timeMs(ts){
  let ms = Number(ts);
  if (!isFinite(ms)){
    const p = (typeof ts === 'string') ? Date.parse(ts) : NaN;
    ms = isFinite(p) ? p : Date.now();
  }
  return ms;
}
function timeStr(ts){
  const d = new Date(timeMs(ts));
  if (isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2,'0');
  const mm = String(d.getMinutes()).padStart(2,'0');
  const ss = String(d.getSeconds()).padStart(2,'0');
  return `${hh}:${mm}:${ss}`;
}
function timeFull(ts){
  const d = new Date(timeMs(ts));
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mon = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  const hh = String(d.getHours()).padStart(2,'0');
  const mm = String(d.getMinutes()).padStart(2,'0');
  const ss = String(d.getSeconds()).padStart(2,'0');
  return `${yyyy}-${mon}-${day} ${hh}:${mm}:${ss}`;
}

// Live log (tab) removed

// Preview modal wiring
document.getElementById('seeAsTab')?.addEventListener('click', async ()=>{
  try {
    const url = chrome.runtime.getURL('live.html');
    if (!(chrome.tabs && chrome.tabs.query && chrome.tabs.update && chrome.tabs.create)) {
      window.open(url, '_blank');
      return;
    }
    const tabs = await chrome.tabs.query({ url });
    if (Array.isArray(tabs) && tabs.length && typeof tabs[0].id === 'number') {
      const t = tabs[0];
      try { await chrome.tabs.update(t.id, { active: true }); } catch {}
      if (typeof t.windowId === 'number' && chrome.windows && chrome.windows.update) {
        try { await chrome.windows.update(t.windowId, { focused: true }); } catch {}
      }
    } else {
      await chrome.tabs.create({ url });
    }
  } catch {}
});

// Transfer ordinary protection preferences only. Never import logging consent,
// wallet or Suite connections, disabled protection, or replacement Benji rules.
function portableSettings(config) {
  const out = {};
  if (['baseline','moderate','strict'].includes(config.mode)) out.mode = config.mode;
  for (const key of ['whitelist','whitelistPaths','blacklist','blacklistPaths','whitelistExactHosts','denyHosts']) {
    if (!(key in config)) continue;
    const entries = config[key];
    if (!Array.isArray(entries) || entries.length > 1000 ||
        entries.some(v => typeof v !== 'string' || !v.trim() || v.length > 2048)) {
      throw new Error('Invalid list of sites.');
    }
    out[key] = entries;
  }
  const modules = {};
  for (const key of ['canvasNoise','audioNoise','webglNoise','perfQuantize','navigatorClamp','timezone','storageHygiene','stripHeadersLimited']) {
    if (typeof config.modules?.[key] === 'boolean') modules[key] = config.modules[key];
  }
  if (Object.keys(modules).length) out.modules = modules;
  if (!Object.keys(out).length) throw new Error('No compatible protection settings found.');
  return out;
}

document.getElementById('exportConfig')?.addEventListener('click', async () => {
  const status = document.getElementById('status');
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
    if (!response || !response.ok) throw new Error(response?.error || 'Configuration unavailable');
    const exportConfig = portableSettings(response.config);
    const payload = JSON.stringify(exportConfig, null, 2) + '\n';
    const objectUrl = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `privateness-configuration-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
    if (status) { status.textContent = 'Settings exported. Site lists are included.'; status.className = 'small ok'; }
  } catch (error) {
    if (status) { status.textContent = String(error?.message || error); status.className = 'small'; }
  }
});

document.getElementById('importConfig')?.addEventListener('click', () => {
  document.getElementById('configImportFile')?.click();
});

document.getElementById('configImportFile')?.addEventListener('change', async (event) => {
  const status = document.getElementById('status');
  const input = event.currentTarget;
  try {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) throw new Error('Choose a settings file smaller than 1 MB.');
    const imported = JSON.parse(await file.text());
    if (!imported || typeof imported !== 'object' || Array.isArray(imported)) throw new Error('Configuration must be a JSON object');
    const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', config: portableSettings(imported) });
    if (!response || !response.ok) throw new Error(response?.error || 'Import failed');
    await loadConfig();
    await updateLogs();
    if (status) { status.textContent = 'Settings imported. Benji rules and connections were kept.'; status.className = 'small ok'; }
  } catch (error) {
    if (status) { status.textContent = String(error?.message || error); status.className = 'small'; }
  } finally {
    input.value = '';
  }
});

function formatPayloadPreview(text){
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text || '(empty)'; }
}
async function openPreview(comparisonId, meta){
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_COMPARISON', comparisonId });
    if (!response || !response.ok) throw new Error('Before/after comparison expired with the browser extension session');
    const modal = document.getElementById('previewModal');
    const before = document.getElementById('previewBefore');
    const after = document.getElementById('previewAfter');
    const m = document.getElementById('previewMeta');
    if (!modal || !before || !after) return;
    before.textContent = formatPayloadPreview(response.comparison?.before || '');
    after.textContent = formatPayloadPreview(response.comparison?.after || '');
    let endpoint = '';
    if (meta?.endpointId) {
      try {
        const endpointResponse = await chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId: meta.endpointId });
        if (endpointResponse?.ok) endpoint = endpointResponse.endpoint;
      } catch {}
    }
    if (m) m.textContent = `${meta?.method||''} ${endpoint || 'URL expired with browser session'}`.trim();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden','false');
  } catch (error) {
    const status = document.getElementById('status');
    if (status) { status.textContent = String(error?.message || error); status.className = 'small'; }
  }
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  closePreview();
  closeWhitelistChooser();
  closeBlacklistChooser();
});
function closePreview(){
  try { const modal = document.getElementById('previewModal'); if (modal){ modal.classList.remove('open'); modal.setAttribute('aria-hidden','true'); } } catch {}
}
document.getElementById('previewClose')?.addEventListener('click', closePreview);
document.getElementById('previewModal')?.addEventListener('click', (e)=>{ if (e.target && e.target.id === 'previewModal') closePreview(); });

// Wipe Browsing Data wiring
function collectWipeTypes(){
  const map = {
    wd_history: 'history',
    wd_downloads: 'downloads',
    wd_cookies: 'cookies',
    wd_cache: 'cache',
    wd_cacheStorage: 'cacheStorage',
    wd_localStorage: 'localStorage',
    wd_indexedDB: 'indexedDB',
    wd_serviceWorkers: 'serviceWorkers',
    wd_fileSystems: 'fileSystems',
    wd_formData: 'formData'
  };
  const out = [];
  for (const id in map){ const el = document.getElementById(id); if (el && el.checked) out.push(map[id]); }
  return out;
}
async function doWipe(){
  const btn = document.getElementById('wd_wipe');
  const status = document.getElementById('wd_status');
  const preset = document.getElementById('wd_preset').value;
  const types = collectWipeTypes();
  if (!types.length){ if (status){ status.textContent = 'Select at least one type'; status.className='small'; } return; }
  try {
    const range = document.getElementById('wd_preset').selectedOptions[0].textContent;
    const selected = [...document.querySelectorAll('input[id^="wd_"]:checked')].map(el => el.closest('label').textContent.trim());
    if (!confirm(['Clear browser data for this profile?', range, selected.join(', '), 'You may be signed out of sites. This cannot be undone.'].join('\n\n'))) return;
    btn.disabled = true; if (status){ status.textContent = 'Clearing…'; status.className='small'; }
    const res = await chrome.runtime.sendMessage({ type: 'WIPE_DATA', preset, types, confirmed:true });
    if (res && res.ok){ if (status){ status.textContent = `Done (${(res.wiped||[]).length} types)`; status.className='small ok'; } }
    else { if (status){ status.textContent = `Failed: ${res && res.error ? res.error : 'unknown error'}`; status.className='small'; } }
  } catch (e) {
    if (status){ status.textContent = `Error: ${String(e&&e.message||e)}`; status.className='small'; }
  } finally { btn.disabled = false; }
}
document.getElementById('wd_wipe')?.addEventListener('click', doWipe);
// Copy preview
async function copyPreview(){
  try {
    const body = document.getElementById('previewAfter');
    const text = body ? body.textContent || '' : '';
    if (!text) return;
    if (navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    const btn = document.getElementById('previewCopy'); if (btn){ const old = btn.textContent; btn.textContent = 'Copied'; setTimeout(()=>btn.textContent=old, 1200); }
  } catch {}
}
document.getElementById('previewCopy')?.addEventListener('click', copyPreview);

// Whitelist choice modal wiring
let WL_REQ_URL = '';
let WL_INIT_URL = '';
let WL_ON_DONE = null;
function openWhitelistChooser(requestUrl, initiatorUrl, onDone){
  try {
    WL_REQ_URL = String(requestUrl||'');
    WL_INIT_URL = String(initiatorUrl||'');
    WL_ON_DONE = typeof onDone === 'function' ? onDone : null;
    const modal = document.getElementById('wlModal');
    const meta = document.getElementById('wlMeta');
    if (meta){
      const shown = WL_REQ_URL || WL_INIT_URL;
      try { const u = new URL(shown); meta.textContent = `${u.origin}${u.pathname}`; } catch { meta.textContent = shown; }
    }
    if (modal){ modal.classList.add('open'); modal.setAttribute('aria-hidden','false'); }
  } catch {}
}
function closeWhitelistChooser(){
  try {
    const modal = document.getElementById('wlModal');
    if (modal){ modal.classList.remove('open'); modal.setAttribute('aria-hidden','true'); }
    WL_REQ_URL=''; WL_INIT_URL=''; WL_ON_DONE=null;
  } catch {}
}
document.getElementById('wlClose')?.addEventListener('click', closeWhitelistChooser);
document.getElementById('wlModal')?.addEventListener('click', (e)=>{ if (e.target && e.target.id === 'wlModal') closeWhitelistChooser(); });
document.getElementById('wlDomain')?.addEventListener('click', async ()=>{
  // Domain allow: use initiator origin (site), fallback to request origin
  const full = WL_INIT_URL || WL_REQ_URL;
  if (!full) return;
  try {
    const u = new URL(full);
    const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_WHITELIST', origin: u.origin });
    if (res && res.ok){
      updateWhitelist();
      if (WL_ON_DONE) try { WL_ON_DONE(); } catch {}
    }
  } catch {}
  closeWhitelistChooser();
});
document.getElementById('wlPath')?.addEventListener('click', async ()=>{
  // Path allow: use request URL origin+pathname
  const full = WL_REQ_URL;
  if (!full) return;
  try {
    const u = new URL(full);
    let pathKey = u.origin + u.pathname;
    if (!pathKey.endsWith('/')) pathKey += '/';
    const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_WHITELIST_PATHS', path: pathKey });
    if (res && res.ok){
      updateWhitelistPaths();
      if (WL_ON_DONE) try { WL_ON_DONE(); } catch {}
    }
  } catch {}
  closeWhitelistChooser();
});

// Blacklist choice modal wiring
let BL_REQ_URL = '';
let BL_INIT_URL = '';
let BL_ON_DONE = null;
function openBlacklistChooser(requestUrl, initiatorUrl, onDone){
  try {
    BL_REQ_URL = String(requestUrl||'');
    BL_INIT_URL = String(initiatorUrl||'');
    BL_ON_DONE = typeof onDone === 'function' ? onDone : null;
    const modal = document.getElementById('blModal');
    const meta = document.getElementById('blMeta');
    if (meta){
      const shown = BL_REQ_URL || BL_INIT_URL;
      try { const u = new URL(shown); meta.textContent = `${u.origin}${u.pathname}`; } catch { meta.textContent = shown; }
    }
    if (modal){ modal.classList.add('open'); modal.setAttribute('aria-hidden','false'); }
  } catch {}
}
function closeBlacklistChooser(){
  try {
    const modal = document.getElementById('blModal');
    if (modal){ modal.classList.remove('open'); modal.setAttribute('aria-hidden','true'); }
    BL_REQ_URL=''; BL_INIT_URL=''; BL_ON_DONE=null;
  } catch {}
}
document.getElementById('blClose')?.addEventListener('click', closeBlacklistChooser);
document.getElementById('blModal')?.addEventListener('click', (e)=>{ if (e.target && e.target.id === 'blModal') closeBlacklistChooser(); });
document.getElementById('blDomain')?.addEventListener('click', async ()=>{
  // Domain block: use initiator origin (site), fallback to request origin
  const full = BL_INIT_URL || BL_REQ_URL;
  if (!full) return;
  try {
    const u = new URL(full);
    const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_BLACKLIST', origin: u.origin });
    if (res && res.ok){
      updateBlacklist();
      if (BL_ON_DONE) try { BL_ON_DONE(); } catch {}
    }
  } catch {}
  closeBlacklistChooser();
});
document.getElementById('blPath')?.addEventListener('click', async ()=>{
  // Path block: use request URL origin+pathname
  const full = BL_REQ_URL;
  if (!full) return;
  try {
    const u = new URL(full);
    let pathKey = u.origin + u.pathname;
    if (!pathKey.endsWith('/')) pathKey += '/';
    const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_BLACKLIST_PATHS', path: pathKey });
    if (res && res.ok){
      updateBlacklistPaths();
      if (BL_ON_DONE) try { BL_ON_DONE(); } catch {}
    }
  } catch {}
  closeBlacklistChooser();
});

// Defunct names list UI
function renderDefunctList(items){
  try {
    const list = document.getElementById('defunctList');
    const empty = document.getElementById('defunctEmpty');
    if (!list || !empty) return;
    list.innerHTML = '';
    const vals = (items||[]).map(x=>String(x).trim()).filter(Boolean);
    if (!vals.length){ empty.style.display=''; list.style.display='none'; return; }
    empty.style.display='none'; list.style.display='';
    for (const val of vals){
      const li = document.createElement('li'); li.style.margin='2px 0';
      const txt = document.createElement('span'); txt.textContent = val; li.appendChild(txt);
      const rm = document.createElement('button'); rm.textContent='Remove'; rm.className='secondary'; rm.style.marginLeft='8px';
      rm.addEventListener('click', ()=>{ li.remove(); if (!document.querySelector('#defunctList li')){ empty.style.display=''; list.style.display='none'; } });
      li.appendChild(rm);
      list.appendChild(li);
    }
  } catch {}
}
function getDefunctList(){
  const out = [];
  try {
    const list = document.getElementById('defunctList');
    if (!list) return out;
    list.querySelectorAll('li span').forEach(s=>{ const v = String(s.textContent||'').trim(); if (v) out.push(v); });
  } catch {}
  return out;
}
function addDefunct(){
  const input = document.getElementById('defunctInput');
  if (!input) return;
  const val = String(input.value||'').trim();
  if (!val) return;
  const current = new Set(getDefunctList().map(v=>v.toLowerCase()));
  if (current.has(val.toLowerCase())){ input.value=''; return; }
  const list = document.getElementById('defunctList'); const empty = document.getElementById('defunctEmpty');
  if (empty) empty.style.display='none'; if (list) list.style.display='';
  const li = document.createElement('li'); li.style.margin='2px 0';
  const txt = document.createElement('span'); txt.textContent = val; li.appendChild(txt);
  const rm = document.createElement('button'); rm.textContent='Remove'; rm.className='secondary'; rm.style.marginLeft='8px';
  rm.addEventListener('click', ()=>{ li.remove(); const any = document.querySelector('#defunctList li'); if (!any && empty && list){ empty.style.display=''; list.style.display='none'; } });
  li.appendChild(rm);
  list.appendChild(li);
  input.value='';
}
document.getElementById('defunctAdd')?.addEventListener('click', (e)=>{ e.preventDefault?.(); addDefunct(); });
document.getElementById('defunctAimBenji')?.addEventListener('click', () => {
  const fightBack = document.getElementById('fightBack');
  const tuning = document.getElementById('counterplayTuning');
  if (fightBack) fightBack.open = true;
  if (tuning) tuning.open = true;
  const target = document.getElementById('benjiPoisonOrganizationNames');
  target?.scrollIntoView({ block:'center' });
  target?.focus();
});

const MODE_NOTES = {
  baseline: 'Essential protection with minimal changes to websites.',
  moderate: 'A practical balance of privacy and compatibility.',
  strict: 'Actively transforms selected tracking data.'
};
function syncSimpleControls(cfg){
  const selectedMode = cfg?.mode || document.getElementById('mode')?.value || 'strict';
  document.querySelectorAll('#modeButtons button[data-mode]').forEach(button => {
    button.setAttribute('aria-pressed', button.dataset.mode === selectedMode ? 'true' : 'false');
  });
  const note = document.getElementById('modeNote');
  if (note) note.textContent = MODE_NOTES[selectedMode] || MODE_NOTES.strict;
  const enabled = cfg?.enabled !== false;
  const dot = document.getElementById('protectionStatusDot');
  const text = document.getElementById('protectionStatusText');
  dot?.classList.toggle('off', !enabled);
  if (text) text.textContent = enabled ? 'Protection is active' : 'Protection is paused';
}

async function loadConfig(){
  const res = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
  const cfg = (res && res.ok) ? res.config : null;
  if (!cfg) return;
  const mode = document.getElementById('mode');
  if (mode) mode.value = cfg.mode || 'strict';
  syncSimpleControls(cfg);
  const ids = ['canvasNoise','audioNoise','webglNoise','perfQuantize','navigatorClamp','timezone','storageHygiene'];
  for (const id of ids){
    const el = document.getElementById(id);
    if (el) el.checked = !!(cfg.modules||{})[id];
  }
  syncActivityControls(cfg);
  // Threat scope button initial label
  const scopeBtn = document.getElementById('threatScope');
  if (scopeBtn) scopeBtn.textContent = `Scope: ${cfg.statsPerTab ? 'This tab' : 'Global'}`;
  const pc = cfg.modules?.poisonConfig || {};
  // Custom defunct names list
  renderDefunctList(Array.isArray(pc.defunctNames) ? pc.defunctNames : []);
  benjiEndpointBindings = Array.isArray(cfg.benjiEndpoints) ? cfg.benjiEndpoints : [];
  let rebuiltWormObjects = 0;
  for (const binding of benjiEndpointBindings) {
    try {
      const canonical = createWormObject(binding.label, binding.endpoint, binding.poisoning);
      if (binding.wormObject !== canonical) {
        binding.wormObject = canonical;
        rebuiltWormObjects++;
      }
    } catch {
      binding.wormObject = '';
    }
  }
  if (rebuiltWormObjects) {
    try { await persistBenjiEndpoints(); }
    catch (error) { setBenjiEndpointStatus(`Saved WORM objects could not be upgraded to schema v1: ${String(error?.message || error)}`, false); }
  }
  renderBenjiEndpoints();
  const emercoinNvs = cfg.emercoinNvs || {};
  const localRpcUrl = document.getElementById('emercoinLocalRpcUrl');
  const localRpcUser = document.getElementById('emercoinLocalRpcUser');
  const publicFallbackUrl = document.getElementById('emercoinPublicFallbackUrl');
  const publicFallbackEnabled = document.getElementById('emercoinPublicFallbackEnabled');
  const wormNvsName = document.getElementById('wormNvsName');
  if (localRpcUrl) localRpcUrl.value = emercoinNvs.localRpcUrl || 'http://127.0.0.1:6662/';
  if (localRpcUser) localRpcUser.value = emercoinNvs.localRpcUser || '';
  if (publicFallbackUrl) publicFallbackUrl.value = emercoinNvs.publicFallbackUrl || 'https://emerapi.info/graphql';
  if (publicFallbackEnabled) publicFallbackEnabled.checked = emercoinNvs.publicFallbackEnabled !== false;
  if (wormNvsName) wormNvsName.value = emercoinNvs.wormRecordPrefix || 'worm:';
  try {
    const passwordState = await chrome.runtime.sendMessage({ type: 'GET_EMERCOIN_RPC_PASSWORD_STATE' });
    const passwordStateElement = document.getElementById('emercoinPasswordState');
    if (passwordStateElement) passwordStateElement.textContent = passwordState?.passwordStored ? 'Password stored locally' : 'No password stored';
  } catch {}
}

async function saveConfig(){
  const mode = document.getElementById('mode')?.value || 'strict';
  const ids = ['canvasNoise','audioNoise','webglNoise','perfQuantize','navigatorClamp','timezone','storageHygiene'];
  const modules = {};
  for (const id of ids){
    const el = document.getElementById(id); modules[id] = !!el.checked;
  }
  modules.poisonConfig = { defunctNames: getDefunctList() };
  const status = document.getElementById('status');
  try {
    const reply = await chrome.runtime.sendMessage({ type:'SET_CONFIG', config:{ mode, modules } });
    if (!reply?.ok) throw new Error(reply?.error || 'Could not save browser controls.');
  } catch (error) {
    status.textContent = error.message;
    status.className = 'small';
    return;
  }
  status.textContent = 'Saved. Reload open pages to apply changes.';
  status.className = 'small ok';
  setTimeout(()=>{ status.textContent=''; status.className='small'; }, 1500);
}

// Recent threats rendering
function renderLogs(logs){
  const empty = document.getElementById('logsEmpty');
  const table = document.getElementById('logsTable');
  const body = document.getElementById('logsBody');
  if (!empty || !table || !body) return;
  body.innerHTML = '';
  latestEndpointEvents = Array.isArray(logs) ? logs : [];
  // Do not replace a user's unsaved rule editor during the periodic refresh.
  if (!document.querySelector('.benji-edit-panel:not([hidden])')) renderBenjiEndpoints();
  // Show all items (newest first); scroll container in options.html limits visible rows
  const items = (logs || []).slice().reverse();
  if (!items.length){
    empty.style.display = '';
    table.style.display = 'none';
    return;
  }
  empty.style.display = 'none';
  table.style.display = '';
  for (const l of items){
    const tr = document.createElement('tr');
    function td(text){ const el = document.createElement('td'); el.style.padding = '6px 8px'; el.textContent = text; return el; }
    const t = timeStr(l.time ?? l.ts);
    const r = String(l.ruleId || '');
    const isAudit = String(l.action||'').toLowerCase().endsWith('audit') || r.includes('(audit)');
    tr.appendChild(td(t));
    // Column 2: resolve the complete URL from the current in-memory event buffer.
    {
      const urlTd = document.createElement('td');
      urlTd.style.padding = '6px 8px';
      urlTd.style.whiteSpace = 'normal';
      urlTd.style.overflowWrap = 'anywhere';
      urlTd.textContent = 'Resolving URL...';
      const endpointId = l.request?.endpointId || '';
      if (l.request?.endpoint) {
        urlTd.textContent = l.request.endpoint;
      } else if (endpointId) {
        chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId }).then(response => {
          urlTd.textContent = response?.ok ? response.endpoint : 'URL expired with browser session';
        }).catch(() => { urlTd.textContent = 'URL expired with browser session'; });
      } else urlTd.textContent = 'No network URL';
      tr.appendChild(urlTd);
    }
    // Before/after bodies live only in extension session memory and expire with the browser session.
    if (l.comparisonId && !isAudit){
      const el = document.createElement('td'); el.style.padding = '6px 8px';
      const link = document.createElement('button'); link.type = 'button'; link.className = 'link'; link.textContent = String(l.action || '') === 'benji_modify' ? 'Request changed' : 'View before / after';
      link.addEventListener('click', ()=>{
        openPreview(l.comparisonId, { endpointId: l.request?.endpointId||'', method: l.request?.method||'' });
      });
      el.appendChild(link); tr.appendChild(el);
    } else {
      const results = {redirect:'Redirected', block:'Blocked', suppress:'Suppressed', unchanged:'No recorded change', 'browsingData.remove':'Cleared'};
      const ruleTd = td(isAudit ? 'Observed' : results[l.action] || r);
      ruleTd.style.whiteSpace = 'nowrap';
      tr.appendChild(ruleTd);
    }
    // Action buttons: Whitelist and Blacklist choices
    const actionTd = document.createElement('td'); actionTd.style.padding = '6px 8px'; actionTd.className = 'activity-actions';
    const wbtn = document.createElement('button');
    wbtn.textContent = 'Whitelist…';
    wbtn.style.padding = '4px 8px';
    wbtn.title = 'Add to whitelist: choose domain or path';
    const bbtn = document.createElement('button');
    bbtn.textContent = 'Blacklist…';
    bbtn.className = 'secondary';
    bbtn.style.padding = '4px 8px';
    bbtn.style.marginLeft = '8px';
    bbtn.title = 'Add to blacklist: choose domain or path';
    const benjiButton = document.createElement('button');
    const delivered = String(l.action || '') === 'benji_modify';
    benjiButton.textContent = delivered ? 'Compare changes' : 'Fight back';
    benjiButton.className = delivered ? 'benji-proof-button' : 'secondary';
    benjiButton.style.padding = '4px 8px';
    benjiButton.style.marginLeft = '8px';
    benjiButton.title = delivered ? 'Compare the recorded request previews.' : 'Bring this real URL into Fight back, review its counterplay, then arm Benji.';
    benjiButton.setAttribute('aria-describedby', 'benjiTermsHelp');
    actionTd.appendChild(wbtn);
    actionTd.appendChild(bbtn);
    actionTd.appendChild(benjiButton);
    wbtn.addEventListener('click', ()=>{
      chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId: l.request?.endpointId || '' }).then(response => {
        if (!response?.ok) throw new Error('Raw endpoint expired; wait for the next matching event');
        openWhitelistChooser(response.endpoint, '', ()=>{ wbtn.textContent = 'Whitelisted'; wbtn.disabled = true; });
      }).catch(error => setBenjiEndpointStatus(String(error?.message || error), false));
    });
    bbtn.addEventListener('click', ()=>{
      chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId: l.request?.endpointId || '' }).then(response => {
        if (!response?.ok) throw new Error('Raw endpoint expired; wait for the next matching event');
        openBlacklistChooser(response.endpoint, '', ()=>{ bbtn.textContent = 'Blacklisted'; bbtn.disabled = true; });
      }).catch(error => setBenjiEndpointStatus(String(error?.message || error), false));
    });
    benjiButton.addEventListener('click', async ()=>{
      try {
        if (delivered && l.comparisonId) {
          openPreview(l.comparisonId, { endpointId:l.request?.endpointId || '', method:l.request?.method || '' });
          return;
        }
        const response = await chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId: l.request?.endpointId || '' });
        if (!response?.ok) throw new Error('Raw endpoint expired; wait for the next matching event');
        const endpoint = normalizeBenjiEndpoint(response.endpoint);
        prepareBenjiTarget(endpoint, new URL(endpoint).hostname);
      } catch (error) {
        setBenjiEndpointStatus(String(error?.message || error), false);
      }
    });
    tr.appendChild(actionTd);
    body.appendChild(tr);
  }
}

async function updateLogs(){
  try {
    // Decide source based on audit mode
    const cfgRes = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
    const audit = (cfgRes && cfgRes.ok && cfgRes.config) ? !!cfgRes.config.auditMode : false;
    if (audit){
      const res = await chrome.runtime.sendMessage({ type: 'GET_LOGS' });
      if (res && res.ok) renderLogs(res.logs || []);
    } else {
      const res = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
      if (res && res.ok) renderLogs((res.logs || []).slice(-100));
    }
  } catch {}
}

document.getElementById('save')?.addEventListener('click', saveConfig);
document.querySelectorAll('#modeButtons button[data-mode]').forEach(button => {
  button.addEventListener('click', async () => {
    const mode = button.dataset.mode;
    const select = document.getElementById('mode');
    if (select) select.value = mode;
    syncSimpleControls({ mode, enabled: document.getElementById('benji')?.classList.contains('on') });
    await chrome.runtime.sendMessage({ type: 'SET_CONFIG', config: { mode } });
  });
});

// Threats counter
async function updateThreats(){
  try {
    // Determine scope
    const cfgRes = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
    const cfg = (cfgRes && cfgRes.ok) ? (cfgRes.config||{}) : {};
    let tabId = undefined;
    if (cfg.statsPerTab && chrome.tabs?.query) {
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (Array.isArray(tabs) && tabs[0] && typeof tabs[0].id === 'number') tabId = tabs[0].id;
      } catch {}
    }
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATS', tabId });
    if (res && res.ok) {
      const el = document.getElementById('threats');
      const count = (cfg.statsPerTab && typeof res.perTab === 'number') ? res.perTab : (res.threats || 0);
      if (el) el.textContent = String(count);
      const summary = document.getElementById('activitySummary');
      if (summary) summary.textContent = count ? `${count} event${count === 1 ? '' : 's'} recorded` : 'Nothing needs your attention';
      // Update scope label
      const scopeLabel = document.getElementById('threatsScopeLabel');
      if (scopeLabel) scopeLabel.textContent = cfg.statsPerTab ? '(scope: this tab)' : '(scope: global)';
      // Keep audit button label in sync with count
      const auditBtn = document.getElementById('auditToggle');
      if (auditBtn){
        const on = auditBtn.classList.contains('on');
        const total = res.threats || 0;
        auditBtn.textContent = on ? `Diagnostics on (${total})` : 'Diagnostics off';
      }
    }
  } catch {}
}
async function resetThreats(){
  const res = await chrome.runtime.sendMessage({ type: 'RESET_STATS' });
  try {
    const logs = res?.logs || [];
    if (logs.length) {
      const brief = logs.slice(-10).map(l=>{
        const u = l.request?.endpointId || 'endpoint:unavailable';
        return { t: timeStr(l.time), m: l.request?.method||'', u, r: l.ruleId||'', a: l.action||'' };
      });
      console.info(`Privateness — ${logs.length} threat(s) since last reset. Showing last ${brief.length}:`);
      console.table(brief);
    } else {
      console.info('Privateness — No threats since last reset.');
    }
  } catch {}
  updateThreats();
  // Ensure logs list clears immediately
  updateLogs();
}

document.getElementById('resetThreats')?.addEventListener('click', resetThreats);

// Initialize UI
loadConfig();
updateThreats();
updateLogs();
setInterval(updateThreats, 3000);
setInterval(updateLogs, 3000);

// Whitelist management
async function updateWhitelist(){
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_WHITELIST' });
    if (res && res.ok) renderWhitelist(res.whitelist||[]);
  } catch {}
}

function renderWhitelist(list){
  const wlList = document.getElementById('wlList');
  const wlEmpty = document.getElementById('wlEmpty');
  if (!wlList || !wlEmpty) return;
  wlList.innerHTML = '';
  const items = Array.isArray(list) ? list : [];
  if (!items.length){
    wlEmpty.style.display = '';
    return;
  }
  wlEmpty.style.display = 'none';
  for (const origin of items){
    const li = document.createElement('li');
    li.style.margin = '4px 0';
    const code = document.createElement('code');
    // Visualize domain allow as wildcard base (store remains 'https://base')
    try {
      const u = new URL(origin);
      code.textContent = `${u.protocol}//*.${u.hostname}`;
    } catch { code.textContent = origin.replace('://','://*.'); }
    const btn = document.createElement('button');
    btn.textContent = 'Remove';
    btn.style.marginLeft = '10px';
    btn.addEventListener('click', async () => {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_WHITELIST', origin });
        if (res && res.ok) renderWhitelist(res.whitelist||[]);
      } catch {}
    });
    li.appendChild(code);
    li.appendChild(btn);
    wlList.appendChild(li);
  }
}

updateWhitelist();
setInterval(updateWhitelist, 5000);

// Whitelist paths management
async function updateWhitelistPaths(){
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_WHITELIST_PATHS' });
    if (res && res.ok) renderWhitelistPaths(res.whitelistPaths||[]);
  } catch {}
}

function renderWhitelistPaths(list){
  const wlList = document.getElementById('wlPathsList');
  const wlEmpty = document.getElementById('wlPathsEmpty');
  if (!wlList || !wlEmpty) return;
  wlList.innerHTML = '';
  const items = Array.isArray(list) ? list : [];
  wlEmpty.style.display = items.length ? 'none' : '';
  for (const item of items){
    const li = document.createElement('li'); li.style.margin = '4px 0';
    const code = document.createElement('code'); code.textContent = item;
    const edit = document.createElement('button'); edit.textContent = 'Edit'; edit.style.marginLeft = '10px';
    edit.addEventListener('click', async ()=>{
      try {
        const next = prompt('Edit allowlisted path (origin+pathname, e.g., https://example.com/api):', item);
        if (!next || next === item) return;
        await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_WHITELIST_PATHS', path: item });
        const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_WHITELIST_PATHS', path: next });
        if (res && res.ok) renderWhitelistPaths(res.whitelistPaths||[]);
      } catch {}
    });
    const btn = document.createElement('button'); btn.textContent = 'Remove'; btn.style.marginLeft = '10px';
    btn.addEventListener('click', async ()=>{
      try {
        const res = await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_WHITELIST_PATHS', path: item });
        if (res && res.ok) renderWhitelistPaths(res.whitelistPaths||[]);
      } catch {}
    });
    li.appendChild(code); li.appendChild(edit); li.appendChild(btn); wlList.appendChild(li);
  }
}

updateWhitelistPaths();
setInterval(updateWhitelistPaths, 5000);

// Blacklist management
async function updateBlacklist(){
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_BLACKLIST' });
    if (res && res.ok) renderBlacklist(res.blacklist||[]);
  } catch {}
}

function renderBlacklist(list){
  const blList = document.getElementById('blList');
  const blEmpty = document.getElementById('blEmpty');
  if (!blList || !blEmpty) return;
  blList.innerHTML = '';
  const items = Array.isArray(list) ? list : [];
  if (!items.length){ blEmpty.style.display = ''; return; }
  blEmpty.style.display = 'none';
  for (const origin of items){
    const li = document.createElement('li');
    li.style.margin = '4px 0';
    const code = document.createElement('code');
    try {
      const u = new URL(origin);
      code.textContent = `${u.protocol}//*.${u.hostname}`;
    } catch { code.textContent = origin.replace('://','://*.'); }
    const edit = document.createElement('button'); edit.textContent = 'Edit'; edit.style.marginLeft = '10px';
    edit.addEventListener('click', async ()=>{
      try {
        const next = prompt('Edit blacklisted domain origin (e.g., https://example.com):', origin);
        if (!next || next === origin) return;
        await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_BLACKLIST', origin });
        const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_BLACKLIST', origin: next });
        if (res && res.ok) renderBlacklist(res.blacklist||[]);
      } catch {}
    });
    const btn = document.createElement('button'); btn.textContent = 'Remove'; btn.style.marginLeft = '10px';
    btn.addEventListener('click', async ()=>{
      try {
        const res = await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_BLACKLIST', origin });
        if (res && res.ok) renderBlacklist(res.blacklist||[]);
      } catch {}
    });
    li.appendChild(code); li.appendChild(edit); li.appendChild(btn); blList.appendChild(li);
  }
}

updateBlacklist();
setInterval(updateBlacklist, 5000);

// Blacklist paths management
async function updateBlacklistPaths(){
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_BLACKLIST_PATHS' });
    if (res && res.ok) renderBlacklistPaths(res.blacklistPaths||[]);
  } catch {}
}

function renderBlacklistPaths(list){
  const blList = document.getElementById('blPathsList');
  const blEmpty = document.getElementById('blPathsEmpty');
  if (!blList || !blEmpty) return;
  blList.innerHTML = '';
  const items = Array.isArray(list) ? list : [];
  blEmpty.style.display = items.length ? 'none' : '';
  for (const item of items){
    const li = document.createElement('li'); li.style.margin = '4px 0';
    const code = document.createElement('code'); code.textContent = item;
    const edit = document.createElement('button'); edit.textContent = 'Edit'; edit.style.marginLeft = '10px';
    edit.addEventListener('click', async ()=>{
      try {
        const next = prompt('Edit blacklisted path (origin+pathname, e.g., https://example.com/api):', item);
        if (!next || next === item) return;
        await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_BLACKLIST_PATHS', path: item });
        const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_BLACKLIST_PATHS', path: next });
        if (res && res.ok) renderBlacklistPaths(res.blacklistPaths||[]);
      } catch {}
    });
    const btn = document.createElement('button'); btn.textContent = 'Remove'; btn.style.marginLeft = '10px';
    btn.addEventListener('click', async ()=>{
      try {
        const res = await chrome.runtime.sendMessage({ type: 'REMOVE_FROM_BLACKLIST_PATHS', path: item });
        if (res && res.ok) renderBlacklistPaths(res.blacklistPaths||[]);
      } catch {}
    });
    li.appendChild(code); li.appendChild(edit); li.appendChild(btn); blList.appendChild(li);
  }
}

updateBlacklistPaths();
setInterval(updateBlacklistPaths, 5000);

// Toggle handlers
document.getElementById('threatScope')?.addEventListener('click', async ()=>{
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
    const cfg = (res && res.ok) ? (res.config||{}) : {};
    const next = { ...cfg, statsPerTab: !cfg.statsPerTab };
    const btn = document.getElementById('threatScope');
    if (btn) btn.textContent = `Scope: ${next.statsPerTab ? 'This tab' : 'Global'}`;
    await chrome.runtime.sendMessage({ type: 'SET_CONFIG', config: { statsPerTab: next.statsPerTab } });
    // Refresh counts and label immediately
    updateThreats();
  } catch {}
});
function syncActivityControls(cfg) {
  const on = cfg.loggingEnabled === true;
  const audit = cfg.auditMode === true;
  const active = cfg.enabled !== false;
  const byId = id => document.getElementById(id);
  byId('activityLoggingStatus').classList.toggle('on', on && active);
  byId('loggingStatusTitle').textContent = !on ? 'Activity logging is off' :
    !active ? 'Activity logging is paused' : audit ? 'Diagnostics and logging are on' : 'Activity logging is on';
  byId('loggingStatusDetail').textContent = !on
    ? 'No activity history is kept. Turn on logging to compare requests on this device. Comparisons may contain private details.'
    : !active ? 'Logging resumes when you turn protection back on.'
    : audit ? 'Diagnostics observes requests without blocking or changing them. Turning off logging also ends diagnostics.'
    : 'Up to 100 recent events. Comparisons may contain private details. Turning off logging clears them.';
  byId('loggingActions').hidden = !on;
  byId('activityFeedback').textContent = '';
  document.querySelector('.benji-proof-note').textContent = !on
    ? 'Turn on logging to see changes here. Your rules work with logging off.'
    : 'Counts show local changes in recent activity. They cannot confirm server receipt.';
  byId('loggingOffNotice').hidden = on;
  byId('loggedActivityContent').hidden = !on;
  const toggle = byId('toggleActivityLogging');
  toggle.textContent = on ? 'Turn off logging' : 'Turn on logging';
  toggle.setAttribute('aria-pressed', String(on));
  const diag = byId('auditToggle');
  diag.classList.toggle('on', audit);
  diag.setAttribute('aria-pressed', String(audit));
  diag.textContent = audit ? 'Diagnostics on' : 'Diagnostics off';
  if (byId('fullLog')) byId('fullLog').style.display = audit ? '' : 'none';
  const power = byId('benji');
  power.classList.toggle('on', active);
  power.classList.toggle('off', !active);
  power.setAttribute('aria-pressed', String(active));
  power.textContent = active ? 'Protection on' : 'Protection off';
  syncSimpleControls(cfg);
  if (active && audit) byId('protectionStatusText').textContent = 'Observing requests only';
  byId('protectionReload').hidden = active;
  if (!on || !active) forgetActivityView();
}

function forgetActivityView() {
  closePreview();
  for (const id of ['previewBefore','previewAfter','previewMeta']) {
    const node = document.getElementById(id);
    if (node) node.textContent = '';
  }
  closeWhitelistChooser();
  closeBlacklistChooser();
  announcedBenjiProofs.clear();
  if (latestEndpointEvents.length) renderLogs([]);
  document.getElementById('threats').textContent = '0';
}

async function changeActivity(button, request) {
  button.disabled = true;
  const feedback = document.getElementById('activityFeedback');
  feedback.textContent = '';
  try {
    const reply = await chrome.runtime.sendMessage(request);
    if (!reply?.ok) throw new Error(reply?.error || 'Could not save the change.');
    if (reply.config) syncActivityControls(reply.config);
    else {
      forgetActivityView();
      feedback.textContent = 'Activity cleared.';
    }
    await Promise.all([updateThreats(), updateLogs()]);
  } catch (error) {
    feedback.textContent = error.message || 'Could not update activity.';
  } finally { button.disabled = false; }
}
for (const [id, key] of [['toggleActivityLogging','loggingEnabled'], ['auditToggle','auditMode'], ['benji','enabled']]) {
  const button = document.getElementById(id);
  button.addEventListener('click', () => changeActivity(button, {
    type:'SET_CONFIG', config:{ [key]:button.getAttribute('aria-pressed') !== 'true' }
  }));
}
document.getElementById('clearActivityLogs').addEventListener('click', event =>
  changeActivity(event.currentTarget, { type:'CLEAR_ACTIVITY_LOGS' }));
document.getElementById('viewActivityLogs').addEventListener('click', () => {
  const recent = document.getElementById('recentActivity');
  recent.open = true;
  recent.scrollIntoView({block:'start'});
  void updateLogs();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.config?.newValue) syncActivityControls(changes.config.newValue);
  if (changes.recent_events && !changes.recent_events.newValue) forgetActivityView();
});

// Privacy Policy hover preview (CSP-safe; no inline script)
document.addEventListener('DOMContentLoaded', ()=>{
  document.querySelectorAll('.modal').forEach(modal => document.body.appendChild(modal));
  const advancedContent = document.querySelector('#advancedTools > .disclosure-content');
  document.querySelectorAll('.advanced-relocate').forEach(panel => advancedContent?.appendChild(panel));
  const saveRow = document.getElementById('save')?.parentElement;
  if (saveRow) advancedContent?.appendChild(saveRow);
  try {
    const link = document.getElementById('ppLink');
    const tip = document.getElementById('ppPreview');
    if (!link || !tip) return;
    let cached = null; let fetching = false;
    async function ensure(){
      if (cached || fetching) return;
      try {
        fetching = true;
        const res = await fetch('PRIVACY.md', { cache: 'no-store' });
        const text = await res.text();
        const plain = text.replace(/^[#>*`\-\s]+/gm,'').replace(/\[(.*?)\]\([^)]*\)/g,'$1');
        const words = plain.split(/\s+/).filter(Boolean).slice(0,120).join(' ');
        cached = words + (plain.split(/\s+/).length>120?'…':'');
      } catch { cached = 'Privacy Policy preview unavailable.'; }
      finally { fetching = false; }
    }
    function move(e){
      const x = Math.min(window.innerWidth - tip.offsetWidth - 12, e.clientX + 16);
      const y = Math.min(window.innerHeight - tip.offsetHeight - 12, e.clientY + 16);
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    }
    link.addEventListener('mouseenter', async (e)=>{
      await ensure();
      tip.textContent = cached || '';
      tip.style.display = 'block';
      move(e);
    });
    link.addEventListener('mousemove', move);
    link.addEventListener('mouseleave', ()=>{ tip.style.display='none'; });
  } catch {}
});
