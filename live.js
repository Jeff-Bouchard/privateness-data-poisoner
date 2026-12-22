'use strict';
(function(){
  const $ = (id)=>document.getElementById(id);
  function timeStr(ts){
    try {
      let ms = Number(ts);
      if (!isFinite(ms)) {
        const p = (typeof ts === 'string') ? Date.parse(ts) : NaN;
        ms = isFinite(p) ? p : Date.now();
      }
      const d = new Date(ms);
      if (isNaN(d.getTime())) return '';
      const hh = String(d.getHours()).padStart(2,'0');
      const mm = String(d.getMinutes()).padStart(2,'0');
      const ss = String(d.getSeconds()).padStart(2,'0');
      return `${hh}:${mm}:${ss}`;
    } catch { return ''; }
  }
  function originOf(u){ try { return new URL(u).origin; } catch { return ''; } }
  function pathKeyOf(u){ try { const p=new URL(u); let k=p.origin+p.pathname; if(!k.endsWith('/')) k+='/'; return k; } catch { return ''; } }

  let port = null;
  let playing = true;
  let scope = 'global'; // 'global' | 'tab'
  let tabId = null;
  let bufSize = 25;

  const tbody = $('body');
  const statusEl = $('status');
  const wrap = $('wrap');
  const filterBtnDnr = document.getElementById('filterDnr');
  const filterBtnPoison = document.getElementById('filterPoison');
  const filterBtnWipe = document.getElementById('filterWipe');
  const filterBtnOther = document.getElementById('filterOther');
  const filterBtnAll = document.getElementById('filterAll');

  const filters = { dnr: true, poison: true, wipe: true, other: true };

  function applyFilters(){
    if (!tbody) return;
    try {
      const rows = tbody.children;
      for (let i = 0; i < rows.length; i++){
        const r = rows[i];
        if (!r || !r.dataset) continue;
        const kind = r.dataset.kind || 'other';
        r.style.display = kindAllowed(kind) ? '' : 'none';
      }
    } catch {}
  }

  function updateFilterButtons(){
    try {
      if (filterBtnDnr) filterBtnDnr.classList.toggle('active', !!filters.dnr);
      if (filterBtnPoison) filterBtnPoison.classList.toggle('active', !!filters.poison);
      if (filterBtnWipe) filterBtnWipe.classList.toggle('active', !!filters.wipe);
      if (filterBtnOther) filterBtnOther.classList.toggle('active', !!filters.other);
      if (filterBtnAll) {
        const allOn = !!filters.dnr && !!filters.poison && !!filters.wipe && !!filters.other;
        filterBtnAll.classList.toggle('active', allOn);
      }
    } catch {}
  }

  function setStatus(txt){ if(statusEl) statusEl.textContent = txt || ''; }
  function scrollToBottom(){ try { wrap.scrollTop = wrap.scrollHeight; } catch {} }

  function classifyKind(entry){
    const t = String(entry.type||'').toLowerCase();
    const r = String(entry.ruleId||'').toLowerCase();
    if (t === 'dnr') return 'dnr';
    if (t === 'poison' || r === 'poison') return 'poison';
    if (t === 'wipe' || r === 'wipe') return 'wipe';
    return 'other';
  }

  function kindAllowed(kind){
    if (!kind) kind = 'other';
    return !!filters[kind];
  }

  function rowFor(entry){
    const tr = document.createElement('tr');
    try { tr.classList.add('log-row'); } catch {}
    const kind = classifyKind(entry);
    try { tr.dataset.kind = kind; } catch {}
    const t = document.createElement('td'); t.textContent = timeStr(entry.ts||Date.now()); tr.appendChild(t);
    const u = document.createElement('td');
    const req = entry && entry.request ? entry.request : {};
    const endpointId = req.endpointId || '';
    const dSpan = document.createElement('span'); dSpan.textContent = 'Resolving URL...'; dSpan.className = 'url-domain'; u.appendChild(dSpan);
    if (endpointId) {
      chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId }).then(response => {
        dSpan.textContent = response?.ok ? response.endpoint : 'URL expired with browser session';
      }).catch(() => { dSpan.textContent = 'URL expired with browser session'; });
    } else dSpan.textContent = 'No network URL';
    u.style.whiteSpace = 'normal'; u.style.overflowWrap = 'anywhere';
    tr.appendChild(u);
    const rule = document.createElement('td');
    const type = entry.type || 'event';
    const action = entry.action || '';
    const tag = document.createElement('span');
    let tagClass = 'tag-event';
    let tagLabel = type;
    if (kind === 'dnr'){ tagClass = 'tag-dnr'; tagLabel = 'DNR'; }
    else if (kind === 'poison'){ tagClass = 'tag-poison'; tagLabel = 'Poison'; }
    else if (kind === 'wipe'){ tagClass = 'tag-wipe'; tagLabel = 'Wipe'; }
    tag.className = `tag ${tagClass}`;
    tag.textContent = tagLabel;
    rule.appendChild(tag);
    if (action){
      const aSpan = document.createElement('span');
      aSpan.textContent = ' / ' + action;
      aSpan.style.marginLeft = '6px';
      aSpan.style.color = 'var(--muted)';
      rule.appendChild(aSpan);
    }
    tr.appendChild(rule);
    const act = document.createElement('td');
    const allowPattern = document.createElement('button'); allowPattern.textContent = 'Allow pattern'; allowPattern.className='secondary';
    const blockPattern = document.createElement('button'); blockPattern.textContent = 'Block pattern'; blockPattern.className='secondary'; blockPattern.style.marginLeft='6px';
    
    allowPattern.addEventListener('click', async ()=>{
      try {
        const resolved = await chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId });
        if (!resolved?.ok) { setStatus('Raw endpoint expired; wait for the next event.'); return; }
        const key = pathKeyOf(resolved.endpoint); if (!key) return;
        const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_WHITELIST_PATHS', path: key });
        if (res && res.ok){ allowPattern.textContent = 'Allowed'; allowPattern.disabled = true; setStatus('Pattern added to allow list.'); }
      } catch {}
    });
    blockPattern.addEventListener('click', async ()=>{
      try {
        const resolved = await chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId });
        if (!resolved?.ok) { setStatus('Raw endpoint expired; wait for the next event.'); return; }
        const key = pathKeyOf(resolved.endpoint); if (!key) return;
        const res = await chrome.runtime.sendMessage({ type: 'ADD_TO_BLACKLIST_PATHS', path: key });
        if (res && res.ok){ blockPattern.textContent = 'Blocked'; blockPattern.disabled = true; setStatus('Pattern added to block list.'); }
      } catch {}
    });
    act.appendChild(allowPattern); act.appendChild(blockPattern); tr.appendChild(act);
    return tr;
  }

  function clearView(){ if (tbody) tbody.innerHTML = ''; }

  function renderSnapshot(items){
    if (!tbody) return;
    clearView();
    const list = Array.isArray(items) ? items : [];
    for (const e of list){ tbody.appendChild(rowFor(e)); }
    if (playing) scrollToBottom();
  }

  function appendEvent(e){
    if (!tbody || !playing) return;
    const tr = rowFor(e);
    try {
      const kind = (tr && tr.dataset && tr.dataset.kind) ? tr.dataset.kind : 'other';
      if (!kindAllowed(kind)) tr.style.display = 'none';
      tr.classList.add('new');
      setTimeout(()=>{ try { tr.classList.remove('new'); } catch {} }, 500);
    } catch {}
    tbody.appendChild(tr);
    try {
      const limit = (typeof bufSize === 'number' && bufSize > 0) ? bufSize * 2 : 50;
      while (tbody.children.length > limit) {
        tbody.removeChild(tbody.firstChild);
      }
    } catch {}
    scrollToBottom();
  }

  async function detectActiveTab(){
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (Array.isArray(tabs) && tabs[0] && typeof tabs[0].id === 'number') return tabs[0].id;
    } catch {}
    return null;
  }

  function subscribe(){
    if (!port) return;
    try {
      port.postMessage({ type: 'subscribe', scope, tabId, size: bufSize });
      setStatus(`Subscribed — ${scope}${scope==='tab' && typeof tabId==='number' ? ` (tab ${tabId})` : ''}, last ${bufSize}`);
    } catch {}
  }

  function connect(){
    try {
      port = chrome.runtime.connect({ name: 'live-log' });
      port.onMessage.addListener((msg)=>{
        if (!msg) return;
        if (msg.type === 'snapshot'){ renderSnapshot(msg.logs||[]); return; }
        if (msg.type === 'event'){ appendEvent(msg.entry||{}); return; }
      });
      port.onDisconnect.addListener(()=>{ setStatus('Disconnected. Reconnecting…'); setTimeout(connect, 800); });
      subscribe();
    } catch (e) { setStatus('Failed to connect. Retrying…'); setTimeout(connect, 1200); }
  }

  // UI wiring
  $('playPause')?.addEventListener('click', (e)=>{
    playing = !playing;
    e.currentTarget.textContent = playing ? 'Pause' : 'Play';
    if (playing) scrollToBottom();
  });
  const scopeBtn = $('scope');
  scopeBtn?.addEventListener('click', async ()=>{
    if (scope === 'global') {
      tabId = await detectActiveTab();
      scope = 'tab';
    } else {
      scope = 'global';
      tabId = null;
    }
    if (scopeBtn) scopeBtn.textContent = `Scope: ${scope === 'global' ? 'Global' : 'This tab'}`;
    subscribe();
  });
  if (filterBtnDnr) filterBtnDnr.addEventListener('click', ()=>{
    filters.dnr = !filters.dnr;
    updateFilterButtons();
    applyFilters();
  });
  if (filterBtnPoison) filterBtnPoison.addEventListener('click', ()=>{
    filters.poison = !filters.poison;
    updateFilterButtons();
    applyFilters();
  });
  if (filterBtnWipe) filterBtnWipe.addEventListener('click', ()=>{
    filters.wipe = !filters.wipe;
    updateFilterButtons();
    applyFilters();
  });
  if (filterBtnOther) filterBtnOther.addEventListener('click', ()=>{
    filters.other = !filters.other;
    updateFilterButtons();
    applyFilters();
  });
  if (filterBtnAll) filterBtnAll.addEventListener('click', ()=>{
    const allOn = !!filters.dnr && !!filters.poison && !!filters.wipe && !!filters.other;
    if (allOn) {
      filters.dnr = filters.poison = filters.wipe = filters.other = false;
    } else {
      filters.dnr = filters.poison = filters.wipe = filters.other = true;
    }
    updateFilterButtons();
    applyFilters();
  });
  $('buf')?.addEventListener('change', (e)=>{
    const v = parseInt(e.currentTarget.value, 10);
    bufSize = ([25,50,100].includes(v) ? v : 25);
    subscribe();
  });
  $('clear')?.addEventListener('click', ()=>{ clearView(); setStatus('View cleared.'); });

  // Initialize
  (async function init(){
    try {
      tabId = await detectActiveTab();
    } catch {}
    updateFilterButtons();
    applyFilters();
    connect();
  })();
})();
