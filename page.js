// Runs in the page's own world, before any page code, in every frame.
// It holds no settings: no exception list, no Benji address, no key. For each request it asks the
// extension's isolated world (content.js) what to do and only ever receives that one answer.
(() => {
  'use strict';
  const { parse, stringify } = JSON;
  const { apply, construct } = Reflect;
  const Native = {
    CustomEvent, Request, Headers, FormData, URLSearchParams, Blob, TextDecoder, TextEncoder, Promise,
    on: EventTarget.prototype.addEventListener, off: EventTarget.prototype.removeEventListener,
    emit: EventTarget.prototype.dispatchEvent,
    detail: Object.getOwnPropertyDescriptor(CustomEvent.prototype, 'detail').get,
    UIEvent, view: Object.getOwnPropertyDescriptor(UIEvent.prototype, 'view').get, number: Object.getOwnPropertyDescriptor(UIEvent.prototype, 'detail').get,
    MutationObserver, frames: Object.getOwnPropertyDescriptor(window, 'length').get,
    ownerDocument: Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get, defaultView: Object.getOwnPropertyDescriptor(Document.prototype, 'defaultView').get,
    text: Function.prototype.toString, setTimeout, realm: Object.getPrototypeOf,
    scheduler: window.scheduler, postTask: window.Scheduler?.prototype.postTask, nextFrame: window.requestAnimationFrame
  };
  const emit = (name, value) => apply(Native.emit, window, [new Native.CustomEvent(name, { detail: stringify(value) })]);
  const listen = (name, fn) => apply(Native.on, window, [name, event => fn(parse(apply(Native.detail, event, [])))]);

  // Pair with content.js. Both scripts run before the page can listen, and content.js refuses a
  // greeting that arrives after the document has started to fill.
  const words = crypto.getRandomValues(new Uint32Array(4));
  const channel = `${words[0].toString(36)}${words[1].toString(36)}${words[2].toString(36)}${words[3].toString(36)}`;
  let answer;
  listen(channel + 'a', value => { answer = value; });
  const ask = question => {
    answer = undefined;
    emit(channel + 'q', question);
    const value = answer;
    answer = undefined;
    return value;
  };
  const greet = () => { answer = undefined; emit('pn-pair', channel); if (answer) protect(answer); return !!answer; };
  // The browser does not promise which of the two runs first: right after installing it is
  // content.js, after a restart of the browser it is this script. Then nobody answers yet, and
  // content.js calls ('pn-here') as soon as it is there, still before the page's first line.
  if (!greet()) {
    const here = () => { apply(Native.off, window, ['pn-here', here]); greet(); };
    apply(Native.on, window, ['pn-here', here]);
    apply(Native.setTimeout, window, [() => apply(Native.off, window, ['pn-here', here]), 0]);
  }

  function protect(persona) {

  const state = { on: true, ready: false, mode: 'strict', modules: {} };
  let settle;
  // Until the user's rules are here, whatever could carry data waits. There is no time limit: without rules nothing leaves.
  const ready = new Native.Promise(resolve => { settle = resolve; });
  listen(channel + 's', next => {
    state.on = next.on; state.mode = next.mode; state.modules = next.modules;
    state.ready = true;
    settle();
  });
  const active = name => state.on && state.modules[name] !== false;

  // ---- Workers. A browser lets no extension into a worker, so each one is started with a program that first puts the
  // surface in place, then this function, and then loads the page's script. Where a site forbids that, the worker does
  // not start: it would show the real values. This function too may use nothing from outside its own body.
  // settings() is what the surface needs, or null while protection is off here. at is the address the worker's script sees.
  function workers(g, tools, settings, parts, at) {
    'use strict';
    const { mask, method, replaceClass } = tools;
    const { apply, construct, getOwnPropertyDescriptor: descriptor, defineProperty: define, getPrototypeOf } = g.Reflect;
    const { URL, Blob, String: text, DOMException: Failure, setTimeout: later, Promise: Later } = g, { stringify } = g.JSON, { fromCharCode } = text;
    const makeUrl = URL.createObjectURL, dropUrl = URL.revokeObjectURL, encode = g.encodeURIComponent, types = g.trustedTypes, Trusted = g.TrustedScriptURL;
    const maker = types?.createPolicy;
    const owner = name => { let o = g; while (o && !descriptor(o, name)) o = getPrototypeOf(o); return o; };
    // Taken before the page can change them. What the page gives is read once, and only the text that was looked at is used.
    const site = g.origin, read = {};
    for (const name of ['href', 'origin', 'protocol']) { const { get } = descriptor(URL.prototype, name); read[name] = url => apply(get, url, []); }
    const page = g.document, baseURI = page && descriptor(g.Node.prototype, 'baseURI').get;
    const from = page ? () => apply(baseURI, page, []) : () => at || g.location.href;
    const resolve = value => { try { return read.href(new URL(value, from())); } catch { return ''; } };
    const plain = value => typeof value === 'string' || value instanceof URL;

    const blobs = new g.Map();
    const blobFor = blobs.get.bind(blobs), keepBlob = blobs.set.bind(blobs), dropBlob = blobs.delete.bind(blobs);
    method(URL, 'createObjectURL', (native, self, args) => {
      const url = apply(native, self, args);
      if (args[0] instanceof Blob) keepBlob(url, args[0]);
      return url;
    });
    method(URL, 'revokeObjectURL', (native, self, args) => { dropBlob(`${args[0]}`); return apply(native, self, args); });

    // The part in front: everything the page's script must find in place.
    const front = (now, shown) => `((surface,workers,p,off,mode,at)=>{const t=Function.prototype.toString,parts=[t.call(surface),t.call(workers)];let tools;` +
      `surface(globalThis,p,n=>!off[n],()=>mode,x=>{tools=x});if(globalThis.WorkerGlobalScope)workers(globalThis,tools,()=>({persona:p,off,mode}),parts,at)})` +
      `(${parts[0]},${parts[1]},${stringify(now.persona)},${stringify(now.off)},${stringify(now.mode)},${stringify(shown)});\n`;
    const js = { type: 'text/javascript' };
    const address = (...content) => apply(makeUrl, URL, [new Blob(content, js)]);
    // Long enough for a slow computer to have read it
    const letGo = url => { apply(later, g, [() => apply(dropUrl, URL, [url]), 60000]); return url; };
    // The address of the program to start instead. One that the browser itself refuses stays as it is.
    const program = (value, isModule, now, letGo) => {
      const full = resolve(value);
      if (!full) return value;
      const url = new URL(full), protocol = read.protocol(url), source = blobFor(full), begin = front(now, full);
      if (protocol === 'data:') {   // stays what it is: a worker without any rights to the site
        const data = content => 'data:text/javascript,' + encode(content);
        return data(isModule ? `import ${stringify(data(begin))};import ${stringify(full)}` : `${begin}importScripts(${stringify(full)})`);
      }
      if ((protocol === 'http:' || protocol === 'https:') && read.origin(url) !== site) return full;
      if (isModule) return letGo(address(`import ${stringify(letGo(address(begin)))};import ${stringify(source ? letGo(address(source)) : full)}`));
      return letGo(source ? address(begin, source) : address(begin, `{let u=${stringify(full)};if(self.trustedTypes)try{u=trustedTypes.createPolicy('worker',{createScriptURL:x=>x}).createScriptURL(u)}catch{}importScripts(u)}`));
    };
    // A site that accepts only marked addresses has marked this one, so the new one is marked too.
    let policy;
    const mark = (value, given) => {
      if (!Trusted || !(given instanceof Trusted)) return value;
      try { return (policy ??= apply(maker, types, ['worker', { createScriptURL: x => x }])).createScriptURL(value); } catch { return value; }
    };
    const shared = new g.Map(), sharedFor = shared.get.bind(shared), keepShared = shared.set.bind(shared);
    for (const name of ['Worker', 'SharedWorker']) {
      const Real = g[name];
      if (!Real) continue;
      const Fake = { [name]: function (url, options) {
        if (!new.target) return Real(url, options);
        const now = arguments.length ? settings() : null;
        if (!now) return construct(Real, arguments, new.target);
        const given = `${url}`, isModule = options != null && typeof options === 'object' && `${options.type}` === 'module';
        let start;
        if (name === 'Worker') start = program(given, isModule, now, letGo);
        else {   // the same address and name is the same worker
          const key = stringify([resolve(given), isModule, options != null && typeof options === 'object' ? options.name : options]);
          start = sharedFor(key);
          if (!start) keepShared(key, start = program(given, isModule, now, url => url));
        }
        return construct(Real, arguments.length > 1 ? [mark(start, url), options] : [mark(start, url)], new.target);
      } }[name];
      replaceClass(g, name, Fake, Real, 1);
    }
    // A service worker can only be loaded from an address, so nothing can be put in front of it.
    method(g.ServiceWorkerContainer?.prototype, 'register', (native, self, args) => (settings()
      ? new Later((_, no) => no(new Failure('Failed to register a ServiceWorker: The operation is insecure.', 'SecurityError'))) : apply(native, self, args)));
    // Worklets show the time zone. The surface goes in first.
    const begun = new g.WeakMap(), begunFor = begun.get.bind(begun), keepBegun = begun.set.bind(begun);
    method(g.Worklet?.prototype, 'addModule', (native, self, args) => {
      const now = args.length ? settings() : null;
      if (!now) return apply(native, self, args);
      const full = resolve(args[0]) || 'http://[', options = args[1];
      return (async () => {
        if (!begunFor(self)) keepBegun(self, apply(native, self, [letGo(address(front(now, '')))]));
        await begunFor(self);
        return apply(native, self, options === undefined ? [full] : [full, options]);
      })();
    });

    // Inside a worker started from an address: its script finds that address, and relative ones start from there.
    if (!at || !/^https?:/.test(at)) return;
    const shown = new URL(at), place = getPrototypeOf(g.location);
    for (const name of ['href', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash', 'origin']) {
      const old = descriptor(place, name);
      if (old?.get) define(place, name, { ...old, get: mask(descriptor({ get [name]() { apply(old.get, this, []); return shown[name]; } }, name).get, `get ${name}`, 0) });
    }
    method(place, 'toString', () => at);
    const whole = value => (plain(value) && resolve(value)) || value;
    const first = (native, self, args) => apply(native, self, args.length ? [whole(args[0]), ...args.slice(1)] : args);
    method(owner('fetch'), 'fetch', first);
    method(owner('importScripts'), 'importScripts', (native, self, args) => apply(native, self, args.map(whole)));
    method(g.XMLHttpRequest?.prototype, 'open', (native, self, args) => apply(native, self, args.length > 1 ? [args[0], whole(args[1]), ...args.slice(2)] : args));
    for (const name of ['match', 'matchAll', 'add', 'put', 'delete', 'keys']) method(g.Cache?.prototype, name, first);
    method(g.Cache?.prototype, 'addAll', (native, self, args) => apply(native, self, args[0]?.[g.Symbol.iterator] ? [[...args[0]].map(whole)] : args));
    method(g.CacheStorage?.prototype, 'match', first);
    for (const name of ['Request', 'EventSource', 'WebSocket']) {
      const Real = g[name];
      if (!Real) continue;
      const Fake = { [name]: function (...args) {
        if (!new.target) return Real(...args);
        if (args.length) args[0] = whole(args[0]);
        return construct(Real, args, new.target);
      } }[name];
      replaceClass(g, name, Fake, Real, Real.length);
    }
  }

  // ---- Browser surface. This function is also placed in front of a page's workers, so it
  // may use nothing from outside its own body.
  function surface(g, p, active, mode, lend) {
    'use strict';
    const { apply, construct, getOwnPropertyDescriptor: descriptor, defineProperty: define } = g.Reflect;
    const O = g.Object;
    const masks = new g.WeakMap();
    const getMask = masks.get.bind(masks), setMask = masks.set.bind(masks);
    const nativeText = g.Function.prototype.toString;
    const mask = (fn, name, length) => {
      define(fn, 'name', { value: name, configurable: true });
      define(fn, 'length', { value: length, configurable: true });
      setMask(fn, `function ${name}() { [native code] }`);
      return fn;
    };
    const method = (owner, name, body) => {
      const old = owner && descriptor(owner, name);
      if (!old || typeof old.value !== 'function') return;
      const native = old.value;
      const fn = { [name](...args) { return body(native, this, args); } }[name];
      define(owner, name, { ...old, value: mask(fn, name, native.length) });
    };
    const getter = (owner, name, group, fake) => {
      const old = owner && descriptor(owner, name);
      if (!old || !old.get) return;
      const native = old.get;
      const fn = descriptor({ get [name]() {
        const real = apply(native, this, []);
        return active(group) ? (typeof fake === 'function' ? fake(real) : fake) : real;
      } }, name).get;
      define(owner, name, { ...old, get: mask(fn, `get ${name}`, 0) });
    };
    const replaceClass = (owner, name, Fake, Original, length) => {
      for (const key of g.Reflect.ownKeys(Original)) {
        if (key === 'prototype' || key === 'name' || key === 'length') continue;
        define(Fake, key, descriptor(Original, key));
      }
      O.setPrototypeOf(Fake, O.getPrototypeOf(Original));
      define(Fake, 'prototype', { value: Original.prototype, writable: false, enumerable: false, configurable: false });
      define(Original.prototype, 'constructor', { ...descriptor(Original.prototype, 'constructor'), value: Fake });
      define(owner, name, { ...descriptor(owner, name), value: mask(Fake, name, length) });
    };
    method(g.Function.prototype, 'toString', (native, self, args) => {
      const known = getMask(self);
      return known === undefined ? apply(native, self, args) : known;
    });

    lend?.({ mask, method, replaceClass });

    // Navigator
    const nav = (g.Navigator || g.WorkerNavigator)?.prototype;
    const languages = O.freeze([...p.languages]);
    for (const [name, value] of O.entries({
      hardwareConcurrency: 8, deviceMemory: 8, maxTouchPoints: 0, platform: 'Win32', vendor: 'Google Inc.',
      userAgent: p.ua, appVersion: p.ua.slice(8), language: p.locale
    })) getter(nav, name, 'navigatorClamp', value);
    getter(nav, 'languages', 'navigatorClamp', () => languages);
    // Client hints: the browser's own name and versions, on Windows.
    const uad = g.NavigatorUAData?.prototype;
    getter(uad, 'platform', 'navigatorClamp', 'Windows');
    getter(uad, 'mobile', 'navigatorClamp', false);
    method(uad, 'toJSON', (native, self, args) => {
      const real = apply(native, self, args);
      return active('navigatorClamp') ? { ...real, mobile: false, platform: 'Windows' } : real;
    });
    method(uad, 'getHighEntropyValues', async (native, self, args) => {
      const real = await apply(native, self, args);
      if (!active('navigatorClamp')) return real;
      const fixed = {
        architecture: 'x86', bitness: '64', formFactors: ['Desktop'], mobile: false, model: '',
        platform: 'Windows', platformVersion: '10.0.0', wow64: false
      };
      for (const key of O.keys(real)) if (key in fixed) real[key] = fixed[key];
      return real;
    });
    // Brave has no navigator.connection, so this applies to other Chromium browsers.
    for (const [name, value] of O.entries({ effectiveType: '4g', rtt: 50, downlink: 10, saveData: false })) {
      getter(g.NetworkInformation?.prototype, name, 'navigatorClamp', value);
    }

    // Screen
    const screen = g.Screen?.prototype;
    for (const [name, value] of O.entries({
      width: p.screen.width, height: p.screen.height, availWidth: p.screen.width, availHeight: p.screen.height - 40,
      availLeft: 0, availTop: 0, colorDepth: 24, pixelDepth: 24
    })) getter(screen, name, 'screen', value);
    if (g.Screen) getter(g, 'devicePixelRatio', 'screen', p.pixelRatio);

    // Clock
    const coarse = () => (mode() === 'strict' ? 12 : mode() === 'moderate' ? 8 : 4);
    // A sound worklet has no crypto.
    const random = size => g.crypto ? g.crypto.getRandomValues(new g.Uint32Array(size)) : g.Uint32Array.from({ length: size }, () => g.Math.random() * 2 ** 32);
    const jitter = random(2);
    method(g.Performance?.prototype, 'now', (native, self, args) => {
      const real = apply(native, self, args), step = coarse();
      return active('perfQuantize') ? g.Math.floor((real + jitter[0] % step) / step) * step : real;
    });

    // Time zone and language. Only defaults change: a page that names a zone or a language gets it.
    const RealDate = g.Date, realDate = {};
    for (const key of O.getOwnPropertyNames(RealDate.prototype)) realDate[key] = RealDate.prototype[key];
    const { UTC: realUTC, parse: realParse, now: realNow } = RealDate;
    const RealFormat = g.Intl.DateTimeFormat;
    const toParts = RealFormat.prototype.formatToParts;
    // Built on first use: most frames never need them, and they are slow to make.
    let partsTool, names;
    const zoneParts = () => partsTool ??= new RealFormat('en-US', {
      timeZone: p.tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short'
    });
    // The browser writes today's name of the zone even beside very old dates.
    const zoneNames = () => {
      if (names) return names;
      const standard = apply(toParts, new RealFormat('en-US', { timeZone: p.tz, timeZoneName: 'long' }), [new RealDate(1.7e12)]).find(part => part.type === 'timeZoneName').value;
      return names = { standard, summer: standard.replace('Standard', 'Daylight') };
    };
    const zoned = () => active('timezone');
    const time = date => apply(realDate.getTime, date, []);
    // Every zone offered has had one fixed offset since 1993. Older dates are looked up.
    const offsetAt = utc => {
      if (!(utc < 725846400000)) return p.offsetSeconds * 1000;
      if (utc < -3e12) utc = -3e12; // before 1875 every place kept its own unchanging local time
      const v = {};
      for (const part of apply(toParts, zoneParts(), [new RealDate(utc)])) v[part.type] = part.value;
      const wall = new RealDate(0);
      apply(realDate.setUTCFullYear, wall, [v.era === 'BC' ? 1 - v.year : +v.year, v.month - 1, +v.day]);
      apply(realDate.setUTCHours, wall, [+v.hour, +v.minute, +v.second]);
      return time(wall) - g.Math.floor(utc / 1000) * 1000;
    };
    // The calendar repeats every 400 years. The first and last days a Date can hold are worked out one
    // cycle away, because their local time can lie just outside the range.
    const cycle = 12622780800000;
    const cycles = utc => (utc > 8.63e15 ? 1 : utc < -8.63e15 ? -1 : 0);
    const toWall = utc => new RealDate(utc + offsetAt(utc) - cycles(utc) * cycle);
    const yearOf = utc => apply(realDate.getUTCFullYear, toWall(utc), []) + 400 * cycles(utc);
    const fromWall = wall => wall - offsetAt(wall - p.offsetSeconds * 1000);
    for (const unit of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds']) {
      method(RealDate.prototype, 'get' + unit, (native, self, args) => {
        const utc = time(self);
        if (!zoned() || utc !== utc) return apply(native, self, args);
        return unit === 'FullYear' ? yearOf(utc) : apply(realDate['getUTC' + unit], toWall(utc), []);
      });
      if (unit === 'Day') continue;
      method(RealDate.prototype, 'set' + unit, (native, self, args) => {
        const utc = time(self);
        if (!zoned() || (utc !== utc && unit !== 'FullYear')) return apply(native, self, args);
        const wall = utc === utc ? toWall(utc) : new RealDate(0);
        const moved = utc === utc && unit !== 'FullYear' ? cycles(utc) * cycle : 0;
        apply(realDate['setUTC' + unit], wall, args);
        return apply(realDate.setTime, self, [fromWall(time(wall) + moved)]);
      });
    }
    method(RealDate.prototype, 'getYear', (native, self, args) => {
      const utc = time(self);
      return zoned() && utc === utc ? yearOf(utc) - 1900 : apply(native, self, args);
    });
    method(RealDate.prototype, 'getTimezoneOffset', (native, self, args) => {
      const utc = time(self);
      return zoned() && utc === utc ? -offsetAt(utc) / 60000 : apply(native, self, args);
    });
    const datePart = utc => {
      const year = yearOf(utc), text = `${g.Math.abs(year)}`;
      return apply(realDate.toUTCString, toWall(utc), []).replace(/^(\w+), (\d+) (\w+) .*$/, `$1 $3 $2 ${year < 0 ? '-' : ''}${'0'.repeat(g.Math.max(0, (year < 0 ? 6 : 4) - text.length))}${text}`);
    };
    const timePart = utc => {
      const total = g.Math.trunc(offsetAt(utc) / 60000), abs = g.Math.abs(total);
      const two = n => `${n < 10 ? '0' : ''}${n}`;
      // The browser never writes the summer name before 1970.
      const name = utc >= 0 && offsetAt(utc) === p.offsetSeconds * 1000 + 3600000 ? zoneNames().summer : zoneNames().standard;
      return `${apply(realDate.toISOString, toWall(utc), []).slice(-13, -5)} GMT${total < 0 ? '-' : '+'}${two(g.Math.floor(abs / 60))}${two(abs % 60)} (${name})`;
    };
    for (const [name, text] of O.entries({
      toString: utc => `${datePart(utc)} ${timePart(utc)}`, toDateString: datePart, toTimeString: timePart
    })) {
      method(RealDate.prototype, name, (native, self, args) => {
        const utc = time(self);
        return zoned() && utc === utc ? text(utc) : apply(native, self, args);
      });
    }
    const noLocale = value => value === undefined || (g.Array.isArray(value) && value.length === 0);
    const localeOr = value => (noLocale(value) && active('timezone') ? p.locale : value);
    const zoneOr = options => {
      if (!zoned() || (options != null && options.timeZone !== undefined)) return options;
      const zone = { value: p.tz, enumerable: true };
      return options == null ? O.create(null, { timeZone: zone }) : O.create(O(options), { timeZone: zone });
    };
    for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
      method(RealDate.prototype, name, (native, self, args) => apply(native, self, [localeOr(args[0]), zoneOr(args[1])]));
    }
    // A date written without a zone means local time, so it must be read in the shown zone.
    const hasZone = /(?:\dZ|\d:\d{2}[^+-]*[+-]\d{2}:?\d{2}|\b(?:GMT|UTC?|[ECMP][SD]T))\s*(?:\([^)]*\))?\s*$|(?:GMT|UTC)\s*[+-]\d/i;
    const isoDay = /^\s*(?:[+-]\d{6}|\d{4})(?:-\d{2}){0,2}\s*$/;
    const parseLocal = text => {
      const real = realParse(text);
      if (!zoned() || real !== real || isoDay.test(text) || hasZone.test(text)) return real;
      const read = new RealDate(real), wall = new RealDate(0);
      apply(realDate.setUTCFullYear, wall, [apply(realDate.getFullYear, read, []), apply(realDate.getMonth, read, []), apply(realDate.getDate, read, [])]);
      apply(realDate.setUTCHours, wall, [apply(realDate.getHours, read, []), apply(realDate.getMinutes, read, []), apply(realDate.getSeconds, read, []), apply(realDate.getMilliseconds, read, [])]);
      return fromWall(time(wall));
    };
    const now = () => {
      const real = realNow();
      if (!active('perfQuantize')) return real;
      const m = mode(), step = m === 'strict' ? 25 : m === 'moderate' ? 12 : 6, range = m === 'baseline' ? 60 : 500;
      return g.Math.floor((real + jitter[1] % range - range / 2) / step) * step;
    };
    const plainValue = value => {
      if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
      try { return time(value); } catch { /* not a Date */ }
      const convert = value[g.Symbol.toPrimitive];
      if (convert != null) return apply(convert, value, ['default']);
      const inner = typeof value.valueOf === 'function' ? value.valueOf() : value;
      return inner === null || typeof inner !== 'object' && typeof inner !== 'function' ? inner : value.toString();
    };
    const FakeDate = function Date(...args) {
      if (!new.target) return new FakeDate().toString();
      if (args.length === 0) args = [now()];
      else if (args.length === 1) {
        const value = plainValue(args[0]);
        args = [typeof value === 'string' ? parseLocal(value) : value];
      }
      else if (zoned()) args = [fromWall(apply(realUTC, RealDate, args))];
      return construct(RealDate, args, new.target);
    };
    replaceClass(g, 'Date', FakeDate, RealDate, 7);
    method(FakeDate, 'now', () => now());
    method(FakeDate, 'parse', (native, self, args) => parseLocal(`${args[0]}`));

    for (const name of ['DateTimeFormat', 'NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter', 'DurationFormat']) {
      const Real = g.Intl[name];
      if (typeof Real !== 'function') continue;
      const Fake = { [name]: function (locales, options) {
        const args = [localeOr(locales), name === 'DateTimeFormat' ? zoneOr(options) : options];
        return new.target ? construct(Real, args, new.target) : apply(Real, this, args);
      } }[name];
      replaceClass(g.Intl, name, Fake, Real, Real.length);
    }
    method(g.Number.prototype, 'toLocaleString', (native, self, args) => apply(native, self, [localeOr(args[0]), args[1]]));
    method(g.BigInt.prototype, 'toLocaleString', (native, self, args) => apply(native, self, [localeOr(args[0]), args[1]]));
    method(g.String.prototype, 'localeCompare', (native, self, args) => apply(native, self, [args[0], localeOr(args[1]), args[2]]));
    const clock = g.Temporal?.Now;
    method(clock, 'timeZoneId', (native, self, args) => (zoned() ? p.tz : apply(native, self, args)));
    for (const name of ['zonedDateTimeISO', 'plainDateTimeISO', 'plainDateISO', 'plainTimeISO']) {
      method(clock, name, (native, self, args) => apply(native, self, args[0] === undefined && zoned() ? [p.tz] : args));
    }

    // Graphics card: one common Intel card. Before the page unlocks the real name, null stays null.
    for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
      method(g[name]?.prototype, 'getParameter', (native, self, args) => {
        const real = apply(native, self, args);
        if (real === null || !active('webglNoise')) return real;
        if (args[0] === 37445) return 'Google Inc. (Intel)';
        if (args[0] === 37446) return 'ANGLE (Intel, Intel(R) UHD Graphics (0x00009A60) Direct3D11 vs_5_0 ps_5_0, D3D11)';
        return real;
      });
    }

    // Canvas and audio. Brave already varies both itself, per site, inside the engine. Adding a second
    // layer there damaged images and stood out, so these run only in other Chromium browsers.
    if (p.brave) return;
    const salt = random(1)[0];
    const speckle = image => {
      const d = image.data;
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        // The same picture always gives the same result, so reading twice cannot reveal the change.
        let h = salt ^ i ^ (d[i] << 16 | d[i + 1] << 8 | d[i + 2]);
        h = g.Math.imul(h ^ h >>> 15, 0x2c1b3c6d); h = g.Math.imul(h ^ h >>> 12, 0x297a2d39); h ^= h >>> 15;
        if ((h & 63) === 0) d[i + (h >>> 6 & 255) % 3] ^= 1;
      }
      return image;
    };
    const contexts = [g.CanvasRenderingContext2D?.prototype, g.OffscreenCanvasRenderingContext2D?.prototype];
    const readImage = g.OffscreenCanvasRenderingContext2D?.prototype.getImageData;
    const writeImage = g.OffscreenCanvasRenderingContext2D?.prototype.putImageData;
    const drawImage = g.OffscreenCanvasRenderingContext2D?.prototype.drawImage;
    const makeCanvas = g.document && g.Document.prototype.createElement;
    const screenContext = g.HTMLCanvasElement?.prototype.getContext;
    const plainRead = g.CanvasRenderingContext2D?.prototype.getImageData, plainWrite = g.CanvasRenderingContext2D?.prototype.putImageData, plainDraw = g.CanvasRenderingContext2D?.prototype.drawImage;
    for (const proto of contexts) {
      method(proto, 'getImageData', (native, self, args) => {
        const image = apply(native, self, args);
        return active('canvasNoise') && image.data instanceof g.Uint8ClampedArray ? speckle(image) : image;
      });
    }
    // Export a changed copy. The page's own canvas is never written to.
    const copyOf = canvas => {
      if (!active('canvasNoise') || !canvas.width || !canvas.height) return canvas;
      try {
        if (canvas instanceof (g.HTMLCanvasElement || function () {})) {
          const copy = apply(makeCanvas, g.document, ['canvas']);
          copy.width = canvas.width; copy.height = canvas.height;
          const ctx = apply(screenContext, copy, ['2d', { willReadFrequently: true }]);
          apply(plainDraw, ctx, [canvas, 0, 0]);
          apply(plainWrite, ctx, [speckle(apply(plainRead, ctx, [0, 0, copy.width, copy.height])), 0, 0]);
          return copy;
        }
        const copy = new g.OffscreenCanvas(canvas.width, canvas.height);
        const ctx = copy.getContext('2d', { willReadFrequently: true });
        apply(drawImage, ctx, [canvas, 0, 0]);
        apply(writeImage, ctx, [speckle(apply(readImage, ctx, [0, 0, copy.width, copy.height])), 0, 0]);
        return copy;
      } catch { return canvas; }
    };
    for (const name of ['toDataURL', 'toBlob']) method(g.HTMLCanvasElement?.prototype, name, (native, self, args) => apply(native, copyOf(self), args));
    method(g.OffscreenCanvas?.prototype, 'convertToBlob', (native, self, args) => apply(native, copyOf(self), args));
    const gain = 1 + (salt % 2000 - 1000) * 1e-9;
    const heard = new g.WeakMap();
    const wasHeard = heard.get.bind(heard), setHeard = heard.set.bind(heard);
    method(g.AudioBuffer?.prototype, 'getChannelData', (native, self, args) => {
      const samples = apply(native, self, args);
      // The array is the live audio, so it is changed once at most, far below what can be heard.
      if (active('audioNoise') && !wasHeard(samples)) {
        setHeard(samples, true);
        for (let i = 0; i < samples.length; i++) samples[i] *= gain;
      }
      return samples;
    });
  }

  // ---- Requests
  const kindOf = body => {
    if (body == null) return '';
    if (typeof body === 'string') return 'text';
    if (body instanceof Native.URLSearchParams) return 'params';
    if (body instanceof Native.FormData) return 'form';
    if (body instanceof Native.Blob) return 'blob';
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return 'bytes';
    return 'other';
  };
  const readBytes = body => { try { return new Native.TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body); } catch { return null; } };
  // Rewrite one body. Returns the same object when nothing supported was found in it.
  const rewrite = (question, body, kind) => {
    if (kind === 'form') {
      const pairs = [];
      for (const [key, value] of body) pairs.push([key, typeof value === 'string' ? value : null]);
      const reply = ask({ ...question, q: 'rewrite', pairs });
      if (reply?.failed) return { url: question.url, body: kind === 'text' ? '' : undefined };
      if (!reply?.changed) return { url: reply?.url || question.url, body };
      const out = new Native.FormData();
      let i = 0;
      for (const [key, value] of body) {
        const next = reply.pairs[i++][1];
        if (typeof value === 'string') out.append(key, next); else out.append(key, value, value.name);
      }
      return { url: reply.url, body: out };
    }
    const text = kind === 'text' ? body : kind === 'params' ? body.toString() : kind === 'bytes' ? readBytes(body) : null;
    const reply = ask({ ...question, q: 'rewrite', text, unread: kind !== '' && text === null,
      type: question.type || (kind === 'params' ? 'application/x-www-form-urlencoded' : '') });
    if (reply?.failed) return { url: question.url, body: kind === 'text' ? '' : undefined };
    if (!reply?.changed) return { url: reply?.url || question.url, body };
    return { url: reply.url, body: kind === 'params' ? new Native.URLSearchParams(reply.text) : kind === 'bytes' ? new Native.TextEncoder().encode(reply.text) : reply.text };
  };
  const rewriteBlob = async (question, blob) => {
    const text = readBytes(await blob.arrayBuffer());
    const out = rewrite({ ...question, type: question.type || blob.type }, text ?? blob, text === null ? 'other' : 'text');
    return { url: out.url, body: out.body === text || out.body === blob ? blob : new Native.Blob([out.body], { type: blob.type }) };
  };

  function requests(g, state, active) {
    const method = (owner, name, body) => {
      const old = owner && Object.getOwnPropertyDescriptor(owner, name);
      if (!old || typeof old.value !== 'function') return;
      const native = old.value;
      const fn = { [name](...args) { return body(native, this, args); } }[name];
      Object.defineProperty(fn, 'length', { value: native.length, configurable: true });
      hide(fn, name);
      Object.defineProperty(owner, name, { ...old, value: fn });
    };

    const { Request, Headers } = g;
    const fetchBody = async (native, self, args, first) => {
      const [input, init] = args;
      const url = first.url;
      let verdict = first.verdict;
      // Copied before any wait, because the page may reuse its own objects.
      const req = new Request(input instanceof Request ? input.clone() : input, init);
      if (verdict === 'wait') { await ready; verdict = ask({ q: 'check', url, kind: 'fetch', hasBody: true }); }
      if (verdict === 'pass' || verdict === 'audit') return apply(native, self, [req]);
      const plain = {
        method: req.method, headers: new Headers(req.headers), mode: req.mode === 'navigate' ? 'same-origin' : req.mode, credentials: req.credentials,
        cache: req.cache, redirect: req.redirect, referrer: req.referrer, referrerPolicy: req.referrerPolicy,
        integrity: req.integrity, keepalive: req.keepalive, signal: req.signal
      };
      if (verdict === 'suppress') return apply(native, self, [url, plain]);
      const type = req.headers.get('content-type') || '';
      const question = { url, kind: 'fetch', method: req.method, type };
      let body = null, kind = '';
      if (req.body) {
        if (/^multipart\/form-data/i.test(type)) { body = await req.clone().formData(); kind = 'form'; plain.headers.delete('content-type'); }
        else { body = await req.clone().arrayBuffer(); kind = 'bytes'; }
      }
      const out = rewrite(question, body, kind);
      if (out.body === body && out.url === url) return apply(native, self, [req]);
      if (kind) plain.body = out.body;
      return apply(native, self, [out.url, plain]);
    };
    method(g, 'fetch', (native, self, args) => {
      self = self ?? g;
      const [input, init] = args;
      if (!state.on || args.length === 0) return apply(native, self, args);
      let url, verdict;
      try {
        url = input instanceof Request ? input.url : new URL(input, g.document.baseURI).href;
        verdict = ask({ q: 'check', url, kind: 'fetch', hasBody: init?.body != null || (input instanceof Request && input.body !== null) });
      } catch { return apply(native, self, args); }
      if (!verdict || verdict === 'pass' || verdict === 'audit') return apply(native, self, args);
      return fetchBody(native, self, args, { url, verdict });
    });

    const xhr = g.XMLHttpRequest?.prototype;
    const opened = new WeakMap();
    const info = opened.get.bind(opened), remember = opened.set.bind(opened);
    method(xhr, 'open', (native, self, args) => {
      const result = apply(native, self, args);
      let url = '';
      try { url = new URL(args[1], g.document.baseURI).href; } catch {}
      remember(self, { url, method: `${args[0]}`.toUpperCase(), async: args.length < 3 || !!args[2], type: '' });
      return result;
    });
    method(xhr, 'setRequestHeader', (native, self, args) => {
      const result = apply(native, self, args), call = info(self);
      if (call && /^content-type$/i.test(args[0])) call.type = `${args[1]}`;
      return result;
    });
    method(xhr, 'send', (native, self, args) => {
      const call = info(self), body = args[0], kind = kindOf(body);
      if (!state.on || !call?.url) return apply(native, self, args);
      const later = work => { work.then(next => {
        if (info(self) === call && self.readyState === 1) apply(native, self, [next]);
      }, () => { if (info(self) === call && self.readyState === 1) apply(native, self, []); }); };
      const run = verdict => {
        if (verdict === 'suppress') return { body: undefined };
        if (verdict !== 'poison') return { body };
        const question = { url: call.url, kind: 'xhr', method: call.method, type: call.type };
        if (kind === 'blob' && call.async) return { later: rewriteBlob(question, body).then(out => out.body) };
        return { body: rewrite(question, body, kind).body };
      };
      const check = () => ask({ q: 'check', url: call.url, kind: 'xhr', hasBody: kind !== '' });
      let verdict = check();
      if (verdict === 'wait' && call.async) {
        later(ready.then(() => { const out = run(check()); return out.later || out.body; }));
        return undefined;
      }
      // The page wants its answer now and the rules are not here yet: the request fails, as it does without a connection.
      if (verdict === 'wait') throw new g.DOMException(`Failed to execute 'send' on 'XMLHttpRequest': Failed to load '${call.url}'.`, 'NetworkError');
      if (!verdict || verdict === 'pass' || verdict === 'audit') return apply(native, self, args);
      const out = run(verdict);
      if (out.later) { later(out.later); return undefined; }
      return apply(native, self, [out.body]);
    });

    method(g.Navigator?.prototype, 'sendBeacon', (native, self, args) => {
      if (!state.on || args.length === 0) return apply(native, self, args);
      let url;
      try { url = new URL(args[0], g.document.baseURI).href; } catch { return apply(native, self, args); }
      const body = args[1], kind = kindOf(body);
      const run = verdict => {
        if (verdict === 'suppress') return true;
        if (verdict !== 'poison') return apply(native, self, args);
        const question = { url, kind: 'beacon', method: 'POST', type: kind === 'blob' ? body.type : '' };
        if (kind === 'blob') { rewriteBlob(question, body).then(out => apply(native, self, [out.url, out.body])); return true; }
        const out = rewrite(question, body, kind);
        return apply(native, self, kind ? [out.url, out.body] : [out.url]);
      };
      const check = () => ask({ q: 'check', url, kind: 'beacon', hasBody: true });
      const verdict = check();
      if (verdict !== 'wait') return run(verdict);
      ready.then(() => { run(check()); });
      return true;
    });

    const socketUrl = g.WebSocket && Object.getOwnPropertyDescriptor(g.WebSocket.prototype, 'url').get;
    const queues = new WeakMap();
    const queueOf = queues.get.bind(queues), setQueue = queues.set.bind(queues);
    method(g.WebSocket?.prototype, 'send', (native, self, args) => {
      if (!state.on || args.length === 0) return apply(native, self, args);
      const url = apply(socketUrl, self, []);
      const check = () => ask({ q: 'check', url, kind: 'ws', hasBody: true });
      const send = () => {
        if (typeof args[0] !== 'string' || check() !== 'poison') return apply(native, self, args);
        return apply(native, self, [rewrite({ url, kind: 'ws', method: 'ws', type: 'application/json' }, args[0], 'text').body]);
      };
      const queue = queueOf(self);
      if (!queue && (typeof args[0] !== 'string' || check() !== 'wait')) return send();
      if (self.readyState !== 1) return apply(native, self, args); // the browser's own error
      // In the order in which the page sent them
      if (queue) queue.push(send);
      else {
        const waiting = [send];
        setQueue(self, waiting);
        ready.then(() => { setQueue(self, undefined); for (const next of waiting) try { next(); } catch {} });
      }
      return undefined;
    });

    // Common tracker keys in page storage
    const tracked = /^(?:_ga|_gid|ajs_|amplitude_|optimizely)|^(?:fbp|fbc)$/;
    for (const [name, result] of [['setItem', undefined], ['getItem', null], ['removeItem', undefined]]) {
      method(g.Storage?.prototype, name, (native, self, args) =>
        (active('storageHygiene') && tracked.test(args[0]) ? result : apply(native, self, args)));
    }
    const referrer = Object.getOwnPropertyDescriptor(g.Document.prototype, 'referrer');
    const getReferrer = Object.getOwnPropertyDescriptor({ get referrer() {
      const real = apply(referrer.get, this, []);
      if (!state.on || !real) return real;
      if (state.mode === 'strict') return '';
      try { return new URL(real).origin + '/'; } catch { return ''; }
    } }, 'referrer').get;
    hide(getReferrer, 'get referrer');
    Object.defineProperty(g.Document.prototype, 'referrer', { ...referrer, get: getReferrer });

    // An iframe or a new window with an address is empty for a moment, before its own copy of this
    // script runs. The page can reach it by element, by number or by name, so it is prepared before
    // the page's next line. Whatever can put a frame into a document is followed by a look for new ones.
    for (const [owner, name] of [['HTMLIFrameElement', 'contentWindow'], ['HTMLIFrameElement', 'contentDocument'], ['HTMLObjectElement', 'contentWindow'],
      ['HTMLObjectElement', 'contentDocument'], ['HTMLFrameElement', 'contentWindow'], ['HTMLFrameElement', 'contentDocument']]) {
      const old = g[owner] && Object.getOwnPropertyDescriptor(g[owner].prototype, name);
      if (!old?.get) continue;
      const get = Object.getOwnPropertyDescriptor({ get [name]() {
        const value = apply(old.get, this, []);
        try { if (value) prepare(name === 'contentWindow' ? value : value.defaultView); } catch {}
        return value;
      } }, name).get;
      hide(get, `get ${name}`);
      Object.defineProperty(g[owner].prototype, name, { ...old, get });
    }
    method(g, 'open', (native, self, args) => {
      const value = apply(native, self ?? g, args);
      if (value) prepare(value);
      return value;
    });
    const inserts = /^(append|prepend|before|after|replaceWith)(HTMLUnsafe|HTML)?$|^set(HTMLUnsafe|HTML)$|^(appendChild|insertBefore|replaceChild|replaceChildren|moveBefore|insertAdjacentElement|insertAdjacentHTML|insertNode|surroundContents|execCommand|add)$/;
    const setters = /^(innerHTML|outerHTML|body|caption|tHead|tFoot)$/;
    for (const owner of ['Node', 'Element', 'HTMLElement', 'CharacterData', 'DocumentType', 'Document', 'DocumentFragment', 'ShadowRoot', 'Range',
      'HTMLTableElement', 'HTMLSelectElement', 'HTMLOptionsCollection']) {
      const proto = g[owner]?.prototype;
      if (!proto) continue;
      for (const [name, old] of Object.entries(Object.getOwnPropertyDescriptors(proto))) {
        if (inserts.test(name)) method(proto, name, (native, self, args) => {
          try { return apply(native, self, args); } finally { look(g, self); }
        });
        else if (old.set && setters.test(name)) {
          const set = Object.getOwnPropertyDescriptor({ set [name](value) {
            try { apply(old.set, this, [value]); } finally { look(g, this); }
          } }, name).set;
          hide(set, `set ${name}`);
          Object.defineProperty(proto, name, { ...old, set });
        }
      }
    }
    // A script inside the written text runs before write() returns, so the text goes in in pieces that end before each script.
    for (const name of ['write', 'writeln']) method(g.Document?.prototype, name, (native, self, args) => {
      try {
        const text = args.every(part => typeof part === 'string') && !g.trustedTypes?.defaultPolicy ? args.join('') : '';
        if (!/<(?:iframe|frame|object|embed)\b/i.test(text)) return apply(native, self, args);
        const parts = text.split(/(?=<script\b)/i);
        parts.forEach((part, at) => { apply(at === parts.length - 1 ? native : g.Document.prototype.write, self, [part]); look(g, self); });
      } finally { look(g, self); }
    });
  }

  // The same window object goes on to the next page of a frame, with everything in it new. What stays and cannot
  // be exchanged by a page is the prototype of one such set, so that is what is remembered.
  const known = new WeakSet();
  const isKnown = known.has.bind(known), markKnown = known.add.bind(known);
  const prepare = g => {
    try {
      const realm = Native.realm(g);
      if (!realm || isKnown(realm)) return; // null for another site
      markKnown(realm);
      if (!install(g)) return;
      except(g, false);
      apply(Native.on, g, ['pagehide', () => soon(g), true]);
      if (g.parent === g || !within(g)) return;
      // From here on the page may have changed this window. content.js is told, so that nothing is said in it.
      apply(Native.emit, window, [new Native.UIEvent(channel + 'f', { view: g })]);
    } catch {} // another site
  };
  const within = g => { for (let up = g; up !== up.parent;) if ((up = up.parent) === window) return true; return false; };
  // A frame or pop-up is leaving its page. The next one is there after this task, and its own copy of this script
  // only runs when the first of its text arrives. So this comes before anything else the browser has to do.
  const leaving = new Set();
  const flush = () => { if (leaving.size) for (const g of [...leaving]) { leaving.delete(g); prepare(g); } };
  const soon = g => {
    leaving.add(g);
    if (Native.postTask) apply(Native.postTask, Native.scheduler, [flush, { priority: 'user-blocking' }]);
    else apply(Native.setTimeout, window, [flush, 0]);
    apply(Native.nextFrame, window, [flush]);
  };
  const sweep = g => {
    try { for (let i = apply(Native.frames, g, []) - 1; i >= 0; i--) prepare(g[i]); } catch {}
  };
  const look = (g, self) => {
    sweep(g);
    try {
      const view = apply(Native.defaultView, apply(Native.ownerDocument, self, []) ?? self, []);
      if (view && view !== g) sweep(view);
    } catch { try { for (let up = g; up !== up.parent;) sweep(up = up.parent); } catch {} }
  };
  // Frames written in the page itself: this runs before the page's next script.
  const watch = g => { new Native.MutationObserver(() => sweep(g)).observe(g.document, { childList: true, subtree: true }); sweep(g); };
  const excepted = new WeakMap();
  const isExcepted = excepted.get.bind(excepted), except = excepted.set.bind(excepted);
  // The frame's own page has arrived in a window prepared here, or the user has excepted that page.
  apply(Native.on, window, [channel + 'n', event => watch(apply(Native.view, event, []))]);
  apply(Native.on, window, [channel + 'b', event => soon(apply(Native.view, event, []))]);
  apply(Native.on, window, [channel + 't', event => except(apply(Native.view, event, []), apply(Native.number, event, []) === 1)]);

  // Functions replaced above describe themselves as the browser's own.
  const hidden = new WeakMap();
  const hide = (fn, name) => { hidden.set(fn, `function ${name}() { [native code] }`); };
  const hiddenText = hidden.get.bind(hidden);
  const programs = [apply(Native.text, surface, []), apply(Native.text, workers, [])];
  const done = new WeakSet();
  const isDone = done.has.bind(done), markDone = done.add.bind(done);
  function install(g) {
    // A page that has begun has its own copy of this script, or the user has excepted it. (Throws for another site.)
    if (!g || (g !== window && (!g.document || (g.document.URL !== 'about:blank' && g.document.documentElement)))) return false;
    const realm = Native.realm(g);
    if (isDone(realm)) return false;
    markDone(realm);
    // Its own copy of this script already ran.
    if (g !== window && !apply(Native.text, g.Function.prototype.toString, []).includes('[native code]')) return false;
    const here = g === window ? state : { get on() { return state.on && !isExcepted(g); }, get mode() { return state.mode; } };
    const works = g === window ? active : name => here.on && active(name);
    let tools;
    surface(g, persona, name => (name === 'screen' ? here.on : works(name)), () => here.mode, lent => { tools = lent; });
    workers(g, tools, () => {
      if (!here.on) return null;
      const off = {};
      for (const name of ['navigatorClamp', 'timezone', 'canvasNoise', 'webglNoise', 'perfQuantize']) if (!works(name)) off[name] = true;
      return { persona, off, mode: here.mode };
    }, programs);
    const shown = g.Function.prototype.toString;
    requests(g, here, works);
    const fn = { toString() { return hiddenText(this) ?? apply(shown, this, []); } }.toString;
    hide(fn, 'toString');
    Object.defineProperty(g.Function.prototype, 'toString', { value: fn, writable: true, enumerable: false, configurable: true });
    return true;
  }
  install(window);
  markKnown(Native.realm(window));
  watch(window);
  }
})();
//# sourceURL=native
