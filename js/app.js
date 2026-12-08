/* NETIP.ICU — ядро: утилиты, сетевые сервисы, фон, общие обработчики. */
(function (w) {
  "use strict";
  const N = (w.NETIP = w.NETIP || {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  Object.assign(N, { $, esc, sleep });

  /* ---------- Toast / copy ---------- */
  function toast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }
  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg || "Скопировано");
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast(okMsg || "Скопировано"); } catch (e) { toast(text); }
      ta.remove();
    }
  }
  Object.assign(N, { toast, copyText });

  /* ---------- Сеть ---------- */
  async function fetchJson(url, opts, timeout) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeout || 9000);
    try {
      const r = await fetch(url, Object.assign({ cache: "no-store", credentials: "omit", signal: ac.signal }, opts || {}));
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  async function fetchText(url, opts, timeout) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeout || 9000);
    try {
      const r = await fetch(url, Object.assign({ cache: "no-store", credentials: "omit", signal: ac.signal }, opts || {}));
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.text();
    } finally { clearTimeout(t); }
  }
  Object.assign(N, { fetchJson, fetchText });

  /* ---------- Валидация ---------- */
  const isIPv4 = (s) => /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(s);
  function isIPv6(s) {
    if (!/^[0-9a-fA-F:.]+$/.test(s) || s.indexOf(":") < 0) return false;
    try { new URL("http://[" + s + "]/"); return true; } catch (_) { return false; }
  }
  const isIP = (s) => isIPv4(s) || isIPv6(s);
  function isPrivateIp(ip) {
    if (isIPv4(ip)) {
      const [a, b] = ip.split(".").map(Number);
      return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    const l = ip.toLowerCase();
    return l === "::1" || l === "::" || /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith("ff");
  }
  /* Разбор ввода: IP или домен (URL, порт, IDN → punycode). */
  function parseTarget(raw) {
    let s = String(raw || "").trim();
    if (!s) return { type: "empty" };
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^[^@/]*@/, "");
    s = s.split(/[/?#]/)[0];
    const m6 = s.match(/^\[([0-9a-fA-F:.]+)\](?::\d+)?$/);
    if (m6) s = m6[1];
    else if (s.indexOf(":") === s.lastIndexOf(":")) s = s.replace(/:\d+$/, "");
    s = s.replace(/\.$/, "");
    if (isIPv4(s)) return { type: "ip", value: s, version: 4 };
    if (isIPv6(s)) return { type: "ip", value: s.toLowerCase(), version: 6 };
    let host;
    try { host = new URL("http://" + s).hostname; } catch (_) { return { type: "invalid" }; }
    if (!/^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9-]{2,63}$/i.test(host)) return { type: "invalid" };
    return { type: "domain", value: host.toLowerCase(), display: s.toLowerCase() };
  }
  Object.assign(N, { isIPv4, isIPv6, isIP, isPrivateIp, parseTarget });

  /* ---------- Мой IP ---------- */
  async function cfTrace() {
    const txt = await fetchText("https://www.cloudflare.com/cdn-cgi/trace", {}, 6000);
    const o = {};
    txt.split("\n").forEach((l) => { const i = l.indexOf("="); if (i > 0) o[l.slice(0, i)] = l.slice(i + 1).trim(); });
    return o;
  }
  async function getPrimaryIp() {
    const tries = [
      async () => (await cfTrace()).ip,
      async () => (await fetchJson("https://api64.ipify.org?format=json", {}, 6000)).ip,
      async () => (await fetchJson("https://ipwho.is/", {}, 7000)).ip
    ];
    for (const t of tries) { try { const ip = await t(); if (ip && isIP(ip)) return ip; } catch (_) {} }
    throw new Error("Не удалось определить IP");
  }
  async function getIpByFamily(v) {
    const urls = v === 4
      ? ["https://api.ipify.org?format=json", "https://ipv4.icanhazip.com"]
      : ["https://api6.ipify.org?format=json", "https://ipv6.icanhazip.com"];
    for (const u of urls) {
      try {
        const ip = u.includes("json") ? (await fetchJson(u, {}, 6000)).ip : (await fetchText(u, {}, 6000)).trim();
        if (ip && (v === 4 ? isIPv4(ip) : isIPv6(ip))) return ip;
      } catch (_) {}
    }
    return null;
  }
  Object.assign(N, { cfTrace, getPrimaryIp, getIpByFamily });

  /* ---------- Геолокация, BGP, PTR ---------- */
  function utcToMin(s) {
    const m = String(s || "").match(/^([+-])(\d{2}):?(\d{2})$/);
    return m ? (m[1] === "-" ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10)) : null;
  }
  const geoCache = {};
  async function geoLookup(ip) {
    if (geoCache[ip]) return geoCache[ip];
    let out = null, err1 = null;
    try {
      const d = await fetchJson("https://ipwho.is/" + encodeURIComponent(ip), {}, 9000);
      if (d.success === false) throw new Error(d.message || "ipwho.is error");
      const c = d.connection || {}, tz = d.timezone || {};
      out = {
        ip: d.ip || ip, version: d.type === "IPv6" ? 6 : 4, country: d.country || "", cc: (d.country_code || "").toLowerCase(),
        region: d.region || "", city: d.city || "", lat: d.latitude, lon: d.longitude, postal: d.postal || "",
        org: c.org || "", isp: c.isp || "", asn: c.asn ? "AS" + c.asn : "", domain: c.domain || "",
        tz: tz.id || "", tzOffsetMin: utcToMin(tz.utc), source: "ipwho.is"
      };
    } catch (e) { err1 = e; }
    if (!out) {
      const d = await fetchJson("https://ipapi.co/" + encodeURIComponent(ip) + "/json/", {}, 9000);
      if (d.error) throw new Error(d.reason || (err1 && err1.message) || "geo error");
      out = {
        ip: d.ip || ip, version: String(d.ip || ip).includes(":") ? 6 : 4, country: d.country_name || "", cc: (d.country_code || "").toLowerCase(),
        region: d.region || "", city: d.city || "", lat: d.latitude, lon: d.longitude, postal: d.postal || "",
        org: d.org || "", isp: d.org || "", asn: d.asn || "", domain: "", tz: d.timezone || "", tzOffsetMin: utcToMin(d.utc_offset), source: "ipapi.co"
      };
    }
    geoCache[ip] = out;
    return out;
  }
  const bgpCache = {};
  async function bgpLookup(ip) {
    if (bgpCache[ip]) return bgpCache[ip];
    const d = await fetchJson("https://stat.ripe.net/data/prefix-overview/data.json?resource=" + encodeURIComponent(ip), {}, 10000);
    const x = d.data || {};
    const a = (x.asns && x.asns[0]) || null;
    const out = { prefix: x.resource || "", announced: !!x.announced, asn: a ? "AS" + a.asn : "", holder: a ? a.holder : "", block: x.block ? x.block.resource : "", blockDesc: x.block ? x.block.desc : "", source: "RIPEstat" };
    bgpCache[ip] = out;
    return out;
  }
  function reverseName(ip) {
    if (isIPv4(ip)) return ip.split(".").reverse().join(".") + ".in-addr.arpa";
    if (!isIPv6(ip)) return null;
    const big = parseV6(ip);
    let hex = big.toString(16).padStart(32, "0");
    return hex.split("").reverse().join(".") + ".ip6.arpa";
  }
  function parseV6(str) {
    let s = str.toLowerCase();
    const m = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
    if (m) { const p = m[2].split(".").map(Number); s = m[1] + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16); }
    const halves = s.split("::");
    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves.length > 1 && halves[1] ? halves[1].split(":") : [];
    const fill = 8 - head.length - tail.length;
    const groups = halves.length > 1 ? head.concat(Array(Math.max(fill, 0)).fill("0"), tail) : head;
    let v = 0n;
    groups.forEach((g) => { v = (v << 16n) | BigInt(parseInt(g || "0", 16)); });
    return v;
  }
  function formatV6(big) {
    const g = [];
    for (let i = 7; i >= 0; i--) g.push(Number((big >> BigInt(i * 16)) & 0xffffn).toString(16));
    let bs = -1, bl = 0, cs = -1, cl = 0;
    g.forEach((x, i) => { if (x === "0") { if (cs < 0) { cs = i; cl = 1; } else cl++; if (cl > bl) { bl = cl; bs = cs; } } else { cs = -1; cl = 0; } });
    if (bl < 2) return g.join(":");
    return (g.slice(0, bs).join(":") + "::" + g.slice(bs + bl).join(":"));
  }
  Object.assign(N, { geoLookup, bgpLookup, reverseName, parseV6, formatV6 });

  /* ---------- DNS-over-HTTPS ---------- */
  const DNS_TYPES = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, DS: 43, RRSIG: 46, DNSKEY: 48, CAA: 257 };
  const DNS_NAMES = Object.keys(DNS_TYPES).reduce((o, k) => { o[DNS_TYPES[k]] = k; return o; }, {});
  const DNS_STATUS = { 0: "NOERROR", 1: "FORMERR", 2: "SERVFAIL", 3: "NXDOMAIN", 4: "NOTIMP", 5: "REFUSED" };
  const RESOLVERS = {
    cloudflare: { label: "Cloudflare 1.1.1.1", url: "https://cloudflare-dns.com/dns-query" },
    google: { label: "Google 8.8.8.8", url: "https://dns.google/resolve" }
  };
  async function doh(name, type, resolver) {
    const r = RESOLVERS[resolver || "cloudflare"];
    const t0 = performance.now();
    const d = await fetchJson(r.url + "?name=" + encodeURIComponent(name) + "&type=" + encodeURIComponent(type), { headers: { accept: "application/dns-json" } }, 9000);
    d._ms = Math.round(performance.now() - t0);
    d._resolver = resolver || "cloudflare";
    return d;
  }
  async function dohAny(name, type) {
    try { return await doh(name, type, "cloudflare"); } catch (_) { return await doh(name, type, "google"); }
  }
  async function resolveHost(domain) {
    const [a, aaaa] = await Promise.allSettled([dohAny(domain, "A"), dohAny(domain, "AAAA")]);
    const pick = (r, t) => (r.status === "fulfilled" && r.value.Answer ? r.value.Answer.filter((x) => x.type === DNS_TYPES[t]).map((x) => x.data) : []);
    const status = a.status === "fulfilled" ? a.value.Status : null;
    return { v4: pick(a, "A"), v6: pick(aaaa, "AAAA"), status, failed: a.status === "rejected" && aaaa.status === "rejected" };
  }
  async function getPtr(ip) {
    const n = reverseName(ip);
    if (!n) return [];
    try {
      const d = await dohAny(n, "PTR");
      return (d.Answer || []).filter((x) => x.type === 12).map((x) => x.data.replace(/\.$/, ""));
    } catch (_) { return []; }
  }
  Object.assign(N, { DNS_TYPES, DNS_NAMES, DNS_STATUS, RESOLVERS, doh, dohAny, resolveHost, getPtr });

  /* ---------- WebRTC ---------- */
  function classifyCandidate(addr) {
    if (/\.local$/i.test(addr)) return "mdns";
    return isPrivateIp(addr) ? "local" : "public";
  }
  function collectWebRtc(timeoutMs) {
    return new Promise((resolve) => {
      const RTC = w.RTCPeerConnection || w.webkitRTCPeerConnection || w.mozRTCPeerConnection;
      const res = { supported: !!RTC, candidates: [], publicIps: [], localIps: [], mdns: [], error: null };
      if (!RTC) return resolve(res);
      let pc, done = false;
      const finish = () => {
        if (done) return; done = true;
        try { pc.close(); } catch (_) {}
        res.publicIps = [...new Set(res.candidates.filter((c) => c.kind === "public").map((c) => c.address))];
        res.localIps = [...new Set(res.candidates.filter((c) => c.kind === "local").map((c) => c.address))];
        res.mdns = [...new Set(res.candidates.filter((c) => c.kind === "mdns").map((c) => c.address))];
        resolve(res);
      };
      try {
        pc = new RTC({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }] });
        pc.createDataChannel("netip");
        pc.onicecandidate = (e) => {
          if (!e.candidate) return;
          const p = e.candidate.candidate.split(" ");
          const ti = p.indexOf("typ");
          if (p.length < 8 || ti < 0) return;
          const address = p[4];
          if (!address) return;
          if (!res.candidates.some((c) => c.address === address && c.type === p[ti + 1])) {
            res.candidates.push({ address, protocol: p[2], type: p[ti + 1], kind: classifyCandidate(address) });
          }
        };
        pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === "complete") finish(); };
        pc.createOffer().then((o) => pc.setLocalDescription(o)).catch((e) => { res.error = String(e && e.message || e); finish(); });
        setTimeout(finish, timeoutMs || 4000);
      } catch (e) { res.error = String(e && e.message || e); finish(); }
    });
  }
  Object.assign(N, { collectWebRtc });

  /* ---------- Часы, фон, интерфейс ---------- */
  function startClock() {
    const el = $("utc-clock");
    if (!el) return;
    const tick = () => {
      const d = new Date(), p = (n) => String(n).padStart(2, "0");
      el.textContent = p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) + " UTC";
    };
    tick(); setInterval(tick, 1000);
  }
  function initConstellations() {
    const canvas = $("constellation-canvas");
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext("2d");
    const reduce = w.matchMedia && w.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, nodes = [], raf = 0;
    const accent = getComputedStyle(document.body).getPropertyValue("--accent-rgb").trim() || "34, 211, 238";
    function size() {
      const dpr = Math.min(w.devicePixelRatio || 1, 2);
      W = w.innerWidth; H = w.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(18, Math.min(46, Math.round((W * H) / 38000)));
      nodes = Array.from({ length: count }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .22, vy: (Math.random() - .5) * .22 }));
    }
    function frame() {
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (!reduce) { a.x += a.vx; a.y += a.vy; if (a.x < 0 || a.x > W) a.vx *= -1; if (a.y < 0 || a.y > H) a.vy *= -1; }
        ctx.fillStyle = "rgba(148,163,184,.55)";
        ctx.beginPath(); ctx.arc(a.x, a.y, 1.4, 0, 6.2832); ctx.fill();
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 150) { ctx.strokeStyle = "rgba(" + accent + "," + ((1 - d / 150) * .16) + ")"; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        }
      }
      if (!reduce) raf = requestAnimationFrame(frame);
    }
    size(); frame();
    let rt; w.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { size(); if (reduce) frame(); }, 200); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) cancelAnimationFrame(raf); else if (!reduce) raf = requestAnimationFrame(frame); });
  }
  function bindCommon() {
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-copy]");
      if (b) copyText(b.getAttribute("data-copy"), "Скопировано");
      const q = e.target.closest("[data-fill]");
      if (q) {
        const input = $(q.getAttribute("data-target") || "tool-input");
        if (input) { input.value = q.getAttribute("data-fill"); input.focus(); const run = $(q.getAttribute("data-run")); if (run) run.click(); }
      }
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open")); });
  }
  function flagImg(cc) {
    if (!cc || !/^[a-z]{2}$/.test(cc)) return "";
    return '<img class="flag-img" src="https://flagcdn.com/w40/' + cc + '.png" srcset="https://flagcdn.com/w80/' + cc + '.png 2x" width="22" height="16" alt="" loading="lazy" onerror="this.remove()">';
  }
  function mapFrame(lat, lon) {
    if (lat == null || lon == null || isNaN(lat) || isNaN(lon)) return "";
    const d = .06, bbox = [lon - d * 1.6, lat - d, lon + d * 1.6, lat + d].map((x) => x.toFixed(5)).join("%2C");
    return '<iframe class="map-frame" title="Карта: примерное положение IP" loading="lazy" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=' + bbox + "&amp;layer=mapnik&amp;marker=" + lat + "%2C" + lon + '"></iframe>';
  }
  function kvRows(rows) {
    return rows.filter((r) => r[1] !== undefined && r[1] !== null && r[1] !== "").map(([k, v, raw]) => "<tr><th>" + esc(k) + "</th><td>" + (raw ? v : esc(v)) + "</td></tr>").join("");
  }
  Object.assign(N, { flagImg, mapFrame, kvRows });

  const pages = {};
  N.page = (name, fn) => { pages[name] = fn; };
  document.addEventListener("DOMContentLoaded", () => {
    startClock(); initConstellations(); bindCommon();
    const name = document.body.getAttribute("data-page");
    if (pages[name]) { try { pages[name](); } catch (e) { console.error(e); } }
  });
})(window);
/* NETIP.ICU — страницы: Мой IP, Проверка IP/домена, DNS, WHOIS/RDAP. */
(function (w) {
  "use strict";
  const N = w.NETIP, $ = N.$, esc = N.esc;

  const fmtDate = (s) => { const d = new Date(s); return isNaN(d) ? String(s) : d.toLocaleDateString("ru-RU", { year: "numeric", month: "2-digit", day: "2-digit" }); };
  const qParam = () => new URLSearchParams(location.search).get("q") || "";
  function setQParam(v) { try { const u = new URL(location.href); if (v) u.searchParams.set("q", v); else u.searchParams.delete("q"); history.replaceState(null, "", u); } catch (_) {} }
  function setBusy(btn, busy, label) { if (!btn) return; btn.disabled = busy; if (label) btn.dataset.label = btn.dataset.label || btn.textContent; btn.innerHTML = busy ? '<span class="spinner"></span>Проверяем…' : (btn.dataset.label || btn.textContent); }
  function offsetLabel(min) { if (min == null) return ""; const s = min < 0 ? "-" : "+", a = Math.abs(min); return "UTC" + s + String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0"); }

  /* =========================== МОЙ IP =========================== */
  N.page("ip", function () {
    const state = { ip: null, hidden: false, geo: null, bgp: null, ptr: [], v4: null, v6: null, webrtc: null, updatedAt: null, privacy: null };
    const mask = (ip) => {
      if (!ip || !state.hidden) return ip;
      if (ip.includes(":")) return ip.split(":").slice(0, 2).join(":") + ":••••:••••";
      const o = ip.split("."); return o[0] + "." + o[1] + ".•••.•••";
    };
    const set = (id, v, html) => { const e = $(id); if (e) { if (html) e.innerHTML = v; else e.textContent = v; } };

    function renderIp() {
      set("hero-ip", state.ip ? mask(state.ip) : "определяем…");
      set("ip-v4", state.v4 ? mask(state.v4) : "не обнаружен");
      set("ip-v6", state.v6 ? mask(state.v6) : "не обнаружен");
      if (state.updatedAt) set("hero-updated", "обновлено: " + state.updatedAt);
    }
    function renderGeo() {
      const g = state.geo, b = state.bgp;
      if (g) {
        set("hero-location", N.flagImg(g.cc) + esc([g.city, g.country].filter(Boolean).join(", ") || "не определено"), true);
        set("hero-isp", g.isp || g.org || (b && b.holder) || "не определено");
        set("tile-country", N.flagImg(g.cc) + esc(g.country || "—"), true);
        set("tile-city", g.city || "—");
        set("tile-region", g.region || "—");
        set("tile-isp", g.org || g.isp || "—");
        set("tile-tz", g.tz ? g.tz + (g.tzOffsetMin != null ? " (" + offsetLabel(g.tzOffsetMin) + ")" : "") : "—");
        set("tile-coords", g.lat != null ? Number(g.lat).toFixed(4) + ", " + Number(g.lon).toFixed(4) : "—");
        set("tile-postal", g.postal || "—");
        const m = $("map-box"); if (m) m.innerHTML = N.mapFrame(Number(g.lat), Number(g.lon));
      }
      set("tile-asn", (b && b.asn) ? b.asn + (b.holder ? " · " + b.holder : "") : (g && g.asn) || "—");
      set("tile-subnet", b && b.prefix ? b.prefix + (b.announced ? "" : " (не анонсируется)") : "—");
      set("tile-ptr", state.ptr.length ? state.ptr[0] : "PTR-запись не задана");
      set("tile-type", state.ip ? (state.ip.includes(":") ? "IPv6" : "IPv4") + " · " + (N.isPrivateIp(state.ip) ? "служебный" : "публичный") : "—");
      const badge = $("net-status-badge"); if (badge) { badge.textContent = g ? "ДАННЫЕ ПОЛУЧЕНЫ" : "ЧАСТИЧНО"; badge.className = "badge-pill " + (g ? "ok" : "warn"); }
    }
    function calcPrivacy() {
      const f = []; let score = 100;
      const add = (ok, label, penalty) => { f.push({ ok, label }); if (ok === false) score -= penalty; };
      add(w.isSecureContext, w.isSecureContext ? "Соединение с сайтом защищено (HTTPS)" : "Страница открыта без HTTPS", 15);
      if (state.geo && state.geo.tzOffsetMin != null) {
        const local = -new Date().getTimezoneOffset();
        const same = local === state.geo.tzOffsetMin;
        add(same, same ? "Часовой пояс браузера совпадает с поясом IP" : "Часовой пояс браузера (" + offsetLabel(local) + ") не совпадает с поясом IP (" + offsetLabel(state.geo.tzOffsetMin) + ") — сайты видят расхождение", 20);
      } else f.push({ ok: null, label: "Часовой пояс IP не получен — сравнение пропущено" });
      if (state.webrtc) {
        if (!state.webrtc.supported) f.push({ ok: true, label: "WebRTC отключён или недоступен в браузере" });
        else if (state.webrtc.publicIps.some((ip) => ip !== state.ip)) add(false, "WebRTC раскрывает другой публичный IP: " + state.webrtc.publicIps.filter((ip) => ip !== state.ip).join(", "), 30);
        else add(true, "WebRTC не раскрывает посторонних публичных адресов", 0);
      } else f.push({ ok: null, label: "Проверка WebRTC выполняется…" });
      const gpc = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || w.doNotTrack === "1";
      add(gpc, gpc ? "Включён сигнал Global Privacy Control / Do Not Track" : "Сигналы GPC / DNT не включены", 5);
      score = Math.max(5, Math.min(100, score));
      state.privacy = { score, factors: f };
      const ring = $("privacy-ring");
      if (ring) { ring.style.setProperty("--pct", score); ring.style.setProperty("--ring", score >= 80 ? "var(--ok)" : score >= 60 ? "var(--warn)" : "var(--bad)"); }
      set("privacy-score-num", String(score));
      const badge = $("privacy-badge"); if (badge) { badge.textContent = score >= 80 ? "ВЫСОКИЙ" : score >= 60 ? "СРЕДНИЙ" : "НИЗКИЙ"; badge.className = "badge-pill " + (score >= 80 ? "ok" : score >= 60 ? "warn" : "bad"); }
      set("privacy-title", score >= 80 ? "Хороший уровень сетевой приватности" : score >= 60 ? "Умеренный уровень приватности" : "Есть факторы риска деанонимизации");
      set("privacy-factors", f.map((x) => '<li><span class="status-led ' + (x.ok === true ? "" : x.ok === false ? "bad" : "idle") + '"></span><span>' + esc(x.label) + "</span></li>").join(""), true);
    }
    async function load() {
      state.ip = null; state.geo = null; state.bgp = null; state.ptr = [];
      set("hero-ip", "определяем…"); renderIp();
      const rtc = N.collectWebRtc(3500).then((r) => { state.webrtc = r; calcPrivacy(); });
      try { state.ip = await N.getPrimaryIp(); }
      catch (e) { set("hero-ip", "не удалось определить"); set("hero-location", "проверьте блокировщики и сеть"); const b = $("net-status-badge"); if (b) { b.textContent = "ОШИБКА"; b.className = "badge-pill bad"; } return; }
      state.updatedAt = new Date().toTimeString().slice(0, 8);
      renderIp();
      const [geo, bgp, ptr, v4, v6] = await Promise.allSettled([N.geoLookup(state.ip), N.bgpLookup(state.ip), N.getPtr(state.ip), N.getIpByFamily(4), N.getIpByFamily(6)]);
      state.geo = geo.status === "fulfilled" ? geo.value : null;
      state.bgp = bgp.status === "fulfilled" ? bgp.value : null;
      state.ptr = ptr.status === "fulfilled" ? ptr.value : [];
      state.v4 = v4.status === "fulfilled" ? v4.value : null;
      state.v6 = v6.status === "fulfilled" ? v6.value : null;
      renderIp(); renderGeo(); calcPrivacy();
      await rtc;
    }
    function openReport() {
      const modal = $("report-modal"), pre = $("report-content");
      if (!modal || !pre) return;
      const g = state.geo || {}, b = state.bgp || {};
      pre.textContent = JSON.stringify({
        service: "NETIP.ICU", generatedAt: new Date().toISOString(), ip: state.ip, ipv4: state.v4, ipv6: state.v6,
        country: g.country, city: g.city, region: g.region, isp: g.org || g.isp, asn: b.asn || g.asn, bgpPrefix: b.prefix, ptr: state.ptr,
        ipTimezone: g.tz, browserTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        webrtcPublicIps: state.webrtc ? state.webrtc.publicIps : null, privacyScore: state.privacy ? state.privacy.score : null
      }, null, 2);
      modal.classList.add("open");
    }
    const on = (id, fn) => { const e = $(id); if (e) e.addEventListener("click", fn); };
    on("btn-toggle-hide", () => { state.hidden = !state.hidden; $("btn-toggle-hide").innerHTML = state.hidden ? "👁 Показать" : "👁 Скрыть"; renderIp(); N.toast(state.hidden ? "IP скрыт на экране" : "IP показан"); });
    on("btn-copy-ip", () => { if (!state.ip) return N.toast("IP ещё определяется"); N.copyText(state.ip, "Скопировано: " + state.ip); });
    on("btn-refresh-all", () => { load(); N.toast("Обновляем данные…"); });
    on("btn-open-report", openReport);
    on("btn-close-report", () => $("report-modal").classList.remove("open"));
    on("btn-copy-report", () => N.copyText($("report-content").textContent, "Отчёт скопирован"));
    const mb = $("report-modal"); if (mb) mb.addEventListener("click", (e) => { if (e.target === mb) mb.classList.remove("open"); });
    calcPrivacy(); load();
  });

  /* =========================== ПРОВЕРКА IP / ДОМЕНА =========================== */
  N.page("lookup", function () {
    const input = $("tool-input"), btn = $("btn-run"), out = $("lookup-out");
    async function ipCard(ip, extraHtml) {
      const priv = N.isPrivateIp(ip);
      const [geo, bgp, ptr] = await Promise.allSettled([priv ? Promise.reject(new Error("priv")) : N.geoLookup(ip), priv ? Promise.reject(new Error("priv")) : N.bgpLookup(ip), N.getPtr(ip)]);
      const g = geo.status === "fulfilled" ? geo.value : null, b = bgp.status === "fulfilled" ? bgp.value : null;
      const p = ptr.status === "fulfilled" ? ptr.value : [];
      const rows = N.kvRows([
        ["IP-адрес", ip], ["Версия", ip.includes(":") ? "IPv6" : "IPv4"],
        ["Тип", priv ? "Частный / служебный (в интернете не маршрутизируется)" : "Публичный"],
        ["Страна", g ? N.flagImg(g.cc) + esc(g.country) : "", true], ["Регион", g && g.region], ["Город", g && g.city], ["Почтовый индекс", g && g.postal],
        ["Провайдер / организация", g && (g.org || g.isp)],
        ["ASN (BGP)", b && b.asn ? b.asn + (b.holder ? " · " + b.holder : "") : g && g.asn],
        ["Префикс BGP", b && b.prefix ? b.prefix + (b.announced ? "" : " (не анонсируется)") : ""],
        ["Обратная запись (PTR)", p.length ? p.join(", ") : "не задана"],
        ["Часовой пояс", g && g.tz ? g.tz + (g.tzOffsetMin != null ? " (" + offsetLabel(g.tzOffsetMin) + ")" : "") : ""],
        ["Координаты (приблизительно)", g && g.lat != null ? Number(g.lat).toFixed(4) + ", " + Number(g.lon).toFixed(4) : ""],
        ["Источники", [g && g.source, b && b.source, "DNS-over-HTTPS"].filter(Boolean).join(" · ")]
      ]);
      const warn = !priv && !g ? '<div class="error-box" style="margin-bottom:12px">Геолокация сейчас недоступна (лимит или блокировка источника). Остальные данные показаны ниже.</div>' : "";
      return (extraHtml || "") + warn +
        '<div class="table-wrap"><table class="kv-table"><tbody>' + rows + "</tbody></table></div>" +
        (g ? '<div style="margin-top:16px">' + N.mapFrame(Number(g.lat), Number(g.lon)) + '<p class="hint">Положение по IP — это адрес узла провайдера или дата-центра, а не точка, где находится человек.</p></div>' : "") +
        '<div class="quick-links"><a class="btn btn-sm" href="/whois.html?q=' + encodeURIComponent(ip) + '">WHOIS / RDAP</a><a class="btn btn-sm" href="/subnet.html?q=' + encodeURIComponent((b && b.prefix) || ip) + '">Калькулятор подсети</a></div>';
    }
    async function run() {
      let raw = input.value.trim();
      if (!raw) { try { raw = await N.getPrimaryIp(); input.value = raw; } catch (_) { out.innerHTML = '<div class="error-box">Введите IP-адрес или домен.</div>'; return; } }
      const t = N.parseTarget(raw);
      if (t.type === "invalid" || t.type === "empty") { out.innerHTML = '<div class="error-box">Не похоже на IP-адрес или доменное имя. Примеры: 8.8.8.8, 2606:4700:4700::1111, example.com</div>'; return; }
      setBusy(btn, true, true); out.innerHTML = '<p class="empty-state"><span class="spinner"></span>Выполняем запросы…</p>';
      setQParam(t.type === "ip" ? t.value : t.value);
      try {
        if (t.type === "ip") {
          out.innerHTML = await ipCard(t.value);
        } else {
          const r = await N.resolveHost(t.value);
          if (r.failed) throw new Error("DNS-сервисы недоступны из вашей сети");
          const all = r.v4.concat(r.v6);
          if (!all.length) { out.innerHTML = '<div class="error-box">Домен <b>' + esc(t.value) + "</b> не имеет A/AAAA-записей" + (r.status === 3 ? " (NXDOMAIN — такого домена не существует)" : "") + ".</div>"; return; }
          const chips = '<div class="quick-links" style="margin:0 0 14px"><span>IP-адреса домена ' + esc(t.value) + ':</span>' + all.map((ip) => '<button type="button" class="btn btn-sm" data-fill="' + esc(ip) + '" data-target="tool-input" data-run="btn-run">' + esc(ip) + "</button>").join("") + "</div>";
          const head = '<p class="note" style="margin:0 0 10px">Показаны данные для первого адреса: <b>' + esc(all[0]) + "</b></p>";
          out.innerHTML = chips + head + await ipCard(all[0]);
        }
      } catch (e) { out.innerHTML = '<div class="error-box">Ошибка: ' + esc(e.message || e) + "</div>"; }
      finally { setBusy(btn, false); }
    }
    btn.addEventListener("click", run);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    const q = qParam(); if (q) { input.value = q; run(); }
  });

  /* =========================== DNS-ЗАПИСИ =========================== */
  N.page("dns", function () {
    const input = $("tool-input"), btn = $("btn-run"), out = $("dns-out"), sel = $("resolver");
    const typeBoxes = () => [...document.querySelectorAll('input[name="rtype"]:checked')].map((x) => x.value);
    const fmtData = (r) => esc(r.data);
    function section(title, body) { return '<div class="card"><h2>' + title + "</h2>" + body + "</div>"; }
    async function mailDiag(domain) {
      const [mx, txt, dm] = await Promise.allSettled([N.dohAny(domain, "MX"), N.dohAny(domain, "TXT"), N.dohAny("_dmarc." + domain, "TXT")]);
      const ans = (r, t) => (r.status === "fulfilled" && r.value.Answer ? r.value.Answer.filter((x) => x.type === N.DNS_TYPES[t]) : []);
      const mxs = ans(mx, "MX"), txts = ans(txt, "TXT").map((x) => x.data.replace(/^"|"$/g, "").replace(/"\s*"/g, ""));
      const spf = txts.find((t) => /^v=spf1/i.test(t)), dmarc = ans(dm, "TXT").map((x) => x.data.replace(/^"|"$/g, "").replace(/"\s*"/g, "")).find((t) => /^v=DMARC1/i.test(t));
      const row = (cls, name, text) => '<tr><td style="width:150px"><span class="tag ' + cls + '">' + name + "</span></td><td>" + esc(text) + "</td></tr>";
      let spfCls = "bad", spfTxt = "SPF-запись не найдена — подделать отправителя проще.";
      if (spf) { const m = spf.match(/([+\-~?])all\s*$/); spfCls = m && (m[1] === "-" || m[1] === "~") ? "ok" : "warn"; spfTxt = spf + (m ? "" : "  (нет завершающего all)"); }
      let dmCls = "bad", dmTxt = "DMARC-запись не найдена.";
      if (dmarc) { const p = (dmarc.match(/p=(\w+)/i) || [])[1]; dmCls = p && /reject|quarantine/i.test(p) ? "ok" : "warn"; dmTxt = dmarc; }
      return '<table class="data-table"><tbody>' +
        row(mxs.length ? "ok" : "warn", "MX", mxs.length ? mxs.map((x) => x.data).join("  |  ") : "MX-записей нет — домен не принимает почту.") +
        row(spfCls, "SPF", spfTxt) + row(dmCls, "DMARC", dmTxt) + "</tbody></table>";
    }
    async function run() {
      const t = N.parseTarget(input.value);
      if (t.type !== "domain") {
        if (t.type === "ip") { out.innerHTML = '<div class="error-box">Для IP-адреса нужен обратный поиск — откройте <a href="/lookup.html?q=' + encodeURIComponent(t.value) + '">проверку IP</a>.</div>'; return; }
        out.innerHTML = '<div class="error-box">Введите доменное имя, например example.com</div>'; return;
      }
      const types = typeBoxes();
      if (!types.length) { out.innerHTML = '<div class="error-box">Отметьте хотя бы один тип записи.</div>'; return; }
      const resolvers = sel.value === "both" ? ["cloudflare", "google"] : [sel.value];
      setBusy(btn, true, true); setQParam(t.value);
      out.innerHTML = '<p class="empty-state"><span class="spinner"></span>Запрашиваем записи…</p>';
      try {
        const jobs = [];
        resolvers.forEach((rv) => types.forEach((tp) => jobs.push(N.doh(t.value, tp, rv).then((d) => ({ rv, tp, d }), (e) => ({ rv, tp, err: e })))));
        const res = await Promise.all(jobs);
        let html = "", anyOk = false;
        types.forEach((tp) => {
          const per = res.filter((x) => x.tp === tp);
          const rows = [];
          per.forEach((x) => {
            if (x.err) { rows.push('<tr><td><span class="tag bad">' + esc(N.RESOLVERS[x.rv].label.split(" ")[0]) + '</span></td><td colspan="3">ошибка запроса: ' + esc(x.err.message) + "</td></tr>"); return; }
            anyOk = true;
            const a = (x.d.Answer || []).filter((r) => r.type === N.DNS_TYPES[tp] || r.type === 5);
            if (!a.length) rows.push('<tr><td><span class="tag">' + esc(N.RESOLVERS[x.rv].label.split(" ")[0]) + '</span></td><td colspan="3" style="color:var(--text-3)">записей нет (' + esc(N.DNS_STATUS[x.d.Status] || x.d.Status) + ")</td></tr>");
            a.forEach((r) => rows.push('<tr><td><span class="tag">' + esc(N.RESOLVERS[x.rv].label.split(" ")[0]) + "</span></td><td>" + esc(N.DNS_NAMES[r.type] || r.type) + "</td><td>" + r.TTL + " c</td><td>" + fmtData(r) + "</td></tr>"));
          });
          let cmp = "";
          if (resolvers.length === 2 && per.every((x) => !x.err)) {
            const s = (x) => (x.d.Answer || []).filter((r) => r.type === N.DNS_TYPES[tp]).map((r) => r.data).sort().join("|");
            cmp = s(per[0]) === s(per[1]) ? '<span class="badge-pill ok">ответы совпадают</span>' : '<span class="badge-pill warn">ответы различаются (норма для CDN и geo-DNS)</span>';
          }
          const ad = per.find((x) => x.d && x.d.AD) ? ' <span class="tag ok">DNSSEC AD</span>' : "";
          html += '<div style="margin-bottom:22px"><div class="card-header-row" style="margin-bottom:6px"><span class="eyebrow">' + esc(tp) + " записи" + ad + "</span>" + cmp + '</div><div class="table-wrap"><table class="data-table"><thead><tr><th>Резолвер</th><th>Тип</th><th>TTL</th><th>Значение</th></tr></thead><tbody>' + rows.join("") + "</tbody></table></div></div>";
        });
        if (!anyOk) { out.innerHTML = '<div class="error-box">DNS-over-HTTPS резолверы недоступны из вашей сети (возможна блокировка cloudflare-dns.com и dns.google).</div>'; return; }
        const ms = res.filter((x) => x.d).map((x) => x.d._ms);
        out.innerHTML = '<div class="card-header-row"><span class="eyebrow">Домен: ' + esc(t.value) + '</span><span class="muted-meta">среднее время ответа DoH: ' + (ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : "—") + " мс</span></div>" + html +
          '<div class="card" style="background:var(--bg-inner);margin-top:6px"><span class="eyebrow">Почтовая диагностика</span><div id="mail-diag" class="table-wrap"><p class="empty-state"><span class="spinner"></span>Проверяем MX, SPF и DMARC…</p></div></div>';
        mailDiag(t.value).then((h) => { const e = $("mail-diag"); if (e) e.innerHTML = h; }).catch(() => { const e = $("mail-diag"); if (e) e.textContent = "Не удалось выполнить проверку."; });
      } catch (e) { out.innerHTML = '<div class="error-box">Ошибка: ' + esc(e.message || e) + "</div>"; }
      finally { setBusy(btn, false); }
    }
    btn.addEventListener("click", run);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    const q = qParam(); if (q) { input.value = q; run(); }
  });

  /* =========================== WHOIS / RDAP =========================== */
  N.page("whois", function () {
    const input = $("tool-input"), btn = $("btn-run"), out = $("whois-out");
    const vcardName = (e) => { try { const f = e.vcardArray[1].find((x) => x[0] === "fn"); return f ? f[3] : ""; } catch (_) { return ""; } };
    const roleOf = (d, role) => ((d.entities || []).find((e) => (e.roles || []).includes(role)) || null);
    const evt = (d, a) => { const e = (d.events || []).find((x) => x.eventAction === a); return e ? e.eventDate : null; };
    async function rdap(kind, q) {
      const urls = ["https://rdap.org/" + kind + "/" + encodeURIComponent(q)];
      if (kind === "domain" && /\.(ru|su|xn--p1ai)$/i.test(q)) urls.push("https://rdap.tcinet.ru/domain/" + encodeURIComponent(q));
      let lastErr;
      for (const u of urls) { try { return await N.fetchJson(u, { headers: { accept: "application/rdap+json, application/json" } }, 14000); } catch (e) { lastErr = e; } }
      throw lastErr || new Error("RDAP недоступен");
    }
    function domainHtml(d) {
      const reg = roleOf(d, "registrar"), created = evt(d, "registration"), exp = evt(d, "expiration"), upd = evt(d, "last changed");
      let age = "";
      if (created) { const days = Math.floor((Date.now() - new Date(created)) / 864e5); if (days >= 0) age = Math.floor(days / 365) + " л. " + Math.floor((days % 365) / 30) + " мес."; }
      let left = ""; if (exp) { const dl = Math.ceil((new Date(exp) - Date.now()) / 864e5); left = dl >= 0 ? "осталось " + dl + " дн." : "истёк " + (-dl) + " дн. назад"; }
      const ns = (d.nameservers || []).map((n) => (n.ldhName || "").toLowerCase()).filter(Boolean);
      const rows = N.kvRows([
        ["Домен", (d.ldhName || "").toLowerCase()], ["Регистратор", reg ? vcardName(reg) : ""],
        ["Дата регистрации", created ? fmtDate(created) + (age ? " (возраст " + age + ")" : "") : ""],
        ["Действует до", exp ? fmtDate(exp) + (left ? " · " + left : "") : ""], ["Обновлено", upd ? fmtDate(upd) : ""],
        ["Статусы", (d.status || []).join(", ")], ["NS-серверы", ns.join(", ")],
        ["DNSSEC", d.secureDNS ? (d.secureDNS.delegationSigned ? "подписан" : "не подписан") : ""],
        ["Handle", d.handle]
      ]);
      return '<div class="table-wrap"><table class="kv-table"><tbody>' + rows + "</tbody></table></div>";
    }
    function ipHtml(d, abuse) {
      const org = (d.entities || []).map(vcardName).filter(Boolean)[0];
      const cidrs = (d.cidr0_cidrs || []).map((c) => (c.v4prefix || c.v6prefix) + "/" + c.length).join(", ");
      const remarks = (d.remarks || []).map((r) => (r.description || []).join(" ")).join(" ").slice(0, 400);
      const rows = N.kvRows([
        ["Сеть (name)", d.name], ["Handle", d.handle], ["Диапазон", d.startAddress && d.endAddress ? d.startAddress + " — " + d.endAddress : ""], ["CIDR", cidrs],
        ["Тип", d.type], ["Страна", d.country], ["Организация", org], ["Родительская сеть", d.parentHandle],
        ["Зарегистрирована", evt(d, "registration") ? fmtDate(evt(d, "registration")) : ""], ["Обновлена", evt(d, "last changed") ? fmtDate(evt(d, "last changed")) : ""],
        ["Abuse-контакт", abuse], ["Примечания", remarks]
      ]);
      return '<div class="table-wrap"><table class="kv-table"><tbody>' + rows + "</tbody></table></div>";
    }
    async function run() {
      const t = N.parseTarget(input.value);
      if (t.type !== "ip" && t.type !== "domain") { out.innerHTML = '<div class="error-box">Введите домен (example.com) или IP-адрес (8.8.8.8).</div>'; return; }
      setBusy(btn, true, true); setQParam(t.value);
      out.innerHTML = '<p class="empty-state"><span class="spinner"></span>Запрашиваем RDAP-реестр…</p>';
      try {
        let html, raw;
        if (t.type === "domain") { raw = await rdap("domain", t.value); html = domainHtml(raw); }
        else {
          if (N.isPrivateIp(t.value)) throw new Error("Это частный или служебный адрес — в реестрах RIR он не описан.");
          raw = await rdap("ip", t.value);
          let abuse = ""; try { const a = await N.fetchJson("https://stat.ripe.net/data/abuse-contact-finder/data.json?resource=" + encodeURIComponent(t.value), {}, 8000); abuse = ((a.data && a.data.abuse_contacts) || []).join(", "); } catch (_) {}
          html = ipHtml(raw, abuse);
        }
        out.innerHTML = '<div class="card-header-row"><span class="eyebrow">' + (t.type === "domain" ? "RDAP · домен" : "RDAP · IP-сеть") + '</span><span class="badge-pill ok">ДАННЫЕ РЕЕСТРА</span></div>' + html +
          '<details class="faq-item" style="margin-top:16px"><summary>Сырой ответ RDAP (JSON)</summary><pre class="pre">' + esc(JSON.stringify(raw, null, 2)) + "</pre></details>" +
          '<p class="hint">Персональные данные владельцев во многих зонах скрыты по GDPR — это нормальное поведение реестров.</p>';
      } catch (e) {
        const ext = t.type === "domain" ? "https://lookup.icann.org/en/lookup?name=" + encodeURIComponent(t.value) : "https://apps.db.ripe.net/db-web-ui/query?searchtext=" + encodeURIComponent(t.value);
        out.innerHTML = '<div class="error-box">Реестр не ответил из браузера: ' + esc(e.message || e) + '. У части зон (в том числе некоторых национальных) нет открытого RDAP или он не разрешает запросы со сторонних сайтов. Проверьте вручную: <a href="' + esc(ext) + '" target="_blank" rel="noopener noreferrer">' + (t.type === "domain" ? "ICANN Lookup" : "RIPE Database") + "</a>.</div>";
      } finally { setBusy(btn, false); }
    }
    btn.addEventListener("click", run);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    const q = qParam(); if (q) { input.value = q; run(); }
  });
})(window);
/* NETIP.ICU — страницы: скорость, утечки, отпечаток, доступность, подсети, IPv6. */
(function (w) {
  "use strict";
  const N = w.NETIP, $ = N.$, esc = N.esc, sleep = N.sleep;
  const qParam = () => new URLSearchParams(location.search).get("q") || "";
  const set = (id, v, html) => { const e = $(id); if (e) { if (html) e.innerHTML = v; else e.textContent = v; } };

  /* =========================== СКОРОСТЬ =========================== */
  N.page("speed", function () {
    const CF = "https://speed.cloudflare.com";
    const btn = $("btn-run"), arc = document.querySelector(".gauge-arc");
    const ARC_LEN = 377;
    let running = false, aborters = [];
    const setGauge = (mbps) => { if (arc) { const pct = Math.min(1, Math.log10(1 + Math.max(0, mbps)) / Math.log10(1001)); arc.style.strokeDasharray = (pct * ARC_LEN).toFixed(1) + " 400"; } set("gauge-value", mbps >= 100 ? mbps.toFixed(0) : mbps.toFixed(1)); };
    const phase = (t) => set("gauge-phase", t);
    const bar = (p) => { const b = $("speed-bar"); if (b) b.style.width = p + "%"; };

    async function latency(n) {
      const t = [];
      for (let i = 0; i < n; i++) {
        const t0 = performance.now();
        try { const r = await fetch(CF + "/__down?bytes=0&r=" + Date.now() + i, { cache: "no-store", credentials: "omit" }); await r.arrayBuffer(); t.push(performance.now() - t0); } catch (_) {}
        bar(5 + (i / n) * 15);
      }
      if (t.length > 3) t.shift();
      if (!t.length) throw new Error("speed.cloudflare.com недоступен");
      const avg = t.reduce((a, b) => a + b, 0) / t.length;
      const jitter = t.length > 1 ? t.slice(1).reduce((s, v, i) => s + Math.abs(v - t[i]), 0) / (t.length - 1) : 0;
      return { avg, min: Math.min(...t), jitter, loss: 0 };
    }
    /* Общий измеритель: samples [t, bytes] → Мбит/с после прогрева */
    function calc(samples, warm) {
      const end = samples[samples.length - 1];
      let start = samples.find((s) => s[0] >= warm) || samples[0];
      const dt = (end[0] - start[0]) / 1000;
      return dt > 0.3 ? ((end[1] - start[1]) * 8) / 1e6 / dt : 0;
    }
    function sampler(getBytes, duration, onTick, progressFrom, progressTo) {
      return new Promise((resolve) => {
        const t0 = performance.now(), samples = [[0, 0]];
        const iv = setInterval(() => {
          const t = performance.now() - t0; samples.push([t, getBytes()]);
          const recent = samples.filter((s) => s[0] >= t - 1200), a = recent[0], b = recent[recent.length - 1];
          const inst = b[0] > a[0] ? ((b[1] - a[1]) * 8) / 1e6 / ((b[0] - a[0]) / 1000) : 0;
          onTick(inst); bar(progressFrom + Math.min(1, t / duration) * (progressTo - progressFrom));
          if (t >= duration) { clearInterval(iv); resolve(samples); }
        }, 200);
      });
    }
    async function download(duration) {
      let bytes = 0; const ac = new AbortController(); aborters.push(ac);
      const worker = async () => {
        while (!ac.signal.aborted) {
          try {
            const r = await fetch(CF + "/__down?bytes=25000000&r=" + Math.random(), { cache: "no-store", credentials: "omit", signal: ac.signal });
            if (!r.body) { bytes += (await r.arrayBuffer()).byteLength; continue; }
            const rd = r.body.getReader();
            for (;;) { const { done, value } = await rd.read(); if (done) break; bytes += value.byteLength; }
          } catch (_) { if (ac.signal.aborted) return; await sleep(200); }
        }
      };
      const ws = [worker(), worker(), worker(), worker()];
      const samples = await sampler(() => bytes, duration, setGauge, 22, 60);
      ac.abort(); await Promise.allSettled(ws);
      if (!bytes) throw new Error("загрузка не началась");
      return calc(samples, 1500);
    }
    async function upload(duration) {
      let sent = 0, stop = false; const xhrs = [];
      const chunk = new Uint8Array(65536); for (let i = 0; i < 65536; i += 65536) crypto.getRandomValues(chunk);
      const blob = new Blob(Array.from({ length: 80 }, () => chunk)); // ~5 МБ
      const worker = async () => {
        while (!stop) {
          await new Promise((res) => {
            const x = new XMLHttpRequest(); xhrs.push(x); let last = 0;
            x.open("POST", CF + "/__up?r=" + Math.random());
            x.upload.onprogress = (e) => { sent += e.loaded - last; last = e.loaded; };
            x.onload = () => { sent += blob.size - last; last = blob.size; res(); };
            x.onerror = x.onabort = x.ontimeout = () => res();
            x.timeout = 15000; x.send(blob);
          });
        }
      };
      const ws = [worker(), worker(), worker()];
      const samples = await sampler(() => sent, duration, setGauge, 62, 98);
      stop = true; xhrs.forEach((x) => { try { x.abort(); } catch (_) {} }); await Promise.allSettled(ws);
      if (!sent) throw new Error("отправка не началась");
      return calc(samples, 1500);
    }
    function verdict(dl, ul, ping) {
      const items = [
        ["Видео 4K", dl >= 25], ["Видео Full HD", dl >= 8], ["Видеозвонки HD", dl >= 3 && ul >= 3], ["Онлайн-игры", ping <= 60 && dl >= 5], ["Работа с облаком", dl >= 20 && ul >= 10]
      ];
      return items.map(([n, ok]) => '<li><span class="status-led ' + (ok ? "" : "warn") + '"></span><span>' + n + ": " + (ok ? "комфортно" : "может не хватать") + "</span></li>").join("");
    }
    async function run() {
      if (running) return; running = true; btn.disabled = true; btn.textContent = "Идёт тест…";
      ["speed-ping", "speed-jitter", "speed-dl", "speed-ul"].forEach((id) => set(id, "—"));
      set("speed-verdict", "", true); setGauge(0); bar(2);
      try {
        phase("Задержка…"); const lat = await latency(10);
        set("speed-ping", Math.round(lat.avg)); set("speed-jitter", lat.jitter.toFixed(1));
        phase("Скачивание…"); const dl = await download(8000); set("speed-dl", dl.toFixed(1)); setGauge(dl);
        phase("Отдача…"); setGauge(0); const ul = await upload(7000); set("speed-ul", ul.toFixed(1)); setGauge(ul);
        bar(100); phase("Тест завершён"); set("speed-verdict", verdict(dl, ul, lat.avg), true);
        try { const tr = await N.cfTrace(); set("speed-server", "Cloudflare, узел " + (tr.colo || "?") + " · ваш IP " + (tr.ip || "?") + (tr.http ? " · " + tr.http : ""));
        } catch (_) {}
      } catch (e) {
        phase("Ошибка"); set("speed-verdict", '<li class="error-box">Тест не выполнен: ' + esc(e.message) + ". Возможно, speed.cloudflare.com заблокирован в вашей сети или расширением.</li>", true);
      } finally { running = false; btn.disabled = false; btn.textContent = "⚡ Запустить заново"; }
    }
    btn.addEventListener("click", run);
  });

  /* =========================== УТЕЧКИ =========================== */
  N.page("leaks", function () {
    const btn = $("btn-run");
    async function dnsLeak() {
      const out = $("dns-out"); out.innerHTML = '<p class="empty-state"><span class="spinner"></span>Запрашиваем уникальные поддомены…</p>';
      try {
        const id = (await N.fetchText("https://bash.ws/id", {}, 8000)).trim();
        if (!/^[a-z0-9]{6,}$/i.test(id)) throw new Error("неожиданный ответ сервиса");
        const jobs = [];
        for (let i = 1; i <= 8; i++) jobs.push(fetch("https://" + i + "." + id + ".bash.ws/", { mode: "no-cors", cache: "no-store", credentials: "omit" }).catch(() => {}));
        await Promise.allSettled(jobs); await sleep(1200);
        const list = await N.fetchJson("https://bash.ws/dnsleak/test/" + id + "?json", {}, 10000);
        const dns = (list || []).filter((x) => x.type === "dns");
        if (!dns.length) throw new Error("сервис не увидел DNS-запросов");
        const rows = dns.map((x) => "<tr><td>" + esc(x.ip) + "</td><td>" + esc([x.country_name, x.asn].filter(Boolean).join(" · ")) + "</td></tr>").join("");
        const orgs = new Set(dns.map((x) => x.asn || x.ip));
        out.innerHTML = '<div class="verdict ' + (orgs.size > 1 ? "warn" : "ok") + '"><span class="verdict-icon">' + (orgs.size > 1 ? "⚠️" : "✅") + '</span><div><div class="verdict-title">Обнаружено DNS-серверов: ' + dns.length + '</div><div class="verdict-sub">Сравните их владельцев с вашим провайдером или VPN. Если вы включили VPN, а здесь виден DNS обычного провайдера — это утечка.</div></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>IP DNS-сервера</th><th>Страна · сеть</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
      } catch (e) {
        out.innerHTML = '<div class="error-box">Тест DNS-утечек не выполнен: ' + esc(e.message || e) + '. Он зависит от внешнего сервиса bash.ws; если он недоступен в вашей сети, проверьте DNS вручную на <a href="https://browserleaks.com/dns" target="_blank" rel="noopener noreferrer">browserleaks.com/dns</a>.</div>';
      }
    }
    async function run() {
      btn.disabled = true; btn.textContent = "Проверяем…";
      set("rtc-out", '<p class="empty-state"><span class="spinner"></span>Собираем ICE-кандидаты…</p>', true);
      set("main-ip", "…");
      const [rtc, ipRes] = await Promise.all([N.collectWebRtc(4500), N.getPrimaryIp().catch(() => null)]);
      set("main-ip", ipRes || "не определён");
      let cls = "ok", icon = "✅", title = "Утечек WebRTC не обнаружено", sub = "";
      if (!rtc.supported) { title = "WebRTC отключён или недоступен"; sub = "Браузер не предоставляет WebRTC — утечка через него невозможна."; }
      else {
        const foreign = rtc.publicIps.filter((ip) => ip !== ipRes);
        if (foreign.length) { cls = "bad"; icon = "🚨"; title = "WebRTC раскрывает другой публичный IP"; sub = "Адреса: " + foreign.join(", ") + ". Сайты могут увидеть их в обход VPN или прокси."; }
        else if (rtc.localIps.length) { cls = "warn"; icon = "⚠️"; title = "Виден локальный адрес устройства"; sub = "Публичные адреса совпадают с вашим IP, но браузер раскрывает адрес в локальной сети: " + rtc.localIps.join(", ") + "."; }
        else sub = rtc.mdns.length ? "Локальные адреса скрыты mDNS-именами — это штатная защита современных браузеров." : "Кандидаты получены, посторонних публичных адресов нет.";
      }
      const rows = rtc.candidates.length ? rtc.candidates.map((c) => '<tr><td><span class="tag ' + (c.kind === "public" ? (c.address === ipRes ? "ok" : "bad") : "warn") + '">' + (c.kind === "public" ? "публичный" : c.kind === "mdns" ? "mDNS" : "локальный") + "</span></td><td>" + esc(c.address) + "</td><td>" + esc(c.type) + "</td><td>" + esc(c.protocol) + "</td></tr>").join("") : '<tr><td colspan="4" class="empty-state">ICE-кандидаты не получены (WebRTC заблокирован расширением или настройками).</td></tr>';
      set("rtc-out", '<div class="verdict ' + cls + '"><span class="verdict-icon">' + icon + '</span><div><div class="verdict-title">' + esc(title) + '</div><div class="verdict-sub">' + esc(sub) + '</div></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Вид</th><th>Адрес</th><th>Тип ICE</th><th>Протокол</th></tr></thead><tbody>' + rows + "</tbody></table></div>", true);
      await dnsLeak();
      btn.disabled = false; btn.textContent = "🔄 Проверить заново";
    }
    btn.addEventListener("click", run);
    run();
  });

  /* =========================== ОТПЕЧАТОК =========================== */
  N.page("fingerprint", function () {
    const sha = async (s) => { try { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); } catch (_) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return "weak" + (h >>> 0).toString(16); } };
    function canvasHash() {
      try {
        const c = document.createElement("canvas"); c.width = 240; c.height = 60; const x = c.getContext("2d");
        x.textBaseline = "top"; x.font = "16px Arial"; x.fillStyle = "#f60"; x.fillRect(100, 1, 60, 30); x.fillStyle = "#069"; x.fillText("NETIP.ICU ☃ Привет 1.2.3", 2, 15);
        x.fillStyle = "rgba(102,204,0,.7)"; x.font = "18px Times New Roman"; x.fillText("fingerprint ✓", 4, 35);
        x.globalCompositeOperation = "multiply"; x.fillStyle = "rgb(255,0,255)"; x.beginPath(); x.arc(50, 30, 20, 0, 6.28, true); x.fill();
        return sha(c.toDataURL());
      } catch (_) { return Promise.resolve("недоступно"); }
    }
    function webgl() {
      try {
        const c = document.createElement("canvas"), g = c.getContext("webgl") || c.getContext("experimental-webgl");
        if (!g) return { vendor: "WebGL недоступен", renderer: "—", max: "—" };
        const e = g.getExtension("WEBGL_debug_renderer_info");
        return { vendor: e ? g.getParameter(e.UNMASKED_VENDOR_WEBGL) : g.getParameter(g.VENDOR), renderer: e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER), max: g.getParameter(g.MAX_TEXTURE_SIZE) };
      } catch (_) { return { vendor: "ошибка", renderer: "—", max: "—" }; }
    }
    async function audioHash() {
      try {
        const AC = w.OfflineAudioContext || w.webkitOfflineAudioContext; if (!AC) return "недоступно";
        const ctx = new AC(1, 44100, 44100), o = ctx.createOscillator(), comp = ctx.createDynamicsCompressor();
        o.type = "triangle"; o.frequency.value = 10000; [["threshold", -50], ["knee", 40], ["ratio", 12], ["attack", 0], ["release", .25]].forEach(([k, v]) => { if (comp[k]) comp[k].value = v; });
        o.connect(comp); comp.connect(ctx.destination); o.start(0);
        const buf = await Promise.race([ctx.startRendering(), sleep(2500).then(() => null)]); if (!buf) return "таймаут";
        const d = buf.getChannelData(0); let s = 0; for (let i = 4500; i < 5000; i++) s += Math.abs(d[i]);
        return sha(String(s));
      } catch (_) { return "недоступно"; }
    }
    function fonts() {
      const list = ["Arial", "Calibri", "Cambria", "Comic Sans MS", "Consolas", "Courier New", "Georgia", "Helvetica", "Impact", "Lucida Console", "Microsoft Sans Serif", "Palatino Linotype", "Segoe UI", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana", "Roboto", "Open Sans", "Ubuntu", "Cantarell", "DejaVu Sans", "Liberation Sans", "Noto Sans", "San Francisco", "Menlo", "Monaco", "Futura", "Gill Sans", "Optima", "Baskerville", "Didot", "PT Sans", "Fira Code", "Source Code Pro", "Wingdings", "Symbol", "Arial Narrow", "Century Gothic", "Franklin Gothic Medium"];
      const base = ["monospace", "serif", "sans-serif"], span = document.createElement("span");
      span.style.cssText = "position:absolute;left:-9999px;top:-9999px;font-size:72px;visibility:hidden"; span.textContent = "mmmmmmmmmlliWWQ@#";
      document.body.appendChild(span);
      const bw = {}; base.forEach((b) => { span.style.fontFamily = b; bw[b] = span.offsetWidth; });
      const found = list.filter((f) => base.some((b) => { span.style.fontFamily = '"' + f + '",' + b; return span.offsetWidth !== bw[b]; }));
      span.remove(); return found;
    }
    async function collect() {
      const nav = navigator, scr = w.screen, conn = nav.connection || {};
      let ch = {}; try { if (nav.userAgentData) ch = await nav.userAgentData.getHighEntropyValues(["platform", "platformVersion", "architecture", "bitness", "model", "uaFullVersion"]); } catch (_) {}
      const [cv, au] = await Promise.all([canvasHash(), audioHash()]); const gl = webgl(), fl = fonts();
      const tz = Intl.DateTimeFormat().resolvedOptions();
      const H = "high", M = "medium", L = "low";
      return [
        ["Браузер", "User-Agent", nav.userAgent, M],
        ["Браузер", "Платформа (UA-CH)", nav.userAgentData ? [ch.platform, ch.platformVersion, ch.architecture, ch.bitness && ch.bitness + "-bit"].filter(Boolean).join(" ") || nav.userAgentData.platform : "Client Hints не поддерживаются", M],
        ["Браузер", "Языки", (nav.languages || [nav.language]).join(", "), M],
        ["Браузер", "Cookies включены", nav.cookieEnabled ? "да" : "нет", L],
        ["Браузер", "Do Not Track / GPC", "DNT: " + (nav.doNotTrack || w.doNotTrack || "не задан") + " · GPC: " + (nav.globalPrivacyControl === undefined ? "не поддерживается" : nav.globalPrivacyControl), L],
        ["Браузер", "Встроенный PDF-просмотр", nav.pdfViewerEnabled === undefined ? "н/д" : nav.pdfViewerEnabled ? "да" : "нет", L],
        ["Экран", "Разрешение экрана", scr.width + " × " + scr.height + " (доступно " + scr.availWidth + " × " + scr.availHeight + ")", M],
        ["Экран", "Окно браузера", w.innerWidth + " × " + w.innerHeight, M],
        ["Экран", "Плотность пикселей / глубина цвета", (w.devicePixelRatio || 1) + "x · " + scr.colorDepth + "-bit", M],
        ["Экран", "Сенсорные точки", String(nav.maxTouchPoints || 0), L],
        ["Экран", "Тема / анимации", (w.matchMedia("(prefers-color-scheme: dark)").matches ? "тёмная" : "светлая") + " · " + (w.matchMedia("(prefers-reduced-motion: reduce)").matches ? "без анимаций" : "обычные"), L],
        ["Устройство", "Потоки CPU", String(nav.hardwareConcurrency || "скрыто"), M],
        ["Устройство", "Память (RAM)", nav.deviceMemory ? "≥ " + nav.deviceMemory + " GB" : "скрыта браузером", L],
        ["Устройство", "GPU (WebGL)", gl.vendor + " / " + gl.renderer, H],
        ["Устройство", "Макс. текстура WebGL", String(gl.max), L],
        ["Устройство", "Сеть (Network Information)", conn.effectiveType ? conn.effectiveType + ", ~" + conn.downlink + " Мбит/с, RTT " + conn.rtt + " мс" : "не поддерживается", L],
        ["Время", "Часовой пояс", tz.timeZone + " (UTC" + (-new Date().getTimezoneOffset() >= 0 ? "+" : "-") + Math.abs(new Date().getTimezoneOffset() / 60) + ")", M],
        ["Время", "Локаль форматов", tz.locale + " · " + new Intl.NumberFormat().format(1234567.89), M],
        ["Хеши", "Canvas", cv, H], ["Хеши", "Аудио (AudioContext)", au, H],
        ["Хеши", "Шрифты (найдено " + fl.length + " из 40)", fl.join(", ") || "не найдено", H]
      ];
    }
    async function run() {
      const btn = $("btn-run"); btn.disabled = true; btn.textContent = "Собираем…";
      set("fp-body", '<tr><td colspan="3" class="empty-state"><span class="spinner"></span>Собираем сигналы…</td></tr>', true);
      const rows = await collect();
      const stable = rows.filter((r) => r[3] !== "low").map((r) => r[1] + "=" + r[2]).join("|");
      const hash = await sha(stable);
      set("fp-hash", hash.slice(0, 32)); $("btn-copy-hash").setAttribute("data-copy", hash);
      const hi = rows.filter((r) => r[3] === "high").length, md = rows.filter((r) => r[3] === "medium").length;
      set("fp-signals", rows.length + " сигналов · " + hi + " сильных"); set("fp-level", hi >= 4 ? "ВЫСОКАЯ" : "СРЕДНЯЯ"); 
      const lbl = { high: ["bad", "сильный"], medium: ["warn", "средний"], low: ["ok", "слабый"] };
      let cur = "";
      set("fp-body", rows.map((r) => { const head = r[0] !== cur ? ((cur = r[0]), '<tr><th colspan="3" style="color:var(--accent);padding-top:18px">' + esc(r[0]) + "</th></tr>") : ""; return head + "<tr><th>" + esc(r[1]) + "</th><td>" + esc(r[2]) + '</td><td><span class="tag ' + lbl[r[3]][0] + '">' + lbl[r[3]][1] + "</span></td></tr>"; }).join(""), true);
      btn.disabled = false; btn.textContent = "🔄 Пересобрать отпечаток";
    }
    $("btn-run").addEventListener("click", run); run();
  });

  /* =========================== ДОСТУПНОСТЬ САЙТОВ =========================== */
  N.page("sites", function () {
    const SITES = [
      ["VK", "vk.com", "https://vk.com/robots.txt"], ["YouTube", "youtube.com", "https://www.youtube.com/robots.txt"], ["Telegram", "telegram.org", "https://telegram.org/robots.txt"],
      ["Яндекс", "yandex.ru", "https://yandex.ru/robots.txt"], ["Google", "google.com", "https://www.google.com/robots.txt"], ["WhatsApp", "whatsapp.com", "https://www.whatsapp.com/robots.txt"],
      ["Instagram", "instagram.com", "https://www.instagram.com/robots.txt"], ["Facebook", "facebook.com", "https://www.facebook.com/robots.txt"], ["X (Twitter)", "x.com", "https://x.com/robots.txt"],
      ["Discord", "discord.com", "https://discord.com/robots.txt"], ["GitHub", "github.com", "https://github.com/robots.txt"], ["ChatGPT", "chatgpt.com", "https://chatgpt.com/robots.txt"],
      ["Википедия", "wikipedia.org", "https://ru.wikipedia.org/robots.txt"], ["Cloudflare", "cloudflare.com", "https://www.cloudflare.com/robots.txt"], ["Mail.ru", "mail.ru", "https://mail.ru/robots.txt"], ["Госуслуги", "gosuslugi.ru", "https://www.gosuslugi.ru/robots.txt"]
    ];
    const grid = $("site-grid");
    grid.innerHTML = SITES.map((s, i) => '<div class="site-tile" id="st-' + i + '"><span class="status-led idle"></span><div><div class="site-name">' + esc(s[0]) + '</div><div class="site-host">' + esc(s[1]) + '</div></div><span class="site-ms">—</span></div>').join("");
    async function probe(url, timeout) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout || 8000), t0 = performance.now();
      try { await fetch(url + (url.includes("?") ? "&" : "?") + "_=" + Date.now(), { mode: "no-cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: ac.signal }); return { ok: true, ms: Math.round(performance.now() - t0) }; }
      catch (e) { return { ok: false, timeout: e.name === "AbortError" }; } finally { clearTimeout(t); }
    }
    async function best(url) { const a = await probe(url); if (!a.ok) return a; const b = await probe(url); return b.ok ? { ok: true, ms: Math.min(a.ms, b.ms) } : a; }
    async function runAll() {
      const btn = $("btn-run"); btn.disabled = true; btn.textContent = "Проверяем…";
      const res = new Array(SITES.length); let next = 0, done = 0;
      const worker = async () => {
        while (next < SITES.length) {
          const i = next++, tile = $("st-" + i); tile.querySelector(".status-led").className = "status-led warn pulse";
          const r = await best(SITES[i][2]); res[i] = r; done++;
          tile.querySelector(".status-led").className = "status-led " + (r.ok ? "" : "bad");
          tile.querySelector(".site-ms").textContent = r.ok ? r.ms + " мс" : r.timeout ? "таймаут" : "недоступен";
          set("sites-progress", done + " / " + SITES.length);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
      const ok = res.filter((r) => r && r.ok), avg = ok.length ? Math.round(ok.reduce((s, r) => s + r.ms, 0) / ok.length) : null;
      set("sites-ok", ok.length + " из " + SITES.length); set("sites-avg", avg == null ? "—" : avg + " мс");
      btn.disabled = false; btn.textContent = "🔄 Проверить заново";
    }
    $("btn-run").addEventListener("click", runAll);
    const custom = $("tool-input"), cbtn = $("btn-custom"), cout = $("custom-out");
    cbtn.addEventListener("click", async () => {
      const t = N.parseTarget(custom.value);
      if (t.type !== "domain") { cout.innerHTML = '<div class="error-box">Введите домен, например example.com</div>'; return; }
      cbtn.disabled = true; cout.innerHTML = '<p class="empty-state"><span class="spinner"></span>Проверяем ' + esc(t.value) + "…</p>";
      const [r, dns] = await Promise.all([best("https://" + t.value + "/"), N.resolveHost(t.value).catch(() => null)]);
      const ips = dns ? dns.v4.concat(dns.v6) : [];
      cout.innerHTML = '<table class="kv-table"><tbody>' + N.kvRows([["Домен", t.value], ["DNS", ips.length ? ips.join(", ") : dns && dns.status === 3 ? "NXDOMAIN — домена не существует" : "адресов не найдено"], ["HTTPS из вашей сети", r.ok ? "отвечает, " + r.ms + " мс" : r.timeout ? "таймаут (8 с)" : "соединение не установлено"]]) + "</tbody></table>" +
        '<p class="hint">«Не установлено» означает сбой DNS, TLS или блокировку на пути. Страница может быть недоступна и по причине расширений браузера или firewall.</p>';
      cbtn.disabled = false;
    });
    custom.addEventListener("keydown", (e) => { if (e.key === "Enter") cbtn.click(); });
    runAll();
  });

  /* =========================== КАЛЬКУЛЯТОР ПОДСЕТЕЙ =========================== */
  N.page("subnet", function () {
    const input = $("tool-input"), btn = $("btn-run"), out = $("subnet-out");
    const ip4 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
    const toInt = (s) => s.split(".").reduce((a, o) => ((a << 8) | Number(o)) >>> 0, 0);
    const maskOf = (p) => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);
    const bin = (n) => ip4(n).split(".").map((o) => Number(o).toString(2).padStart(8, "0")).join(".");
    function type4(n) {
      const [a, b] = ip4(n).split(".").map(Number);
      if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return "Частная (RFC 1918)";
      if (a === 127) return "Loopback"; if (a === 169 && b === 254) return "Link-local (APIPA)"; if (a === 100 && b >= 64 && b <= 127) return "CGNAT (RFC 6598)";
      if (a >= 224 && a <= 239) return "Multicast"; if (a >= 240) return "Зарезервирован"; if (a === 0) return "«Эта сеть»"; return "Публичная";
    }
    const cls4 = (a) => (a < 128 ? "A" : a < 192 ? "B" : a < 224 ? "C" : a < 240 ? "D (multicast)" : "E (резерв)");
    function parse(raw) {
      let s = raw.trim().replace(/\s+/g, " ");
      let m = s.match(/^(\S+)\s*\/\s*(\d{1,3})$/);
      if (m) return { ip: m[1], p: Number(m[2]) };
      m = s.match(/^(\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
      if (m && N.isIPv4(m[2])) { const mk = toInt(m[2]); const bits = mk.toString(2).padStart(32, "0"); if (!/^1*0*$/.test(bits)) return { err: "Маска должна быть непрерывной (например 255.255.255.0)" }; return { ip: m[1], p: bits.indexOf("0") < 0 ? 32 : bits.indexOf("0") }; }
      if (N.isIP(s)) return { ip: s, p: s.includes(":") ? 64 : 24, implied: true };
      return { err: "Формат: 192.168.1.10/24, 192.168.1.10 255.255.255.0 или 2001:db8::/32" };
    }
    function calc4(ip, p) {
      const n = toInt(ip), mk = maskOf(p), net = (n & mk) >>> 0, wc = (~mk) >>> 0, bc = (net | wc) >>> 0, total = 2 ** (32 - p);
      const usable = p >= 31 ? (p === 32 ? 1 : 2) : total - 2;
      const first = p >= 31 ? net : net + 1, last = p >= 31 ? bc : bc - 1;
      return { rows: [["Адрес", ip], ["CIDR", ip4(net) + "/" + p], ["Маска подсети", ip4(mk)], ["Обратная маска (wildcard)", ip4(wc)], ["Адрес сети", ip4(net)], ["Broadcast", p >= 31 ? "нет (/31 и /32)" : ip4(bc)],
        ["Первый хост", ip4(first)], ["Последний хост", ip4(last)], ["Всего адресов", total.toLocaleString("ru-RU")], ["Доступных хостов", usable.toLocaleString("ru-RU")],
        ["Класс / тип", cls4(Number(ip.split(".")[0])) + " · " + type4(n)], ["Адрес (бинарно)", bin(n)], ["Маска (бинарно)", bin(mk)]], net, p, v: 4 };
    }
    function type6(v) {
      if (v === 0n) return "Неопределённый (::)"; if (v === 1n) return "Loopback (::1)"; const top = Number(v >> 112n);
      if ((v >> 118n) === 0x3fan) return "Link-local (fe80::/10)"; if ((top & 0xfe00) === 0xfc00) return "Unique local (fc00::/7)"; if ((top & 0xff00) === 0xff00) return "Multicast (ff00::/8)";
      if ((v >> 96n) === 0x20010db8n) return "Документация (2001:db8::/32)"; if ((top & 0xe000) === 0x2000) return "Глобальный unicast (2000::/3)"; return "Прочее / зарезервировано";
    }
    function calc6(ip, p) {
      const v = N.parseV6(ip), ALL = (1n << 128n) - 1n, host = p === 128 ? 0n : (1n << BigInt(128 - p)) - 1n, net = v & (ALL ^ host), last = net | host;
      return { rows: [["Адрес", N.formatV6(v)], ["CIDR", N.formatV6(net) + "/" + p], ["Первый адрес", N.formatV6(net)], ["Последний адрес", N.formatV6(last)], ["Всего адресов", (1n << BigInt(128 - p)).toLocaleString("en-US").replace(/,/g, " ")], ["Тип", type6(v)], ["Подсетей /64 в блоке", p <= 64 ? (1n << BigInt(64 - p)).toLocaleString("en-US").replace(/,/g, " ") : "меньше одной /64"]], net, p, v: 6 };
    }
    function split4(net, p, np) {
      const count = 2 ** (np - p), shown = Math.min(count, 64), size = 2 ** (32 - np), rows = [];
      for (let i = 0; i < shown; i++) { const a = (net + i * size) >>> 0, b = (a + size - 1) >>> 0; rows.push("<tr><td>" + ip4(a) + "/" + np + "</td><td>" + ip4(a) + " — " + ip4(b) + "</td><td>" + (np >= 31 ? (np === 32 ? 1 : 2) : size - 2).toLocaleString("ru-RU") + "</td></tr>"); }
      return '<div class="table-wrap"><table class="data-table"><thead><tr><th>Подсеть</th><th>Диапазон</th><th>Хостов</th></tr></thead><tbody>' + rows.join("") + "</tbody></table></div>" + (count > shown ? '<p class="hint">Показаны первые ' + shown + " из " + count.toLocaleString("ru-RU") + " подсетей.</p>" : "");
    }
    function run() {
      const q = parse(input.value);
      if (q.err) { out.innerHTML = '<div class="error-box">' + esc(q.err) + "</div>"; return; }
      const v6 = q.ip.includes(":");
      if (v6 ? !N.isIPv6(q.ip) || q.p > 128 : !N.isIPv4(q.ip) || q.p > 32) { out.innerHTML = '<div class="error-box">Некорректный адрес или длина префикса.</div>'; return; }
      const r = v6 ? calc6(q.ip, q.p) : calc4(q.ip, q.p);
      let html = '<div class="table-wrap"><table class="kv-table"><tbody>' + N.kvRows(r.rows) + "</tbody></table></div>";
      if (!v6 && q.p < 32) {
        const opts = []; for (let i = q.p + 1; i <= Math.min(q.p + 6, 32); i++) opts.push('<option value="' + i + '">/' + i + " — " + 2 ** (i - q.p) + " подсетей</option>");
        html += '<div style="margin-top:20px"><span class="eyebrow">Разбить на подсети</span><div class="tool-input-row" style="margin-top:10px"><select id="split-sel" class="input-dark" aria-label="Новый префикс">' + opts.join("") + '</select></div><div id="split-out"></div></div>';
      }
      out.innerHTML = html;
      const sel = $("split-sel"); if (sel) { const f = () => set("split-out", split4(r.net, r.p, Number(sel.value)), true); sel.addEventListener("change", f); f(); }
      try { const u = new URL(location.href); u.searchParams.set("q", input.value.trim()); history.replaceState(null, "", u); } catch (_) {}
    }
    /* Проверка вхождения */
    const chk = $("btn-check");
    chk.addEventListener("click", () => {
      const a = $("chk-ip").value.trim(), c = parse($("chk-net").value), o = $("chk-out");
      if (!N.isIP(a) || c.err) { o.innerHTML = '<div class="error-box">Введите IP и сеть в формате CIDR.</div>'; return; }
      let inside = false;
      try {
        if (a.includes(":") !== c.ip.includes(":")) throw 0;
        if (a.includes(":")) { const ALL = (1n << 128n) - 1n, host = (1n << BigInt(128 - c.p)) - 1n; inside = (N.parseV6(a) & (ALL ^ host)) === (N.parseV6(c.ip) & (ALL ^ host)); }
        else { const mk = maskOf(c.p); inside = (toInt(a) & mk) >>> 0 === (toInt(c.ip) & mk) >>> 0; }
        o.innerHTML = '<div class="verdict ' + (inside ? "ok" : "warn") + '"><span class="verdict-icon">' + (inside ? "✅" : "❌") + '</span><div><div class="verdict-title">' + esc(a) + (inside ? " входит в " : " не входит в ") + esc(c.ip + "/" + c.p) + "</div></div></div>";
      } catch (_) { o.innerHTML = '<div class="error-box">Адрес и сеть должны быть одной версии (IPv4 или IPv6).</div>'; }
    });
    btn.addEventListener("click", run);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    const q = qParam(); if (q) { input.value = q; run(); }
  });

  /* =========================== IPv6 =========================== */
  N.page("ipv6", function () {
    async function run() {
      const btn = $("btn-run"); btn.disabled = true; btn.textContent = "Проверяем…";
      ["v4-ip", "v6-ip", "pref-ip"].forEach((id) => set(id, "проверяем…"));
      const [v4, v6, pref] = await Promise.all([N.getIpByFamily(4), N.getIpByFamily(6), N.getPrimaryIp().catch(() => null)]);
      set("v4-ip", v4 || "не обнаружен"); set("v6-ip", v6 || "не обнаружен"); set("pref-ip", pref ? pref + (pref.includes(":") ? " (IPv6)" : " (IPv4)") : "—");
      let cls = "ok", icon = "✅", title, sub;
      if (v4 && v6) { title = "Двойной стек (IPv4 + IPv6)"; sub = "Оба протокола работают. Для сервисов, которые поддерживают IPv6, браузер выберет его автоматически."; }
      else if (v6) { title = "Только IPv6"; sub = "Работает IPv6 без публичного IPv4 — часто это сеть с NAT64. Старые IPv4-only сайты открываются через шлюз."; }
      else if (v4) { cls = "warn"; icon = "⚠️"; title = "Только IPv4"; sub = "IPv6 не обнаружен: провайдер его не выдаёт, он выключен на роутере или заблокирован VPN."; }
      else { cls = "bad"; icon = "🚨"; title = "Ни один адрес не определён"; sub = "Сервисы определения IP недоступны из вашей сети."; }
      set("v6-verdict", '<div class="verdict ' + cls + '"><span class="verdict-icon">' + icon + '</span><div><div class="verdict-title">' + title + '</div><div class="verdict-sub">' + sub + "</div></div></div>", true);
      const rows = [];
      for (const [label, ip] of [["IPv4", v4], ["IPv6", v6]]) {
        if (!ip) { rows.push("<tr><th>" + label + "</th><td>—</td><td>—</td><td>—</td></tr>"); continue; }
        const [g, b] = await Promise.allSettled([N.geoLookup(ip), N.bgpLookup(ip)]);
        const gg = g.status === "fulfilled" ? g.value : {}, bb = b.status === "fulfilled" ? b.value : {};
        rows.push("<tr><th>" + label + "</th><td>" + esc(ip) + "</td><td>" + N.flagImg(gg.cc) + esc([gg.city, gg.country].filter(Boolean).join(", ") || "—") + "</td><td>" + esc((bb.asn || gg.asn || "—") + (bb.holder ? " · " + bb.holder : "")) + "</td></tr>");
      }
      set("v6-table", rows.join(""), true);
      btn.disabled = false; btn.textContent = "🔄 Проверить заново";
    }
    $("btn-run").addEventListener("click", run); run();
  });
})(window);
