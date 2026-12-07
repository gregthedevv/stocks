/* Montrabot site script. Shared by index.html (home) and markets.html.
   Each part starts only when its markup is on the page. Token data comes from Montra, the token market on Elysium. */
(function(){
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MONTRA = 'https://api.montramarkets.xyz';
  function $(id){ return document.getElementById(id); }

  /* ---------- helpers ---------- */
  var COLORS = ['#d9cfc9','#ff5a4a','#8fd14f','#58c7ff','#ffa94d','#f5c542','#6aa8ff','#ff4a5c','#7ee0c3','#c9a27a'];
  function el(tag, cls, text){ var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function num(v){ if (v == null || v === '') return null; var n = +v; return isFinite(n) ? n : null; }
  function fmtPx(v){
    if (v == null) return '—';
    if (v >= 1000) return '$' + v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    if (v >= 1) return '$' + v.toFixed(2);
    if (v <= 0) return '$0';
    return '$' + v.toFixed(Math.min(14, Math.ceil(-Math.log10(v)) + 3));
  }
  function fmtVol(v){ if (v == null) return '—'; return '$' + (v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(2) + 'K' : v.toFixed(2)); }
  function fmtPct(v){ return v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%'; }
  function compact(v){ return v == null ? '—' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? (v / 1e3).toFixed(1) + 'K' : Math.round(v).toLocaleString('en-US'); }
  function color(sym){ var h = 0; for (var i = 0; i < sym.length; i++) h = (h * 31 + sym.charCodeAt(i)) >>> 0; return COLORS[h % COLORS.length]; }
  function list(j){
    if (Array.isArray(j)) return j;
    if (!j || typeof j !== 'object') return [];
    var keys = ['tokens', 'results', 'items', 'data'];
    for (var i = 0; i < keys.length; i++) if (Array.isArray(j[keys[i]])) return j[keys[i]];
    return [];
  }
  function imgUrl(t){
    var m = t.metadata || t.meta || {};
    var u = [t.imageUrl, t.image, t.logo, t.logoUrl, t.logoURI, t.icon, t.iconUrl, t.avatar, m.image, m.imageUrl, m.logo].filter(function(v){ return typeof v === 'string' && v.trim(); })[0];
    if (!u) return null;
    u = u.trim();
    if (/^ipfs:\/\//i.test(u)) u = 'https://ipfs.io/ipfs/' + u.replace(/^ipfs:\/\/(ipfs\/)?/i, '');
    else if (/^ar:\/\//i.test(u)) u = 'https://arweave.net/' + u.slice(5);
    else if (/^(Qm[1-9A-HJ-NP-Za-km-z]{44}|bafy[a-z2-7]{50,})$/.test(u)) u = 'https://ipfs.io/ipfs/' + u;
    else if (u.charAt(0) === '/') u = MONTRA + u;
    return /^https?:/i.test(u) ? u : null;
  }
  function norm(t){
    var q = t.quote || {}, qUsd = num(q.usd), g = t.graduation || {};
    function usd(direct, raw){ var d = num(direct); if (d != null) return d; var r = num(raw); return r != null && qUsd != null ? r * qUsd : null; }
    var a = String(t.address || '');
    return {s: String(t.symbol || t.name || '?').trim().slice(0, 12), n: String(t.name || '').trim().slice(0, 40), a: /^0x[0-9a-fA-F]{40}$/.test(a) ? a : '',
      px: usd(t.priceUsd, t.price), chg: num(t.change24hPct), mc: usd(t.marketCapUsd, t.marketCap), vol: usd(t.volume24hUsd, t.volume24h),
      img: imgUrl(t), stage: String(g.stage || ''), creator: String(t.creator || '').toLowerCase(), at: num(t.launchedAt) || 0};
  }
  function getJSON(path){ return fetch(MONTRA + path).then(function(r){ if (!r.ok) throw new Error(r.status); return r.json(); }); }
  var SAMPLE = [];
  for (var si = 1; si <= 12; si++) SAMPLE.push({s: 'TKN' + si, n: 'Sample token', a: '', px: 1 / (si * si * 40), chg: (si % 3 - 1) * 1.7 + si / 10, mc: 9e6 / si, vol: 4e5 / si, img: null, stage: si % 4 === 0 ? 'graduated' : ''});

  // Badge: ticker text, replaced by the token's own image when one loads.
  function setBadge(box, t, len){
    box.textContent = '';
    box.classList.remove('has-logo');
    box.style.setProperty('--c', color(t.s));
    box.appendChild(el('b', '', t.s.slice(0, len || 4)));
    if (!t.img) return;
    var img = new Image();
    img.className = 'lg'; img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.onload = function(){ box.classList.add('has-logo'); };
    img.onerror = function(){ img.remove(); };
    img.src = t.img;
    box.appendChild(img);
  }
  function press(box, btn){ box.querySelectorAll('button').forEach(function(b){ b.setAttribute('aria-pressed', b === btn); }); }

  /* ---------- pairs (quote assets on Montra) ---------- */
  var PAIRS = [['HYPE','0x0000000000000000000000000000000000000000'],['KNTQ','0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0'],['wQQQx','0x9039ebd84ee2a0e198eb265e692390762995872c'],['MONTRA','0x063f7cc5339f92a5fd7baf3d22233044fda1f327'],['wNVDAx','0x11265018bf2d5a99fb71efae73ad670203c1df44'],['wSPYx','0x437c847644ff22cbcf0ea56896aa25504aad93b4'],['EQTSLA','0x7559191f12413d122493fe43de6d0b4544c6579f'],['EQANT','0x529f5b123d6782f0a09f59587bc87d86adc65652'],['EQSPCX','0x8264c91cedfe6cc078116083d5a3e198c16b1898'],['ANT3L','0xc03449cd7633b2fbe33c3b9ab49e7420f32b0b83'],['NVDA3L','0xc4be5f25dfaa81ed188db01fee37e2ed4163c8d5']];
  // Pair logos kept with the site. Other pairs use Montra's image when it has one.
  var PAIR_IMG = {HYPE: 'pairs/hype.png', KNTQ: 'pairs/kntq.png', wQQQx: 'pairs/wqqqx.png', wNVDAx: 'pairs/wnvdax.png', wSPYx: 'pairs/wspyx.png', EQANT: 'pairs/eqant.png', EQSPCX: 'pairs/eqspcx.png', EQTSLA: 'pairs/eqtsla.png', ANT3L: 'pairs/ant3l.png', NVDA3L: 'pairs/nvda3l.png'};
  var ICON_ROW = ['HYPE', 'KNTQ', 'wQQQx', 'MONTRA', 'wNVDAx', 'wSPYx', 'EQANT', 'EQSPCX'];
  var redrawPairs = function(){};

  /* ---------- menu, accordions, reveal ---------- */
  var menuBtn = $('menuBtn'), navLinks = $('navLinks');
  if (menuBtn && navLinks){
    menuBtn.addEventListener('click', function(){ var on = navLinks.classList.toggle('show'); menuBtn.setAttribute('aria-expanded', on); });
    navLinks.addEventListener('click', function(){ navLinks.classList.remove('show'); menuBtn.setAttribute('aria-expanded', false); });
  }
  document.querySelectorAll('.prod-card > button, .qa > button').forEach(function(b){
    b.addEventListener('click', function(){ var open = b.parentElement.classList.toggle('open'); b.setAttribute('aria-expanded', open); });
  });

  var svg = $('lines');
  if (svg){
    var W = 800, H = 240, paths = '';
    for (var i = 0; i < 8; i++){
      var x = (i + .5) / 8 * W, bend = 70 + Math.abs(3.5 - i) * 22;
      paths += '<circle cx="' + x + '" cy="6" r="2.5" fill="#97fce4"/>' +
        '<path pathLength="1" d="M' + x + ' 8 C ' + x + ' ' + bend + ', ' + W/2 + ' ' + (H - 110) + ', ' + W/2 + ' ' + (H - 8) + '"/>';
    }
    svg.innerHTML = paths;
  }
  var rv = document.querySelectorAll('.rv');
  if ('IntersectionObserver' in window && !reduce){
    var io = new IntersectionObserver(function(es){
      es.forEach(function(e){
        if (!e.isIntersecting) return;
        if (e.target === svg) svg.classList.add('draw'); else e.target.classList.add('in');
        io.unobserve(e.target);
      });
    }, {threshold: .12});
    rv.forEach(function(n){ io.observe(n); });
    if (svg) io.observe(svg);
  } else { rv.forEach(function(n){ n.classList.add('in'); }); }

  /* ---------- home: typed headline ---------- */
  var typeEl = $('type');
  if (typeEl){
    // The headline types through the pair tokens shown in the icon row.
    var words = ICON_ROW.slice(), wi = 0, ci = words[0].length, del = true;
    var tick = function(){
      if (wi >= words.length) wi = 0;
      var w = words[wi];
      ci += del ? -1 : 1;
      typeEl.textContent = w.slice(0, ci);
      var wait = del ? 60 : 110;
      if (!del && ci === w.length){ del = true; wait = 1600; }
      else if (del && ci === 0){ del = false; wi = (wi + 1) % words.length; wait = 300; }
      setTimeout(tick, wait);
    };
    if (!reduce) setTimeout(tick, 1800);
  }

  /* ---------- home: headline stats ---------- */
  if ($('stLaunch')){
    getJSON('/api/stats').then(function(st){
      function pick(){ for (var i = 0; i < arguments.length; i++){ var v = num(st[arguments[i]]); if (v != null) return v; } return null; }
      $('stLaunch').textContent = compact(pick('tokensLaunched', 'launches', 'tokens', 'totalLaunches'));
      $('stVol').textContent = fmtVol(pick('volume24hUsd'));
      $('stHold').textContent = compact(pick('holders', 'totalHolders'));
    }).catch(function(){});
  }

  /* ---------- home: pair icon row ---------- */
  document.querySelectorAll('.chain').forEach(function(c, i){
    var sym = ICON_ROW[i]; if (!sym) return;
    var q = PAIRS.filter(function(x){ return x[0] === sym; })[0];
    setBadge(c, {s: sym, img: PAIR_IMG[sym] || null}, 6);
    if (PAIR_IMG[sym] || !q || /^0x0{40}$/.test(q[1])) return;
    getJSON('/api/tokens/' + q[1]).then(function(j){ var u = imgUrl(j.token || j); if (u){ PAIR_IMG[sym] = u; setBadge(c, {s: sym, img: u}, 6); redrawPairs(); } }).catch(function(){});
  });

  /* ---------- home: launches (cards) ---------- */
  var lcGrid = $('lcGrid');
  if (lcGrid){
    (function(){
      var PER = 12;
      // Launches shows only tokens launched through Montrabot. The site keeps their addresses; prices and pictures come from Montra.
      var SORT = {
        'new': function(x, y){ return y.at - x.at; }, old: function(x, y){ return x.at - y.at; },
        mcap: function(x, y){ return (y.mc || 0) - (x.mc || 0); }, volume: function(x, y){ return (y.vol || 0) - (x.vol || 0); }, graduated: function(x, y){ return (y.mc || 0) - (x.mc || 0); }
      };
      var all = [], loaded = false;
      var tabs = $('lcTabs'), search = $('lcSearch'), prev = $('lcPrev'), next = $('lcNext'), info = $('lcPage'), src = $('lcSrc'), pager = $('lcPager');
      var view = 'mcap', page = 1, pages = 1, rows = [], isLive = false, timer = null, query = '', seq = 0;
      var COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="5.500" y="5.500" width="8" height="8" rx="1.500"/><path d="M10.500 5.500V4A1.500 1.500 0 009 2.500H4A1.500 1.500 0 002.500 4v5A1.500 1.500 0 004 10.500h1.500"/></svg>';
      function card(r){
        var c = el('article', 'lc'), pic = el('div', 'lc-img');
        pic.style.setProperty('--c', color(r.s));
        pic.appendChild(el('span', 'lc-ph', r.s.slice(0, 6)));
        if (r.img){
          var im = new Image(); im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; im.referrerPolicy = 'no-referrer';
          im.onerror = function(){ im.remove(); };
          im.src = r.img; pic.appendChild(im);
        }
        if (r.stage === 'graduated') pic.appendChild(el('span', 'lc-badge', 'Graduated'));
        else if (r.stage === 'graduating') pic.appendChild(el('span', 'lc-badge soon', 'About to graduate'));
        pic.appendChild(el('span', 'lc-mcap', 'MCap ' + fmtVol(r.mc)));
        c.appendChild(pic);
        var h3 = el('h3'), nameLink = el('a', '', r.n || r.s);
        // The whole card opens this token on the Markets page.
        if (r.a){
          nameLink.href = '/markets?token=' + r.a.toLowerCase();
          c.classList.add('go');
          c.addEventListener('click', function(e){ if (!e.target.closest('button, a')) location.href = nameLink.href; });
        }
        h3.appendChild(nameLink); c.appendChild(h3);
        c.appendChild(el('p', 'lc-sym', '$' + r.s));
        var row = el('div', 'lc-row'); row.appendChild(el('span', '', '24h Volume')); row.appendChild(el('b', '', fmtVol(r.vol)));
        var chg = el('b', r.chg == null ? '' : r.chg >= 0 ? 'up' : 'down', fmtPct(r.chg)); row.appendChild(chg);
        c.appendChild(row);
        if (r.a){
          var ca = el('div', 'lc-ca'); ca.appendChild(el('code', '', r.a));
          var b = el('button'); b.type = 'button'; b.setAttribute('aria-label', 'Copy contract address'); b.innerHTML = COPY;
          b.addEventListener('click', function(){
            var done = function(){ b.classList.add('ok'); setTimeout(function(){ b.classList.remove('ok'); }, 1200); };
            try { navigator.clipboard.writeText(r.a).then(done, function(){}); } catch (e) {}
          });
          ca.appendChild(b); c.appendChild(ca);
        }
        return c;
      }
      function render(){
        lcGrid.textContent = '';
        rows.forEach(function(r){ lcGrid.appendChild(card(r)); });
        if (!rows.length) lcGrid.appendChild(el('div', 'mkt-empty', query ? 'No Montrabot launch matches that search.' : 'No launches in this list yet.'));
        src.textContent = isLive ? '' : 'Sample tokens';
        pager.hidden = pages <= 1;
        info.textContent = 'Page ' + page + ' of ' + pages;
        prev.disabled = page <= 1; next.disabled = page >= pages;
      }
      function fail(){ }
      // "No launches yet" box. It shows while the bot has no tokens on Montra and goes away by itself once one exists.
      var hasAny = false;
      function showNone(on){
        tabs.hidden = on; search.closest('.search').hidden = on; if (on) pager.hidden = true;
        var none = lcGrid.querySelector('.lc-none');
        if (on && !none){ lcGrid.textContent = ''; none = el('div', 'lc-none'); none.appendChild(el('h3', '', 'No launches yet')); lcGrid.appendChild(none); }
      }
      // Pick, filter, sort and page the launches in the browser: the list is short.
      function show(){
        var q = query.toLowerCase();
        var picked = all.filter(function(r){
          if (view === 'graduated' && !q && r.stage !== 'graduated') return false;
          return !q || r.s.toLowerCase().indexOf(q) >= 0 || r.n.toLowerCase().indexOf(q) >= 0 || r.a.toLowerCase() === q;
        }).sort(SORT[view] || SORT.mcap);
        pages = Math.max(1, Math.ceil(picked.length / PER)); if (page > pages) page = pages;
        rows = picked.slice((page - 1) * PER, page * PER);
        isLive = true;
        // "No launches yet" only once the list has really come back empty, never while it is still loading.
        if (!all.length){ if (loaded) showNone(true); else waiting(); return; }
        showNone(false);
        render();
      }
      function load(){
        clearTimeout(timer);
        var mine = ++seq;
        fetch('/api/launches').then(function(r){ if (!r.ok) throw new Error(r.status); return r.json(); }).then(function(j){
          var addrs = (Array.isArray(j.tokens) ? j.tokens : []).filter(function(x){ return /^0x[0-9a-f]{40}$/.test(x); }).slice(0, 60);
          // A token Montra has not indexed yet is skipped until it has.
          return Promise.all(addrs.map(function(x){ return getJSON('/api/tokens/' + x).then(function(t){ return norm(t.token || t); }, function(){ return null; }); }));
        }).then(function(ts){
          if (mine !== seq) return;
          all = ts.filter(function(r){ return r && r.a; });
          loaded = true;
          try { localStorage.setItem('mb_launches', JSON.stringify(all.slice(0, 60))); } catch (e) {}
          show();
          timer = setTimeout(load, 30000);
        }).catch(function(){ if (mine !== seq) return; fail(); timer = setTimeout(load, 30000); });
      }
      function loading(){ if (isLive){ lcGrid.textContent = ''; lcGrid.appendChild(el('div', 'mkt-empty', 'Loading…')); } }
      tabs.addEventListener('click', function(e){
        var b = e.target.closest('button'); if (!b) return;
        view = b.dataset.view; press(tabs, b); query = ''; search.value = ''; page = 1; show();
      });
      var deb = null;
      search.addEventListener('input', function(){
        clearTimeout(deb);
        deb = setTimeout(function(){
          var q = search.value.trim();
          query = (q.length >= 2) ? q : '';
          page = 1; show();
        }, 300);
      });
      search.form && search.form.addEventListener('submit', function(e){ e.preventDefault(); });
      prev.addEventListener('click', function(){ if (page > 1){ page--; show(); lcGrid.scrollIntoView({block: 'start', behavior: reduce ? 'auto' : 'smooth'}); } });
      next.addEventListener('click', function(){ if (page < pages){ page++; show(); lcGrid.scrollIntoView({block: 'start', behavior: reduce ? 'auto' : 'smooth'}); } });
      // Paint the last visit's list at once, then refresh it. On a first visit show a loading note, not "No launches yet".
      function waiting(){ tabs.hidden = true; search.closest('.search').hidden = true; pager.hidden = true; lcGrid.textContent = ''; lcGrid.appendChild(el('div', 'mkt-empty', 'Loading launches\u2026')); }
      try {
        var saved = JSON.parse(localStorage.getItem('mb_launches') || '[]');
        if (Array.isArray(saved)) all = saved.filter(function(r){ return r && typeof r.s === 'string' && typeof r.n === 'string' && /^0x[0-9a-fA-F]{40}$/.test(r.a || '') && (r.img == null || /^https:\/\//.test(r.img)); });
      } catch (e) { all = []; }
      show(); load();
    })();
  }

  /* ---------- markets page: table ---------- */
  var mBody = $('mktBody');
  if (mBody){
    (function(){
      var PER = 10;
      // Each tab maps to Montra's own sort and stage filters.
      var VIEWS = {trending: 'sort=trending', 'new': 'sort=new', graduating: 'stage=graduating&sort=progress', graduated: 'stage=graduated&sort=trending'};
      var mSrc = $('mktSrc'), mPage = $('mktPage'), prev = $('tokPrev'), next = $('tokNext'), tabsEl = $('mktTabs'), pairsEl = $('mktPairs');
      var view = 'trending', pair = '', rows = [], page = 1, pages = 1, isLive = false, timer = null, seq = 0;
      // /markets?token=0x… shows that one token (the Launches cards on the home page link here).
      var only = (new URLSearchParams(location.search).get('token') || '').toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(only)) only = '';
      function showAll(){ if (!only) return; only = ''; try { history.replaceState(null, '', '/markets'); } catch (e) {} }
      function render(){
        mBody.textContent = '';
        if (only){
          var bar = el('div', 'mkt-only'), back = el('button', 'chip', 'Show all markets');
          bar.appendChild(el('span', '', rows.length ? 'Showing ' + rows[0].s + (rows[0].n ? ' (' + rows[0].n + ')' : '') : 'Showing one token'));
          back.type = 'button'; back.addEventListener('click', function(){ showAll(); refresh(); });
          bar.appendChild(back); mBody.appendChild(bar);
        }
        rows.forEach(function(r, i){
          var row = el('div', 'mrow'), topRow = el('div', 'tok-top'), badge = el('div', 'tok-badge'), name = el('div', 'tok-name');
          setBadge(badge, r);
          name.appendChild(el('b', '', r.s));
          name.appendChild(el('span', '', r.n || 'Montra'));
          topRow.appendChild(badge); topRow.appendChild(name);
          row.appendChild(el('span', 'rank', (page - 1) * PER + i + 1));
          row.appendChild(topRow);
          row.appendChild(el('span', '', fmtPx(r.px)));
          row.appendChild(el('span', r.chg == null ? '' : r.chg >= 0 ? 'up' : 'down', fmtPct(r.chg)));
          row.appendChild(el('span', 'vol', fmtVol(r.mc)));
          if (r.a){ row.classList.add('go'); row.tabIndex = 0; row.setAttribute('role', 'link'); (function(a2){ var go = function(){ location.href = '/token?a=' + a2.toLowerCase(); }; row.addEventListener('click', go); row.addEventListener('keydown', function(e){ if (e.key === 'Enter') go(); }); })(r.a); }
          mBody.appendChild(row);
        });
        if (!rows.length) mBody.appendChild(el('div', 'mkt-empty', only ? 'Montra has not listed this token yet. Try again in a minute.' : 'No tokens here right now.'));
        mSrc.textContent = isLive ? '' : 'Sample prices';
        mPage.textContent = 'Page ' + page + ' of ' + pages;
        prev.disabled = page <= 1; next.disabled = page >= pages;
      }
      function load(){
        clearTimeout(timer);
        var mine = ++seq;
        (only ? getJSON('/api/tokens/' + only).then(function(t){ return {tokens: [t.token || t], pages: 1}; }, function(){ return {tokens: [], pages: 1}; })
              : getJSON('/api/tokens?' + VIEWS[view] + (pair ? '&quote=' + pair : '') + '&limit=' + PER + '&page=' + page)).then(function(j){
          if (mine !== seq) return;
          rows = list(j).map(norm); isLive = true; pages = only ? 1 : Math.max(1, +j.pages || +j.totalPages || pages);
          render();
          timer = setTimeout(load, 10000);
        }).catch(function(){
          if (mine !== seq) return;
          if (!isLive){ rows = SAMPLE.slice(0, PER); pages = 1; render(); }
          timer = setTimeout(load, 30000);
        });
      }
      function refresh(){ page = 1; pages = 1; rows = []; if (isLive){ mBody.textContent = ''; mBody.appendChild(el('div', 'mkt-empty', 'Loading…')); } load(); }
      prev.addEventListener('click', function(){ if (page > 1){ page--; load(); } });
      next.addEventListener('click', function(){ if (page < pages){ page++; load(); } });
      tabsEl.addEventListener('click', function(e){
        var b = e.target.closest('button'); if (!b || (b.dataset.view === view && !only)) return;
        showAll(); view = b.dataset.view; press(tabsEl, b); refresh();
      });
      function drawPairs(){
        pairsEl.textContent = '';
        pairsEl.appendChild(el('span', 'pairs-label', 'Pair'));
        [['All', '']].concat(PAIRS).forEach(function(q){
          var b = el('button', 'chip'); b.type = 'button';
          if (PAIR_IMG[q[0]]){ var ci = new Image(); ci.alt = ''; ci.src = PAIR_IMG[q[0]]; ci.onerror = function(){ this.remove(); }; b.appendChild(ci); }
          b.appendChild(document.createTextNode(q[0]));
          b.dataset.quote = q[1]; b.setAttribute('aria-pressed', q[1] === pair);
          pairsEl.appendChild(b);
        });
      }
      redrawPairs = drawPairs;
      pairsEl.addEventListener('click', function(e){
        var b = e.target.closest('button'); if (!b || (b.dataset.quote === pair && !only)) return;
        showAll(); pair = b.dataset.quote; press(pairsEl, b); refresh();
      });
      drawPairs();
      // MONTRA's own image, and any pair Montra lists that is not built in.
      getJSON('/api/tokens/0x063f7cc5339f92a5fd7baf3d22233044fda1f327').then(function(j){ var u = imgUrl(j.token || j); if (u && !PAIR_IMG.MONTRA){ PAIR_IMG.MONTRA = u; drawPairs(); } }).catch(function(){});
      getJSON('/api/stats').then(function(st){
        (Array.isArray(st.byQuote) ? st.byQuote : []).forEach(function(q){
          var a = String(q.quote || q.address || '').toLowerCase(), sym = String(q.symbol || '').trim().slice(0, 14);
          if (/^0x[0-9a-f]{40}$/.test(a) && sym && !/^xyz:/i.test(sym) && !PAIRS.some(function(x){ return x[1] === a; })) PAIRS.push([sym, a]);
        });
        drawPairs();
      }).catch(function(){});
      rows = SAMPLE.slice(0, PER); render(); load();
    })();
  }

  /* ---------- sign in with X ----------
     The panel opens on the same page. Sign-in itself runs on the server (/api/auth/...):
     this script never sees an X password or token, only who is signed in. */
  var REASONS = {launch: 'Sign in with X first to launch a token.', terminal: 'Sign in with X to swap and send from the terminal.', wallet: 'Sign in with X to open your Montrabot wallet.', menu: 'Sign in with X to launch tokens and use your Montrabot wallet.'};
  var auth = {ready: false, user: null}, dlg = null;
  function loginUrl(){ return '/api/auth/x/login?next=' + encodeURIComponent(location.pathname + location.hash); }
  function buildDialog(){
    dlg = el('dialog', 'signin');
    dlg.setAttribute('aria-labelledby', 'signinTitle');
    document.body.appendChild(dlg);
    dlg.addEventListener('click', function(e){ if (e.target === dlg) dlg.close(); });
  }
  function fillDialog(why){
    dlg.textContent = '';
    var x = el('button', 'signin-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', function(){ dlg.close(); });
    dlg.appendChild(x);
    if (auth.user){
      var who = el('div', 'signin-mark');
      if (auth.user.avatar){ var im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.src = auth.user.avatar; im.onerror = function(){ im.remove(); who.textContent = '𝕏'; }; who.appendChild(im); }
      else who.textContent = '𝕏';
      var h = el('h2', '', auth.user.name || '@' + auth.user.username); h.id = 'signinTitle';
      dlg.appendChild(who); dlg.appendChild(h);
      dlg.appendChild(el('p', 'signin-why', 'Signed in as @' + auth.user.username + '.'));
      if (why === 'launch'){
        dlg.appendChild(el('p', 'fine', 'Launch by posting to @Montra_Bot on X with an image, or from the Terminal here. Either way the launch is sent from your Montrabot wallet, which needs a little HYPE for gas.'));
        var post = el('a', 'btn btn-solid', 'Post to @Montra_Bot'); post.target = '_blank'; post.rel = 'noopener';
        post.href = 'https://x.com/intent/post?text=' + encodeURIComponent('@Montra_Bot launch\nname: \nticker: \npair: HYPE\nfee: 1');
        dlg.appendChild(post);
        var viaTerm = el('a', 'btn btn-ghost', 'Launch in the Terminal'); viaTerm.href = '/terminal';
        dlg.appendChild(viaTerm);
      }
      var out = el('button', 'btn btn-ghost', 'Sign out'); out.type = 'button';
      out.addEventListener('click', function(){
        out.disabled = true;
        fetch('/api/auth/logout', {method: 'POST', credentials: 'same-origin'}).then(function(){ clearCache(); location.reload(); }, function(){ out.disabled = false; });
      });
      dlg.appendChild(out);
      return;
    }
    var mark = el('div', 'signin-mark', '𝕏'); mark.setAttribute('aria-hidden', 'true');
    var t = el('h2', '', 'Sign in with X'); t.id = 'signinTitle';
    dlg.appendChild(mark); dlg.appendChild(t);
    dlg.appendChild(el('p', 'signin-why', REASONS[why] || REASONS.menu));
    if (auth.ready){
      var go = el('a', 'btn btn-solid', 'Continue with X'); go.href = loginUrl();
      dlg.appendChild(go);
      dlg.appendChild(el('p', 'fine', 'You will sign in on X’s own page. Montrabot never sees your X password.'));
    } else {
      var off = el('button', 'btn btn-solid', 'Continue with X'); off.type = 'button'; off.disabled = true;
      dlg.appendChild(off);
      dlg.appendChild(el('p', 'fine', 'X login is not connected yet. Nothing is sent to X from this window.'));
    }
  }
  function signIn(why){
    if (!dlg) buildDialog();
    fillDialog(why);
    if (navLinks) navLinks.classList.remove('show');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', false);
    if (typeof dlg.showModal === 'function'){ if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', '');
  }
  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-signin]') : null;
    if (!t) return;
    e.preventDefault();
    signIn(t.dataset.signin);
  });
  // Show who is signed in on the menu button.
  var SIGN_HTML = null, paintTerm = function(){}, paintToken = function(){};
  function paintAuth(){
    paintTerm(); paintToken();
    document.querySelectorAll('.nav-sign [data-signin]').forEach(function(b){
      if (SIGN_HTML == null) SIGN_HTML = b.innerHTML;
      if (!auth.user){ b.innerHTML = SIGN_HTML; return; }
      b.textContent = '';
      if (auth.user.avatar){ var im = new Image(); im.alt = ''; im.className = 'me-pic'; im.referrerPolicy = 'no-referrer'; im.src = auth.user.avatar; im.onerror = function(){ im.remove(); }; b.appendChild(im); }
      b.appendChild(document.createTextNode('@' + auth.user.username));
    });
  }
  function paintSignedOut(){ auth.user = null; paintAuth(); walletState('out'); }

  // Remember the last known account and wallet in this browser, so pages paint at once on the next visit.
  // Only public details are kept here (handle, name, avatar address, wallet address). The session itself is an HttpOnly cookie.
  var CACHE_KEY = 'mb_cache';
  function getCache(){ try { var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); return c && c.user && c.user.username ? c : null; } catch (e) { return null; } }
  function setCache(patch){ try { var c = getCache() || {}; for (var k in patch) c[k] = patch[k]; localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) {} }
  function clearCache(){ try { localStorage.removeItem(CACHE_KEY); } catch (e) {} }

  // Tokens this browser has just traded. The wallet checks them on the network even before Montra lists them.
  function recentTokens(){ try { var r = JSON.parse(localStorage.getItem('mb_recent') || '[]'); return Array.isArray(r) ? r.filter(function(a){ return /^0x[0-9a-f]{40}$/.test(a); }).slice(0, 20) : []; } catch (e) { return []; } }
  function rememberToken(a){ try { a = String(a).toLowerCase(); var r = recentTokens().filter(function(x){ return x !== a; }); r.unshift(a); localStorage.setItem('mb_recent', JSON.stringify(r.slice(0, 20))); } catch (e) {} }
  function walletUrl(){ var r = recentTokens(); return '/api/wallet' + (r.length ? '?extra=' + r.join(',') : ''); }

  // Wallet page states: loading, signed out, wallet shown, or a message.
  var wCard = $('walletCard'), wMsg = $('walletMsg'), wLoad = $('walletLoad'), wSign = $('signin');
  function walletState(s, text){
    if (!wCard) return;
    wCard.hidden = s !== 'card';
    wLoad.hidden = s !== 'loading';
    wSign.hidden = s !== 'out';
    wMsg.hidden = s !== 'msg';
    if (s === 'msg') wMsg.textContent = text;
  }
  function showWallet(w, username){
    if (!wCard || !w || !/^0x[0-9a-fA-F]{40}$/.test(w.address || '')) return false;
    $('walletWho').textContent = 'Linked to @' + username + ' on X.';
    $('walletAddr').textContent = w.address;
    $('walletBal').textContent = w.hype != null ? w.hype + ' HYPE' : '—';
    $('walletCopy').onclick = function(){
      var b = this; try { navigator.clipboard.writeText(w.address).then(function(){ b.classList.add('ok'); setTimeout(function(){ b.classList.remove('ok'); }, 1200); }, function(){}); } catch (e) {}
    };
    drawTokens(w.tokens);
    walletState('card');
    if (!showWallet.activity){ showWallet.activity = true; loadActivity(); }
    return true;
  }
  // Shorten a balance for display: "12,206,365.54".
  function fmtAmt(text){
    var p = String(text).split('.'), whole = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','), frac = p[1] || '';
    if (p[0].length > 4) frac = frac.slice(0, 2); else if (p[0] !== '0') frac = frac.slice(0, 4);
    frac = frac.replace(/0+$/, '');
    return whole + (frac ? '.' + frac : '');
  }
  function okToken(t){ return t && /^0x[0-9a-f]{40}$/.test(t.address || '') && typeof t.symbol === 'string' && /^\d+(\.\d+)?$/.test(t.balance || ''); }
  function drawTokens(tokens){
    var box = $('walletTokens'), sel = $('sendAsset');
    if (!box) return;
    var keep = sel.value;
    box.textContent = '';
    sel.textContent = '';
    sel.appendChild(new Option('HYPE', ''));
    if (!Array.isArray(tokens)){ box.appendChild(el('p', 'fine', tokens === null ? 'Tokens could not be loaded right now.' : 'Loading tokens\u2026')); return; }
    tokens = tokens.filter(okToken);
    if (!tokens.length){ box.appendChild(el('p', 'fine', 'No tokens in this wallet yet.')); return; }
    tokens.forEach(function(t){
      var row = el('div', 'w-tok'), badge = el('div', 'tok-badge'), name = el('div', 'w-tok-name'), amt = el('div', 'w-tok-amt'), sym = t.symbol || '?';
      var img = PAIR_IMG[sym] && t.name === sym ? PAIR_IMG[sym] : (/^https:\/\//.test(t.image || '') ? t.image : null);
      setBadge(badge, {s: sym, img: img});
      name.appendChild(el('b', '', sym));
      name.appendChild(el('span', '', t.name && t.name !== sym ? t.name : t.address.slice(0, 6) + '\u2026' + t.address.slice(-4)));
      amt.appendChild(el('b', '', fmtAmt(t.balance)));
      if (typeof t.usd === 'number') amt.appendChild(el('span', '', t.usd < 0.01 ? '< $0.01' : fmtVol(t.usd)));
      row.appendChild(badge); row.appendChild(name); row.appendChild(amt);
      box.appendChild(row);
      sel.appendChild(new Option(sym + ' (' + fmtAmt(t.balance) + ')', t.address));
    });
    sel.value = keep;
    if (sel.selectedIndex < 0) sel.value = '';
  }
  function loadWallet(){
    if (!wCard) return;
    fetch(walletUrl(), {credentials: 'same-origin'})
      .then(function(r){ return r.json().then(function(j){ return {status: r.status, j: j}; }); })
      .then(function(x){
        var j = x.j;
        if (x.status === 401){ auth.user = null; clearCache(); paintAuth(); walletState('out'); return; }
        if (j.address && auth.user && showWallet(j, auth.user.username)){ setCache({wallet: {address: j.address, hype: j.hype, tokens: j.tokens || null}}); return; }
        if (!wCard.hidden) return;   // a cached wallet is already on screen: keep it
        walletState('msg', j.error || (j.ready === false ? 'You are signed in. Montrabot wallets are not connected yet.' : 'Your wallet could not be loaded.'));
      })
      .catch(function(){ if (wCard.hidden) walletState('msg', 'Your wallet could not be loaded. Check your connection and reload.'); });
  }

  // Wallet page: recent activity, read from the block explorer by the server.
  function ago(sec){ var d = Math.max(0, Date.now() / 1000 - sec); return d < 60 ? 'just now' : d < 3600 ? Math.floor(d / 60) + 'm ago' : d < 86400 ? Math.floor(d / 3600) + 'h ago' : Math.floor(d / 86400) + 'd ago'; }
  function moveText(e){
    if (e.failed) return 'Failed';
    var parts = (e.moves || []).map(function(m){ return (m.dir === 'out' ? '−' : '+') + fmtAmt(m.amount) + ' ' + m.symbol; });
    return parts.length ? parts.join('  ') : e.kind === 'Approve' ? 'Allowed Montra to trade a token' : e.kind === 'Launch' ? 'New token' : '';
  }
  function okActivity(e){ return e && /^0x[0-9a-fA-F]{64}$/.test(e.hash || '') && typeof e.kind === 'string'; }
  var actAll = false;
  function loadActivity(){
    var box = $('walletActivity');
    if (!box) return;
    fetch('/api/wallet/history', {credentials: 'same-origin'}).then(function(r){ return r.json(); }).then(function(j){
      box.textContent = '';
      if (!Array.isArray(j.items)) return box.appendChild(el('p', 'fine', j.error || 'Activity could not be loaded right now.'));
      var items = j.items.filter(okActivity);
      if (!items.length) return box.appendChild(el('p', 'fine', 'Nothing yet.'));
      // Five to start with; the button shows the rest.
      var draw = function(){
        box.textContent = '';
        items.slice(0, actAll ? items.length : 5).forEach(function(e){
          var row = el('a', 'w-act' + (e.failed ? ' failed' : '')), left = el('div', ''), right = el('div', 'w-act-when', ago(e.time));
          row.href = 'https://elysium.kinetiq.xyz/tx/' + e.hash; row.target = '_blank'; row.rel = 'noopener';
          left.appendChild(el('b', '', e.kind)); left.appendChild(el('span', '', moveText(e)));
          row.appendChild(left); row.appendChild(right); box.appendChild(row);
        });
        if (items.length > 5){
          var more = el('button', 'w-act-more', actAll ? 'Show less' : 'See all activity (' + items.length + ')');
          more.type = 'button';
          more.onclick = function(){ actAll = !actAll; draw(); };
          box.appendChild(more);
        }
      };
      draw();
    }).catch(function(){ box.textContent = ''; box.appendChild(el('p', 'fine', 'Activity could not be loaded right now.')); });
  }

  // Wallet page: export the private key. The key is shown once, kept only on screen, and cleared after a minute.
  var exStart = $('exportStart');
  if (exStart){
    var exBox = $('exportBox'), exOk = $('exportOk'), exGo = $('exportGo'), exNote = $('exportNote'), exRow = $('exportKeyRow'), exKey = $('exportKey'), exTimer = null;
    var exSay = function(kind, text){ exNote.hidden = !text; exNote.className = 'send-note' + (kind ? ' ' + kind : ''); exNote.textContent = text || ''; };
    var exClear = function(){ clearTimeout(exTimer); exKey.textContent = ''; exRow.hidden = true; };
    var exClose = function(){ exClear(); exBox.hidden = true; exStart.hidden = false; exOk.checked = false; exGo.disabled = true; exSay('', ''); };
    exStart.onclick = function(){ exBox.hidden = false; exStart.hidden = true; };
    $('exportCancel').onclick = exClose;
    exOk.onchange = function(){ exGo.disabled = !exOk.checked; };
    exGo.onclick = function(){
      if (!exOk.checked) return;
      exGo.disabled = true; exClear(); exSay('', 'Asking the wallet service for your key…');
      fetch('/api/wallet/export', {method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({understood: true})})
        .then(function(r){ return r.json().then(function(j){ return {status: r.status, j: j}; }); })
        .then(function(x){
          exGo.disabled = false;
          if (x.status === 401){ clearCache(); paintSignedOut(); return; }
          if (!x.j.privateKey || !/^0x[0-9a-f]{64}$/.test(x.j.privateKey)) return exSay('err', x.j.error || 'The key could not be exported.');
          exKey.textContent = x.j.privateKey; exRow.hidden = false;
          exSay('', 'This is the private key for ' + x.j.address + '. It will be hidden again in 60 seconds.');
          exTimer = setTimeout(function(){ exClear(); exSay('', 'The key was hidden. Export again if you still need it.'); }, 60000);
        })
        .catch(function(){ exGo.disabled = false; exSay('err', 'No answer from the server.'); });
    };
    $('exportCopy').onclick = function(){ var b = this; try { navigator.clipboard.writeText(exKey.textContent).then(function(){ b.textContent = 'Copied'; setTimeout(function(){ b.textContent = 'Copy'; }, 1500); }, function(){}); } catch (e) {} };
  }

  // Wallet page: send HYPE to another address. Two steps: review, then confirm.
  var sForm = $('sendForm');
  if (sForm){
    var sTo = $('sendTo'), sAmt = $('sendAmt'), sAsset = $('sendAsset'), sNote = $('sendNote'), sGo = $('sendGo'), sBack = $('sendBack'), sStep = 'edit', sBig = false;
    var note = function(kind, text){ sNote.hidden = !text; sNote.className = 'send-note' + (kind ? ' ' + kind : ''); sNote.textContent = text || ''; };
    var step = function(s){
      sStep = s;
      sTo.disabled = sAmt.disabled = sAsset.disabled = $('sendMax').disabled = s !== 'edit';
      sGo.disabled = s === 'busy';
      sGo.textContent = s === 'edit' ? 'Review' : s === 'busy' ? 'Sending…' : 'Confirm and send';
      sBack.hidden = s !== 'confirm';
    };
    $('sendMax').onclick = function(){ sAmt.value = 'max'; note('', ''); };
    sBack.onclick = function(){ sBig = false; step('edit'); note('', ''); };
    sForm.addEventListener('submit', function(e){
      e.preventDefault();
      if (sStep === 'busy') return;
      var to = sTo.value.trim(), amt = sAmt.value.trim().replace(',', '.'), token = sAsset.value;
      var sym = token ? sAsset.options[sAsset.selectedIndex].text.replace(/ \(.*$/, '') : 'HYPE';
      if (sStep === 'edit'){
        if (!/^0x[0-9a-fA-F]{40}$/.test(to)) return note('err', 'Enter a valid address: 0x followed by 40 characters.');
        if (amt !== 'max' && !(/^\d+(\.\d{1,18})?$/.test(amt) && Number(amt) > 0)) return note('err', 'Enter an amount greater than zero.');
        step('confirm');
        return note('', 'Send ' + (amt !== 'max' ? amt + ' ' + sym : token ? 'all your ' + sym : 'your whole HYPE balance, less the network fee,') + ' to ' + to + '? This cannot be undone.');
      }
      step('busy'); note('', 'Sending…');
      fetch('/api/wallet/send', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({to: to, amount: amt, token: token || undefined, big: sBig || undefined})})
        .then(function(r){ return r.json().then(function(j){ return {ok: r.ok, status: r.status, j: j}; }); })
        .then(function(x){
          if (x.status === 409 && x.j.needConfirm){ sBig = true; step('confirm'); return note('err', x.j.error); }
          sBig = false;
          step('edit');
          if (x.status === 401){ clearCache(); paintSignedOut(); return; }
          if (!x.ok || !x.j.hash) return note('err', x.j.error || 'The transfer did not go through.');
          sTo.value = ''; sAmt.value = '';
          note('ok', 'Sent ' + x.j.amount + ' ' + sym + '. Transaction ' + x.j.hash + '. Your balance updates once the network confirms it.');
          setTimeout(function(){ loadWallet(); loadActivity(); }, 4000);
        })
        .catch(function(){ step('edit'); note('err', 'No answer from the server. Check your balance before trying again, because the transfer may have gone through.'); });
    });
  }

  var online = location.protocol === 'https:' || location.hostname === 'localhost';
  var cached = getCache();
  if (cached){
    // Paint from the last visit straight away, then confirm with the server.
    auth.ready = true; auth.user = cached.user; paintAuth();
    if (!showWallet(cached.wallet, cached.user.username)) walletState('loading');
  } else walletState(online ? 'loading' : 'out');
  if (online){
    // Ask who is signed in and, on the wallet page, load the wallet at the same time.
    if (wCard && cached) loadWallet();
    fetch('/api/auth/me', {credentials: 'same-origin'})
      .then(function(r){ if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(j){
        auth.ready = !!j.ready; auth.user = j.user && j.user.username ? j.user : null;
        if (auth.user){ setCache({user: auth.user}); paintAuth(); if (wCard && !cached) loadWallet(); }
        else { clearCache(); paintSignedOut(); }
      })
      .catch(function(){ if (!cached) walletState('out'); });
  }

  // A short notice when X sent the person back without signing in.
  try {
    var sp = new URLSearchParams(location.search), sv = sp.get('signin');
    if (sv){
      var msgs = {failed: 'Sign-in with X did not complete. Please try again.', cancelled: 'Sign-in with X was cancelled.', unavailable: 'Sign-in with X is not connected yet.'};
      if (msgs[sv]){
        var toast = el('div', 'toast', msgs[sv]); toast.setAttribute('role', 'status');
        document.body.appendChild(toast);
        setTimeout(function(){ toast.remove(); }, 6000);
      }
      sp.delete('signin');
      history.replaceState(null, '', location.pathname + (sp.toString() ? '?' + sp : '') + location.hash);
    }
  } catch (e) {}

  /* ---------- token page: one token's price, chart, details and a buy/sell box ---------- */
  var tkPage = $('tkPage');
  if (tkPage){
    (function(){
      var addr = (new URLSearchParams(location.search).get('a') || '').toLowerCase();
      var msg = $('tkMsg'), EXPLORER = 'https://elysium.kinetiq.xyz', ELY_RPC = 'https://rpc.elysium.kinetiq.xyz';
      if (!/^0x[0-9a-f]{40}$/.test(addr)){
        msg.hidden = false; msg.textContent = 'No token chosen. Pick one on the Markets page.';
        tkPage.querySelectorAll('.panel, .tk-head, .tk-ca, .tk-cols').forEach(function(n){ n.hidden = true; n.style.display = 'none'; });
        return;
      }
      var raw = null, tok = null, quoteSym = 'HYPE', quoteUsd = null, quoteAddr = '', side = 'buy', mine = null, stepNow = 'edit', pending = null, iv = '5m';
      $('tkAddr').textContent = addr;
      $('tkCopy').onclick = function(){ var b = this; try { navigator.clipboard.writeText(addr).then(function(){ b.classList.add('ok'); setTimeout(function(){ b.classList.remove('ok'); }, 1200); }, function(){}); } catch (e) {} };
      $('tkMontra').href = 'https://montramarkets.xyz/token/' + addr;
      $('tkExplorer').href = EXPLORER + '/token/' + addr;
      var units = function(v, dec){ try { return Number(BigInt(v)) / Math.pow(10, dec == null ? 18 : dec); } catch (e) { return null; } };
      var amtText = function(n){ return n == null ? '—' : n >= 1000 ? compact(n) : n >= 1 ? n.toFixed(2) : n.toPrecision(3).replace(/\.?0+$/, ''); };

      /* details */
      function drawStats(){
        var box = $('tkStats'); box.textContent = '';
        var row = function(label, value, extra){ var r = el('div', 'tk-row'); r.appendChild(el('span', '', label)); var b = el('b', '', value); if (extra) b.appendChild(extra); r.appendChild(b); box.appendChild(r); };
        var g = raw.graduation || {}, fee = num(raw.totalFeePips);
        row('Market cap', fmtVol(tok.mc));
        row('24h volume', fmtVol(tok.vol));
        if (num(raw.holders) != null) row('Holders', compact(num(raw.holders)));
        row('Pair', quoteSym);
        if (fee != null) row('Trading fee', (fee / 10000) + '%');
        if (num(raw.launchedAt)) row('Launched', ago(raw.launchedAt / 1000));
        if (g.stage === 'graduated') row('Graduation', 'Graduated');
        else if (num(g.progressBps) != null){
          var pct = Math.max(0, Math.min(100, g.progressBps / 100)), bar = el('div', 'tk-bar'), fill = el('i'); fill.style.width = pct + '%'; bar.appendChild(fill);
          row('Graduation', pct.toFixed(1) + '% of the way', bar);
        }
        if (tok.creator) row('Creator', tok.creator.slice(0, 6) + '…' + tok.creator.slice(-4));
      }
      function loadToken(){
        getJSON('/api/tokens/' + addr).then(function(j){
          raw = j.token || j; tok = norm(raw);
          var q = raw.quote || {};
          quoteSym = String(q.symbol || 'HYPE').replace(/^xyz:/i, ''); quoteUsd = num(q.usd); quoteAddr = String(q.address || '').toLowerCase();
          msg.hidden = true;
          $('tkName').textContent = tok.n || tok.s; $('tkSym').textContent = '$' + tok.s;
          document.title = tok.s + ' · Montrabot';
          setBadge($('tkLogo'), tok, 5);
          $('tkPrice').textContent = fmtPx(tok.px);
          var chg = $('tkChg'); chg.textContent = tok.chg == null ? '' : fmtPct(tok.chg) + ' 24h'; chg.className = tok.chg == null ? '' : tok.chg >= 0 ? 'up' : 'down';
          var st = $('tkStage'); st.hidden = !(tok.stage === 'graduated' || tok.stage === 'graduating'); st.textContent = tok.stage === 'graduated' ? 'Graduated' : 'About to graduate';
          drawStats(); paintTrade();
        }).catch(function(){ if (!raw){ msg.hidden = false; msg.textContent = 'Montra has not listed this token yet. It appears here about a minute after launch.'; } })
          .then(function(){ setTimeout(loadToken, 15000); });
      }

      /* chart: one line, US dollars, with a crosshair and readout */
      var NS = 'http://www.w3.org/2000/svg', LINE = '#2fb5a4';
      var sv = function(tag, attrs){ var n = document.createElementNS(NS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); return n; };
      var when = function(ms, long){ var d = new Date(ms), p = function(n){ return String(n).padStart(2, '0'); }; var hm = p(d.getHours()) + ':' + p(d.getMinutes()), day = d.getDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]; return long ? day + ', ' + hm : (iv === '1h' || iv === '24h' ? day : hm); };
      function drawChart(pts){
        var box = $('tkPlot'); box.textContent = '';
        if (pts.length < 2){ box.appendChild(el('p', 'fine', 'Not enough trades yet to draw a chart.')); return; }
        // Drawn at the box's own width, so one unit is one pixel and the labels stay readable on a phone.
        // The band above the plot is kept clear for the readout.
        var W = Math.max(280, Math.round(box.clientWidth) || 320), H = 250, L = 4, R = 90, T = 46, B = 24, lo = Infinity, hi = -Infinity;
        pts.forEach(function(p){ lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); });
        if (hi === lo){ hi = hi * 1.01 || 1; lo = lo * 0.99; }
        var pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
        var x = function(i){ return L + (W - L - R) * i / (pts.length - 1); }, y = function(v){ return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
        var svg = sv('svg', {viewBox: '0 0 ' + W + ' ' + H, role: 'img'});
        svg.setAttribute('aria-label', 'Price from ' + when(pts[0].t, true) + ' to ' + when(pts[pts.length - 1].t, true) + ': started at ' + fmtPx(pts[0].v) + ', now ' + fmtPx(pts[pts.length - 1].v) + '.');
        for (var gI = 0; gI < 3; gI++){
          var gv = lo + (hi - lo) * (gI + 0.5) / 3, gy = y(gv);
          svg.appendChild(sv('line', {x1: L, x2: W - R, y1: gy, y2: gy, stroke: 'rgba(255,255,255,.07)', 'stroke-width': 1}));
          var lab = sv('text', {x: W - R + 8, y: gy + 4}); lab.textContent = fmtPx(gv); svg.appendChild(lab);
        }
        var d = pts.map(function(p, i){ return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join(' ');
        svg.appendChild(sv('path', {d: d + ' L' + x(pts.length - 1).toFixed(1) + ' ' + (H - B) + ' L' + L + ' ' + (H - B) + ' Z', fill: LINE, 'fill-opacity': 0.1}));
        svg.appendChild(sv('path', {d: d, fill: 'none', stroke: LINE, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'}));
        var t0 = sv('text', {x: L, y: H - 6}); t0.textContent = when(pts[0].t); svg.appendChild(t0);
        var t1 = sv('text', {x: W - R, y: H - 6, 'text-anchor': 'end'}); t1.textContent = when(pts[pts.length - 1].t); svg.appendChild(t1);
        var hair = sv('line', {y1: T, y2: H - B, stroke: 'rgba(255,255,255,.35)', 'stroke-width': 1, visibility: 'hidden'});
        var dot = sv('circle', {r: 4.5, fill: LINE, stroke: '#061412', 'stroke-width': 2, visibility: 'hidden'});
        svg.appendChild(hair); svg.appendChild(dot);
        var tip = el('div', 'tk-tip'), tv = el('b'), tt = el('span'); tip.appendChild(tv); tip.appendChild(tt); tip.hidden = true;
        var point = function(e){
          var r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
          var i = Math.max(0, Math.min(pts.length - 1, Math.round((px - L) / (W - L - R) * (pts.length - 1))));
          hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); hair.setAttribute('visibility', 'visible');
          dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(pts[i].v)); dot.setAttribute('visibility', 'visible');
          tv.textContent = fmtPx(pts[i].v); tt.textContent = when(pts[i].t, true);
          tip.hidden = false;
          var left = x(i) / W * r.width, half = tip.offsetWidth / 2;
          tip.style.left = Math.max(half, Math.min(r.width - half, left)) + 'px';
        };
        var leave = function(){ hair.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; };
        svg.addEventListener('pointermove', point); svg.addEventListener('pointerdown', point); svg.addEventListener('pointerleave', leave);
        box.appendChild(svg); box.appendChild(tip);
      }
      function loadChart(){
        // Each tab is the time between points, as Montra provides them.
        var src = {'1m': ['1m', 96, 1], '5m': ['5m', 96, 1], '15m': ['15m', 96, 1], '1h': ['1h', 96, 1], '24h': ['1d', 96, 1]}[iv] || ['5m', 96, 1], asked = iv;
        getJSON('/api/tokens/' + addr + '/candles?interval=' + src[0] + '&limit=' + src[1]).then(function(j){
          if (asked !== iv) return;
          var pts = (Array.isArray(j.candles) ? j.candles : []).map(function(c){ var p = num(c.close), u = num(c.quoteUsd); return {t: num(c.t), v: p != null && u != null ? p * u : null}; }).filter(function(p){ return p.t && p.v != null && p.v > 0; });
          pts.sort(function(x, y){ return x.t - y.t; });
          if (src[2] > 1) pts = pts.filter(function(p, i){ return (pts.length - 1 - i) % src[2] === 0; });   // keep the newest point and every second one before it
          drawChart(pts);
        }).catch(function(){ var box = $('tkPlot'); box.textContent = ''; box.appendChild(el('p', 'fine', 'The chart could not be loaded right now.')); });
      }
      $('tkRange').addEventListener('click', function(e){ var b = e.target.closest('button'); if (!b) return; iv = b.dataset.iv; press($('tkRange'), b); loadChart(); });

      /* recent trades */
      function loadTrades(){
        getJSON('/api/tokens/' + addr + '/trades?limit=6').then(function(j){
          var box = $('tkTrades'), list2 = Array.isArray(j.trades) ? j.trades : [];
          box.textContent = '';
          if (!list2.length) return box.appendChild(el('p', 'fine', 'No trades yet.'));
          list2.slice(0, 6).forEach(function(t){
            if (!/^0x[0-9a-fA-F]{64}$/.test(t.txHash || '')) return;
            var row = el('a', 'w-act'), left = el('div', '');
            row.href = EXPLORER + '/tx/' + t.txHash; row.target = '_blank'; row.rel = 'noopener';
            left.appendChild(el('b', '', t.isBuy ? 'Buy' : 'Sell'));
            left.appendChild(el('span', '', amtText(units(t.tokenAmount, 18)) + ' ' + (tok ? tok.s : '') + ' for ' + amtText(units(t.quoteAmount, 18)) + ' ' + quoteSym));
            row.appendChild(left); row.appendChild(el('div', 'w-act-when', ago(num(t.t) / 1000)));
            box.appendChild(row);
          });
        }).catch(function(){});
      }

      /* buy / sell */
      var fAmt = $('tkAmt'), fNote = $('tkNote'), fGo = $('tkGo'), fCancel = $('tkCancel'), fSign = $('tkSign'), fMax = $('tkMax'), fBal = $('tkBal'), fQuick = $('tkQuick');
      var note = function(kind, text){ fNote.hidden = !text; fNote.className = 'send-note' + (kind ? ' ' + kind : ''); fNote.textContent = text || ''; };
      var setStep = function(s){ stepNow = s; fAmt.disabled = fMax.disabled = s !== 'edit'; fGo.disabled = s === 'busy'; fGo.textContent = s === 'edit' ? 'Preview' : s === 'busy' ? 'Working…' : 'Confirm ' + side; fCancel.hidden = s !== 'confirm'; };
      var heldToken = function(){ return mine && Array.isArray(mine.tokens) ? mine.tokens.filter(function(t){ return t.address === addr; })[0] || null : null; };
      var pairBalance = function(){ if (!mine) return null; if (/^0x0{40}$/.test(quoteAddr) || !quoteAddr) return mine.hype; var t = (mine.tokens || []).filter(function(x){ return x.address === quoteAddr; })[0]; return t ? t.balance : '0'; };
      function paintTrade(){
        var on = !!auth.user, sym = tok ? tok.s : 'tokens';
        fGo.hidden = !on; fSign.hidden = on; if (!on) fCancel.hidden = true;
        $('tkAmtLabel').textContent = side === 'buy' ? 'Spend (' + quoteSym + ', or $ for dollars)' : 'Sell (' + sym + ', or % of what you hold)';
        fMax.hidden = side !== 'sell';
        fQuick.textContent = '';
        (side === 'buy' ? (quoteSym === 'HYPE' ? ['0.01', '0.05', '0.1', '$5'] : ['$1', '$5', '$20']) : ['25%', '50%', '100%']).forEach(function(v){
          var b = el('button', '', v); b.type = 'button'; b.onclick = function(){ if (stepNow === 'edit'){ fAmt.value = v; note('', ''); } }; fQuick.appendChild(b);
        });
        if (!on) fBal.textContent = '';
        else if (!mine) fBal.textContent = 'Loading your balance…';
        else if (side === 'buy'){ var pb = pairBalance(); fBal.textContent = 'Your balance: ' + (pb != null ? fmtAmt(pb) : '?') + ' ' + quoteSym; }
        else { var h = heldToken(); fBal.textContent = 'You hold: ' + (h ? fmtAmt(h.balance) : '0') + ' ' + sym; }
      }
      function loadMine(){
        if (!auth.user) return;
        fetch('/api/wallet?extra=' + [addr].concat(recentTokens()).slice(0, 20).join(','), {credentials: 'same-origin'}).then(function(r){ return r.json(); }).then(function(j){ if (j.address){ mine = j; paintTrade(); } }).catch(function(){});
      }
      var shareOf = function(balance, pct){
        var p = String(balance).split('.'), frac = p[1] || '', d = frac.length;
        var part = (BigInt(p[0] + frac) * BigInt(Math.round(pct * 100)) / 10000n).toString().padStart(d + 1, '0');
        return (part.slice(0, part.length - d) + (d ? '.' + part.slice(-d) : '')).replace(/\.?0+$/, '') || '0';
      };
      var post = function(body){
        return fetch('/api/wallet/swap', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
          .then(function(r){ return r.json().then(function(j){ j._status = r.status; return j; }, function(){ return {_status: r.status, error: 'The server gave an unreadable answer.'}; }); });
      };
      var showQuote = function(j, isMax){
        var sym = tok ? tok.s : 'tokens';
        pending = {token: addr, side: j.side, amount: isMax ? 'max' : j.amountIn, confirm: true, expect: j.expect, _max: isMax};
        setStep('confirm');
        note('', (j.side === 'buy' ? 'Spend ' + fmtAmt(j.amountIn) + ' ' + j.quoteSymbol + ', receive about ' + fmtAmt(j.amountOut) + ' ' + sym
                                 : 'Sell ' + fmtAmt(j.amountIn) + ' ' + sym + ', receive about ' + fmtAmt(j.amountOut) + ' ' + j.quoteSymbol) + '. This cannot be undone.');
      };
      var waitTx = function(hash){
        var tries = 0;
        return new Promise(function(done){ (function poll(){
          fetch(ELY_RPC, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [hash]})}).then(function(r){ return r.json(); })
            .then(function(j){ if (j.result && j.result.status) return done(j.result.status === '0x1'); if (++tries >= 15) return done(null); setTimeout(poll, 2000); })
            .catch(function(){ if (++tries >= 15) return done(null); setTimeout(poll, 2000); });
        })(); });
      };
      function place(tries){
        var body = {token: pending.token, side: pending.side, amount: pending.amount, confirm: true, expect: pending.expect}, wasMax = pending._max;
        return post(body).then(function(j){
          if (j._status === 401){ clearCache(); paintSignedOut(); setStep('edit'); return note('err', 'Sign in with X first.'); }
          if (j._status === 409 && j.preview){ showQuote(j, wasMax); return note('err', 'The price moved. New quote: ' + fNote.textContent); }
          if (j.error){ setStep('edit'); return note('err', j.error); }
          if (j.waiting){
            if (j.approving) note('', 'Approving the token for Montra first…');
            if (tries > 20){ setStep('edit'); return note('err', 'Still waiting on the network. Nothing was traded. Try again in a minute.'); }
            return new Promise(function(r){ setTimeout(r, 3000); }).then(function(){ return place(tries + 1); });
          }
          if (!j.hash){ setStep('edit'); return note('err', 'The order did not go through.'); }
          rememberToken(addr);
          note('', 'Order sent. Waiting for the network…');
          return waitTx(j.hash).then(function(ok){
            setStep('edit'); fAmt.value = ''; pending = null;
            if (ok === false) note('err', 'The order failed on the network, most likely because the price moved. Nothing was traded, apart from the network fee.');
            else note('ok', (ok ? 'Done. ' : 'Sent, not confirmed yet. ') + (j.side === 'buy' ? 'Bought about ' + fmtAmt(j.amountOut) + ' ' + (tok ? tok.s : '') : 'Sold ' + fmtAmt(j.amountIn) + ' ' + (tok ? tok.s : '') + ' for about ' + fmtAmt(j.amountOut) + ' ' + j.quoteSymbol) + '.');
            loadMine(); loadToken(); loadTrades();
          });
        });
      }
      $('tkSide').addEventListener('click', function(e){ var b = e.target.closest('button'); if (!b || stepNow !== 'edit') return; side = b.dataset.side; press($('tkSide'), b); fAmt.value = ''; note('', ''); paintTrade(); });
      fMax.onclick = function(){ fAmt.value = '100%'; note('', ''); };
      fCancel.onclick = function(){ pending = null; setStep('edit'); note('', ''); };
      $('tkForm').addEventListener('submit', function(e){
        e.preventDefault();
        if (!auth.user || stepNow === 'busy') return;
        if (stepNow === 'confirm' && pending){ setStep('busy'); note('', 'Sending the order…'); return place(0).catch(function(){ setStep('edit'); note('err', 'No answer from the server. Check your wallet before trying again.'); }); }
        var v = fAmt.value.trim().replace(',', '.'), amount = v, isMax = false;
        if (side === 'buy'){
          if (/^\$\d+(\.\d+)?$/.test(v)){
            if (!(quoteUsd > 0)) return note('err', 'There is no dollar price for ' + quoteSym + ' right now. Give the amount in ' + quoteSym + '.');
            amount = (Number(v.slice(1)) / quoteUsd).toFixed(6).replace(/\.?0+$/, '');
          } else if (!/^\d+(\.\d+)?$/.test(v)) return note('err', 'Enter an amount of ' + quoteSym + ', or dollars such as $5.');
        } else {
          var h = heldToken();
          if (/^\d+(\.\d+)?%$/.test(v)){
            var pct = Number(v.slice(0, -1));
            if (!h) return note('err', 'You do not hold this token.');
            if (!(pct > 0 && pct <= 100)) return note('err', 'Enter a share between 1% and 100%.');
            if (pct >= 100){ amount = 'max'; isMax = true; } else amount = shareOf(h.balance, pct);
          } else if (!/^\d+(\.\d+)?$/.test(v)) return note('err', 'Enter an amount of tokens, or a share such as 50%.');
        }
        if (!(amount === 'max' || Number(amount) > 0)) return note('err', 'Enter an amount greater than zero.');
        setStep('busy'); note('', 'Getting a quote…');
        post({token: addr, side: side, amount: amount}).then(function(j){
          if (j._status === 401){ clearCache(); paintSignedOut(); setStep('edit'); return note('err', 'Sign in with X first.'); }
          if (!j.preview || j.error){ setStep('edit'); return note('err', j.error || 'No quote.'); }
          showQuote(j, isMax);
        }).catch(function(){ setStep('edit'); note('err', 'No answer from the server.'); });
      });
      paintToken = function(){ paintTrade(); if (auth.user && !mine) loadMine(); };

      loadToken(); loadChart(); loadTrades(); paintToken();
      setInterval(function(){ loadTrades(); }, 20000);
    })();
  }

  /* ---------- terminal page: typed commands that run from the Montrabot wallet ---------- */
  var termForm = $('termForm');
  if (termForm){
    var tIn = $('termInput'), tBody = $('termBody'), tRun = $('termRun'), tSign = $('termSign');
    var EXPLORER = 'https://elysium.kinetiq.xyz', ELY_RPC = 'https://rpc.elysium.kinetiq.xyz';
    var pendingOrder = null, tBusy = false, isAddr = function(v){ return /^0x[0-9a-fA-F]{40}$/.test(v); };
    var short = function(a){ return a.slice(0, 6) + '…' + a.slice(-4); };
    var say = function(cls, text){ var p = el('p', cls, text); tBody.appendChild(p); tBody.scrollTop = tBody.scrollHeight; return p; };
    var bot = function(text){ return say('bot', text); };
    // The last command that ended in an error, so "try again" can repeat it.
    var baseCmd = '', failedCmd = '';
    var bad = function(text, noRetry){
      var p = say('bot err', text);
      if (noRetry || !baseCmd) return p;
      failedCmd = baseCmd;
      tBody.querySelectorAll('.term-retry').forEach(function(n){ n.remove(); });
      var b = el('button', 'term-pick term-retry', 'try again');
      b.type = 'button';
      b.onclick = function(){ if (!tBusy) run('try again'); };
      p.appendChild(document.createTextNode(' ')); p.appendChild(b);
      return p;
    };
    var busy = function(on){ tBusy = on; tIn.disabled = on || !auth.user; tRun.disabled = on; if (!on && auth.user) tIn.focus(); };
    var post = function(path, body){
      return fetch(path, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
        .then(function(r){ return r.json().then(function(j){ j._status = r.status; return j; }, function(){ return {_status: r.status, error: 'The server gave an unreadable answer.'}; }); });
    };
    var myWallet = function(){
      return fetch(walletUrl(), {credentials: 'same-origin'}).then(function(r){ return r.json(); }).then(function(j){
        if (!j.address) throw new Error(j.error || 'Your wallet could not be loaded.');
        return j;
      });
    };
    // Offer yes / no as buttons as well as typed answers.
    var askConfirm = function(p){
      var row = el('span', 'term-yn'), y = el('button', '', 'yes'), n = el('button', '', 'no');
      y.type = n.type = 'button';
      y.onclick = function(){ if (!tBusy){ row.remove(); run('yes'); } };
      n.onclick = function(){ if (!tBusy){ row.remove(); run('no'); } };
      row.appendChild(y); row.appendChild(n); p.appendChild(row);
      tBody.scrollTop = tBody.scrollHeight;
    };
    var txLine = function(text, hash){
      var p = bot(text + ' '), a = el('a', '', 'View transaction');
      a.href = EXPLORER + '/tx/' + hash; a.target = '_blank'; a.rel = 'noopener';
      p.appendChild(a);
      return p;
    };
    // Ask the network whether a transaction went through. Resolves true, false, or null when it is still unknown.
    var waitTx = function(hash){
      var tries = 0;
      return new Promise(function(done){
        (function poll(){
          fetch(ELY_RPC, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [hash]})})
            .then(function(r){ return r.json(); })
            .then(function(j){ if (j.result && j.result.status) return done(j.result.status === '0x1'); if (++tries >= 15) return done(null); setTimeout(poll, 2000); })
            .catch(function(){ if (++tries >= 15) return done(null); setTimeout(poll, 2000); });
        })();
      });
    };
    var settle = function(hash, okText, failText){
      return waitTx(hash).then(function(ok){
        if (ok === true) bot(okText);
        else if (ok === false) bad(failText);
        else bot('Not confirmed yet. Type balance in a minute to check.');
      });
    };

    // Find a token on Montra by ticker or address. Tickers are not unique, so more than one match is never guessed.
    var findMarket = function(q){
      // Montra's own pair assets (MONTRA, KNTQ and the rest) always mean the official token, never a look-alike.
      var official = PAIRS.filter(function(p){ return p[0].toLowerCase() === q.toLowerCase() && !/^0x0{40}$/.test(p[1]); })[0];
      if (official) q = official[1];
      if (isAddr(q)) return getJSON('/api/tokens/' + q.toLowerCase()).then(function(j){ var t = j.token || j; if (!t || !isAddr(t.address || '')) throw new Error('none'); return t; }, function(){ throw new Error('No Montra token at that address.'); });
      return getJSON('/api/tokens?limit=30&sort=mcap&search=' + encodeURIComponent(q)).then(function(j){
        var hits = list(j).filter(function(t){ return String(t.symbol || '').toLowerCase() === q.toLowerCase() && isAddr(t.address || ''); });
        if (!hits.length) throw new Error('No Montra token with the ticker ' + q.toUpperCase() + '. Check the ticker, or use the token address.');
        if (hits.length > 1){
          var e = new Error('many'); e.q = q; e.head = 'More than one token uses the ticker ' + q.toUpperCase() + '. Pick the one you mean:'; e.choices = hits.slice(0, 5).map(function(t){ var n = norm(t); return {text: n.n + ' · market cap ' + fmtVol(n.mc) + ' · ' + t.address, address: t.address.toLowerCase()}; });
          throw e;
        }
        return hits[0];
      });
    };
    // Find a token the wallet holds, by ticker or address.
    var findHeld = function(q, tokens){
      tokens = (tokens || []).filter(okToken);
      var hits = tokens.filter(function(t){ return isAddr(q) ? t.address === q.toLowerCase() : t.symbol.toLowerCase() === q.toLowerCase(); });
      if (!hits.length) throw new Error('Your wallet holds no ' + (isAddr(q) ? 'token at that address' : q.toUpperCase()) + '.');
      if (hits.length > 1){ var e = new Error('many'); e.q = q; e.head = 'Your wallet holds more than one ' + q.toUpperCase() + '. Pick the one you mean:'; e.choices = hits.map(function(t){ return {text: t.name + ' · ' + fmtAmt(t.balance) + ' · ' + t.address, address: t.address}; }); throw e; }
      return hits[0];
    };
    // A token the wallet holds. If the ticker is not in the list yet (just bought, or just received),
    // look the token up on Montra and ask the network for its balance.
    var heldToken = function(q){
      return myWallet().then(function(w){
        try { return findHeld(q, w.tokens); }
        catch (e){
          if (e.choices) throw e;
          return findMarket(q).then(function(t){
            rememberToken(t.address);
            return myWallet().then(function(w2){ return findHeld(t.address, w2.tokens); });
          }, function(e2){ if (e2 && e2.choices) throw e2; throw e; }).catch(function(e3){ if (e3 && e3.choices) throw e3; throw e; });
        }
      });
    };
    var lastCmd = '';
    var fail = function(e){
      if (e && e.choices){
        var cmdText = lastCmd, at = cmdText.toLowerCase().lastIndexOf(e.q.toLowerCase());
        bad(e.head, true);
        return e.choices.forEach(function(c){
          var p = bot(c.text + ' '), b = el('button', 'term-pick', 'Use this');
          b.type = 'button';
          b.onclick = function(){ if (tBusy || at < 0) return; tBody.querySelectorAll('.term-pick').forEach(function(n){ n.remove(); }); run(cmdText.slice(0, at) + c.address + cmdText.slice(at + e.q.length)); };
          p.appendChild(b);
        });
      }
      bad(e && e.message && e.message !== 'none' ? e.message : 'That did not work. Please try again.');
    };
    var amountOk = function(v){ return /^(max|all)$/i.test(v) || (/^\d+(\.\d+)?$/.test(v) && Number(v) > 0); };
    var amt = function(v){ return /^(max|all)$/i.test(v) ? 'max' : v; };

    var HELP = ['balance · what your wallet holds', 'portfolio · your holdings in dollars, largest first', 'deposit · your address and how to fund the wallet', 'price MONTRABOT · price, market cap and volume',
      'buy MONTRABOT 0.5 · spend 0.5 of the token\'s pair asset (usually HYPE)', 'sell MONTRABOT 1000 · sell part of a token you hold', 'buy MONTRABOT $5 · spend about $5 worth of the pair asset', 'sell 50% MONTRABOT · sell a share of a token you hold', 'sell all MONTRABOT · sell your whole balance of a token',
      'swap 1 HYPE to MONTRABOT · same as buy; swap 1000 MONTRABOT to HYPE sells', 'send 5 HYPE to 0x… · works for tokens too: send 100 MONTRABOT to 0x…',
      'launch name: My Token ticker: TKN \u00b7 launch a token from your wallet (asks for an image)', 'history \u00b7 your wallet\'s recent activity', 'try again \u00b7 repeat the last command that failed', 'A token address works anywhere a ticker does. Every order shows a preview first and only runs after you answer yes.'];

    // Trim a number to at most 6 decimals, as plain text.
    var plain = function(n){ return n.toFixed(6).replace(/\.?0+$/, ''); };
    // A share of a decimal balance, worked out on whole digits so nothing is lost to rounding.
    var share = function(balance, pct){
      var p = String(balance).split('.'), frac = p[1] || '', d = frac.length;
      var part = (BigInt(p[0] + frac) * BigInt(Math.round(pct * 100)) / 10000n).toString().padStart(d + 1, '0');
      return (part.slice(0, part.length - d) + (d ? '.' + part.slice(-d) : '')).replace(/\.?0+$/, '') || '0';
    };
    // The amount may be a plain number, "max", a dollar value ("$5") or, for sells, a share ("50%").
    // Scales a chosen picture down to at most 512 pixels and returns it as base64, so the upload stays small.
    function shrinkImage(file){
      return new Promise(function(done, fail){
        var url = URL.createObjectURL(file), im = new Image();
        im.onload = function(){
          try {
            var max = 512, k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
            c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
            var data = c.toDataURL('image/png');
            URL.revokeObjectURL(url);
            done({type: 'image/png', data: data.slice(data.indexOf(',') + 1)});
          } catch (e) { fail(e); }
        };
        im.onerror = function(){ URL.revokeObjectURL(url); fail(new Error('image')); };
        im.src = url;
      });
    }
    function placeLaunch(o){
      bot('Uploading the image and sending the launch…');
      return post('/api/wallet/launch', o.body).then(function(j){
        if (j.status === 'live' && j.token){
          rememberToken(j.token);
          if (j.hash) txLine('Launch confirmed.', j.hash);
          bot('$' + j.ticker + ' is live on Elysium. CA: ' + j.token);
          var p = bot('Pair ' + j.pair + ' · fee ' + j.feePct + '%. '), a2 = el('a', '', 'Open on Montra');
          a2.href = 'https://montramarkets.xyz/token/' + j.token; a2.target = '_blank'; a2.rel = 'noopener';
          p.appendChild(a2);
          return;
        }
        if (j.status === 'pending' && j.hash){ rememberToken(j.token); return txLine('Launch sent, not confirmed yet. Type balance or history in a minute. The token will be at ' + j.token + '.', j.hash); }
        if (j.hash) txLine('Launch transaction:', j.hash);
        bad(j.error || 'The launch did not go through.');
      });
    }
    function previewSwap(side, q, amount){
      var dollars = /^\$/.test(amount) ? Number(amount.slice(1)) : null, pct = /%$/.test(amount) ? Number(amount.slice(0, -1)) : null, hint = '';
      var lookup = side === 'sell' ? heldToken(q).then(function(h){
        if (pct != null){ amount = pct >= 100 ? 'max' : share(h.balance, pct); hint = pct + '% of your ' + h.symbol; }
        if (dollars != null){
          if (typeof h.usd !== 'number' || !(h.usd > 0)) throw new Error('There is no dollar price for ' + h.symbol + ' right now. Give the amount in tokens, or a share such as 50%.');
          if (dollars >= h.usd) throw new Error('You hold about ' + fmtVol(h.usd) + ' of ' + h.symbol + '. To sell everything, use: sell all ' + h.symbol);
          amount = share(h.balance, dollars / h.usd * 100); hint = 'about $' + dollars;
        }
        return {address: h.address, symbol: h.symbol, name: h.name};
      }) : findMarket(q).then(function(t){
        var n = norm(t), qUsd = num((t.quote || {}).usd);
        if (dollars != null){
          if (!(qUsd > 0)) throw new Error('There is no dollar price for this token\'s pair asset right now. Give the amount in ' + ((t.quote || {}).symbol || 'the pair asset') + ' instead.');
          amount = plain(dollars / qUsd); hint = 'about $' + dollars;
        }
        return {address: t.address.toLowerCase(), symbol: n.s, name: n.n, mc: n.mc};
      });
      return lookup.then(function(t){
        if (!(amount === 'max' || Number(amount) > 0)) throw new Error('That amount is too small to trade.');
        return post('/api/wallet/swap', {token: t.address, side: side, amount: amount}).then(function(j){
          if (!j.preview || j.error) throw new Error(j.error || 'No quote.');
          return {t: t, j: j, max: amount === 'max', hint: hint};
        });
      });
    }
    function showSwap(o){
      var j = o.j, t = o.t, buy = j.side === 'buy';
      bot((buy ? 'Buy ' : 'Sell ') + t.symbol + (t.name && t.name !== t.symbol ? ' (' + t.name + ')' : '') + ' · ' + t.address + (t.mc != null ? ' · market cap ' + fmtVol(t.mc) : ''));
      var hint = o.hint ? ' (' + o.hint + ')' : '';
      var p = bot((buy ? 'Spend ' + fmtAmt(j.amountIn) + ' ' + j.quoteSymbol + hint + ', receive about ' + fmtAmt(j.amountOut) + ' ' + t.symbol
                       : 'Sell ' + fmtAmt(j.amountIn) + ' ' + t.symbol + hint + ', receive about ' + fmtAmt(j.amountOut) + ' ' + j.quoteSymbol)
        + '. The order is cancelled if it would return over ' + j.slippagePct + '% less. Confirm?');
      // Selling everything is sent as 'max', so no dust is left behind by rounding.
      pendingOrder = {kind: 'swap', body: {token: t.address, side: j.side, amount: o.max ? 'max' : j.amountIn, confirm: true, expect: j.expect}, t: t, max: !!o.max, tries: 0};
      askConfirm(p);
    }
    function placeSwap(o){
      return post('/api/wallet/swap', o.body).then(function(j){
        if (j._status === 409 && j.preview){ bad(j.error, true); showSwap({t: o.t, j: j, max: o.max}); return; }
        if (j.error) return bad(j.error);
        if (j.waiting){
          if (j.approving) bot('Approving ' + (o.body.side === 'sell' ? o.t.symbol : 'the pair asset') + ' for Montra first…');
          if (++o.tries > 20) return bad('Still waiting on the network. Nothing was traded. Try the order again in a minute.');
          return new Promise(function(r){ setTimeout(r, 3000); }).then(function(){ return placeSwap(o); });
        }
        if (!j.hash) return bad('The order did not go through.');
        rememberToken(o.t.address);
        txLine('Order sent.', j.hash);
        return settle(j.hash, 'Done. ' + (j.side === 'buy' ? 'Bought about ' + fmtAmt(j.amountOut) + ' ' + o.t.symbol + ' for ' + fmtAmt(j.amountIn) + ' ' + j.quoteSymbol : 'Sold ' + fmtAmt(j.amountIn) + ' ' + o.t.symbol + ' for about ' + fmtAmt(j.amountOut) + ' ' + j.quoteSymbol) + '.',
          'The order failed on the network, most likely because the price moved. Nothing was traded, apart from the network fee.');
      });
    }

    function run(text){
      text = String(text).trim().replace(/\s+/g, ' ');
      if (!text || tBusy) return;
      say('me', text);
      tBody.querySelectorAll('.term-retry').forEach(function(n){ n.remove(); });
      if (/^(try again|retry|again)$/i.test(text)){
        if (!failedCmd) return bot('Nothing to try again.');
        var again = failedCmd; failedCmd = '';
        pendingOrder = null;
        return run(again);
      }
      if (!/^(yes|y|confirm|no|n|cancel)$/i.test(text)){ baseCmd = text; failedCmd = ''; }
      lastCmd = text;
      var w = text.split(' '), cmd = w[0].toLowerCase(), work = null, m;
      var order = pendingOrder; pendingOrder = null;
      tBody.querySelectorAll('.term-yn').forEach(function(n){ n.remove(); });

      if (/^(yes|y|confirm)$/.test(cmd)){
        if (!order) return bot('Nothing to confirm.');
        if (order.kind === 'swap') work = placeSwap(order);
        else if (order.kind === 'launch') work = placeLaunch(order);
        else work = post('/api/wallet/send', order.body).then(function(j){
          if (j._status === 409 && j.needConfirm){ var p2 = say('bot err', j.error + ' Confirm?'); order.body.big = true; pendingOrder = order; return askConfirm(p2); }
          if (j.error || !j.hash) return bad(j.error || 'The transfer did not go through.');
          txLine('Sent ' + fmtAmt(j.amount) + ' ' + order.symbol + ' to ' + short(j.to) + '.', j.hash);
          return settle(j.hash, 'Confirmed.', 'The transfer failed on the network. Nothing moved, apart from the network fee.');
        });
      }
      else if (/^(no|n|cancel)$/.test(cmd)) return bot(order ? 'Cancelled. Nothing was sent.' : 'Nothing to cancel.');
      else if (cmd === 'help' || cmd === '?') return HELP.forEach(function(l){ bot(l); });
      else if (cmd === 'clear'){ tBody.textContent = ''; return; }
      else if (cmd === 'history' || cmd === 'activity') work = fetch('/api/wallet/history', {credentials: 'same-origin'}).then(function(r){ return r.json(); }).then(function(j){
        if (!Array.isArray(j.items)) throw new Error(j.error || 'Activity could not be loaded right now.');
        var items = j.items.filter(okActivity);
        if (!items.length) return bot('Nothing yet.');
        items.slice(0, 8).forEach(function(e){ txLine(e.kind + ' · ' + (moveText(e) || '—') + ' · ' + ago(e.time) + '.', e.hash); });
      });
      else if (cmd === 'launch'){
        if (!/name\s*:/i.test(text) || !/(ticker|symbol)\s*:/i.test(text)) return bot('Use: launch name: My Token ticker: TKN (optional: pair: HYPE fee: 1 snipe: 10 desc: a few words). You will be asked for the logo image next.');
        var launchText = text, launchId = '';
        try { var rb = new Uint8Array(16); crypto.getRandomValues(rb); launchId = Array.prototype.map.call(rb, function(b){ return b.toString(16).padStart(2, '0'); }).join(''); } catch (e) { return bad('This browser cannot start a launch.'); }
        work = post('/api/wallet/launch', {text: launchText, nonce: launchId}).then(function(j){
          if (j.error || !j.preview) throw new Error(j.error || 'The launch could not be prepared.');
          bot('Launch ' + j.name + ' ($' + j.ticker + ') · pair ' + j.pair + ' · fee ' + j.feePct + '%' + (j.snipe ? ' · anti-snipe ' + j.snipe + 's' : '') + ' · 1 billion supply · creator fees to your wallet.');
          var p = bot('Now choose the logo image (PNG or JPG). '), pick = el('button', 'term-pick', 'choose image');
          pick.type = 'button';
          pick.onclick = function(){
            if (tBusy) return;
            var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
            inp.onchange = function(){
              var f = inp.files && inp.files[0]; if (!f) return;
              busy(true);
              shrinkImage(f).then(function(img){
                pick.remove();
                var p3 = bot('Image ready (' + Math.max(1, Math.round(img.data.length * 0.75 / 1024)) + ' KB). This creates a real token from your wallet and cannot be undone. Confirm?');
                pendingOrder = {kind: 'launch', body: {text: launchText, nonce: launchId, image: img, confirm: true}, name: j.name, ticker: j.ticker};
                askConfirm(p3);
              }, function(){ bad('That image could not be read. Choose a PNG or JPG.', true); }).then(function(){ busy(false); });
            };
            inp.click();
          };
          p.appendChild(pick);
        });
      }
      else if (cmd === 'address') work = myWallet().then(function(j){ bot(j.address); });
      else if (cmd === 'deposit') work = myWallet().then(function(j){
        var p = bot(j.address + ' '), c = el('button', 'term-pick', 'copy');
        c.type = 'button';
        c.onclick = function(){ try { navigator.clipboard.writeText(j.address).then(function(){ c.textContent = 'copied'; }, function(){}); } catch (e) {} };
        p.appendChild(c);
        bot('Send HYPE or Elysium tokens to this address on the Elysium network (chain 99901). Funds sent on any other network will not arrive here and may be lost. Keep a little HYPE for network fees.');
      });
      else if (/^(portfolio|port|pf)$/.test(cmd)) work = myWallet().then(function(j){
        var tokens = (j.tokens || []).filter(okToken);
        // Dollar prices: HYPE from Montra's pair data, and Montra's own price for any token without one.
        var hypeUsd = getJSON('/api/tokens?limit=30&sort=volume').then(function(r){
          var hit = list(r).filter(function(t){ return t.quote && /^0x0{40}$/.test(t.quote.address || '') && num(t.quote.usd) > 0; })[0];
          return hit ? num(hit.quote.usd) : null;
        }, function(){ return null; });
        var priced = tokens.map(function(t){
          if (typeof t.usd === 'number') return Promise.resolve(t.usd);
          return getJSON('/api/tokens/' + t.address).then(function(r){ var px = norm(r.token || r).px; return px != null ? px * Number(t.balance) : null; }, function(){ return null; });
        });
        return Promise.all([hypeUsd].concat(priced)).then(function(v){
          var rows = [{sym: 'HYPE', bal: j.hype, usd: v[0] != null && j.hype != null ? v[0] * Number(j.hype) : null}];
          tokens.forEach(function(t, i){ rows.push({sym: t.symbol, bal: t.balance, usd: v[i + 1]}); });
          rows.sort(function(x, y){ return (y.usd == null ? -1 : y.usd) - (x.usd == null ? -1 : x.usd); });
          var total = 0, missing = 0;
          rows.forEach(function(r){ if (r.usd == null) missing++; else total += r.usd; });
          bot('Total: about ' + fmtVol(total) + (missing ? ' (' + missing + ' without a price, not counted)' : ''));
          rows.forEach(function(r){ bot((r.bal != null ? fmtAmt(r.bal) : '?') + ' ' + r.sym + ' · ' + (r.usd == null ? 'no price' : r.usd < 0.01 ? '< $0.01' : fmtVol(r.usd) + (total > 0 ? ' · ' + Math.round(r.usd / total * 100) + '%' : ''))); });
          if (j.tokens === null) bot('Tokens could not be loaded right now, so only HYPE is shown.');
        });
      });
      else if (/^(balance|bal|balances|wallet)$/.test(cmd)) work = myWallet().then(function(j){
        bot((j.hype != null ? fmtAmt(j.hype) : '?') + ' HYPE');
        if (j.tokens === null) return bot('Tokens could not be loaded right now.');
        (j.tokens || []).filter(okToken).forEach(function(t){ bot(fmtAmt(t.balance) + ' ' + t.symbol + (typeof t.usd === 'number' ? ' · ' + (t.usd < 0.01 ? '< $0.01' : fmtVol(t.usd)) : '')); });
      });
      else if (cmd === 'price'){
        if (!w[1]) return bot('Use: price MONTRABOT');
        work = findMarket(w[1]).then(function(t){ var n = norm(t); bot(n.s + (n.n ? ' (' + n.n + ')' : '') + ' · ' + fmtPx(n.px) + ' · 24h ' + fmtPct(n.chg) + ' · market cap ' + fmtVol(n.mc) + ' · 24h volume ' + fmtVol(n.vol)); bot(t.address); });
      }
      else if (cmd === 'send'){
        m = /^send (\S+) (\S+) to (\S+)$/i.exec(text);
        if (!m || !amountOk(m[1])) return bot('Use: send 5 HYPE to 0x…');
        if (!isAddr(m[3])) return bad('Enter a valid address: 0x followed by 40 characters.');
        var hype = /^hype$/i.test(m[2]);
        work = (hype ? Promise.resolve(null) : heldToken(m[2])).then(function(t){
          var sym = t ? t.symbol : 'HYPE';
          var p = bot('Send ' + (amt(m[1]) === 'max' ? (t ? 'all your ' + sym : 'your whole HYPE balance, less the network fee,') : m[1] + ' ' + sym) + (t ? ' (' + t.address + ')' : '') + ' to ' + m[3] + '. This cannot be undone. Confirm?');
          pendingOrder = {kind: 'send', symbol: sym, body: {to: m[3], amount: amt(m[1]), token: t ? t.address : undefined}};
          askConfirm(p);
        });
      }
      else if (cmd === 'buy' || cmd === 'sell'){
        // The amount and the token may come in either order: "sell all MONTRABOT", "sell 50% MONTRABOT", "buy $5 MONTRABOT".
        var isAmt = function(v){ return /^(all|max)$/i.test(v || '') || /^\$?\d+(\.\d+)?%?$/.test(v || ''); };
        if (cmd === 'sell' && /^(all|max)$/i.test(w[1] || '') && /^tokens?$/i.test(w[2] || '') && w[3]) w.splice(2, 1);
        if (w.length === 3 && isAmt(w[1]) && !isAmt(w[2])) w = [w[0], w[2], w[1]];
        var raw = w[2] || '', val = Number(raw.replace(/[$%]/g, ''));
        var okForm = /^(all|max)$/i.test(raw) ? cmd === 'sell'
          : /^\$\d+(\.\d+)?$/.test(raw) ? val > 0
          : /^\d+(\.\d+)?%$/.test(raw) ? cmd === 'sell' && val > 0 && val <= 100
          : /^\d+(\.\d+)?$/.test(raw) && val > 0;
        if (!w[1] || w.length !== 3 || !okForm) return bot(cmd === 'buy' ? 'Use: buy MONTRABOT 0.5 (the amount of the pair asset to spend), or: buy MONTRABOT $5' : 'Use: sell MONTRABOT 1000, sell 50% MONTRABOT, or: sell all MONTRABOT');
        work = previewSwap(cmd, w[1], amt(raw)).then(showSwap);
      }
      else if (cmd === 'swap'){
        m = /^swap (\S+) (\S+) (?:to|for) (\S+)$/i.exec(text);
        if (!m || !amountOk(m[1])) return bot('Use: swap 1 HYPE to MONTRABOT, or: swap 1000 MONTRABOT to HYPE');
        var fromSym = m[2], toSym = m[3], selling = null;
        // Decide the side: if the wallet holds the first asset as a Montra token and the second is its pair, it is a sell.
        work = (/^hype$/i.test(fromSym) ? Promise.resolve(null) : heldToken(fromSym).catch(function(e){ if (e && e.choices) throw e; return null; })).then(function(held){
          var buyIt = function(){
            if (amt(m[1]) === 'max') throw new Error('Give an amount to spend, for example: swap 1 ' + fromSym.toUpperCase() + ' to ' + toSym.toUpperCase());
            return previewSwap('buy', toSym, m[1]).then(function(o){
              if (o.j.quoteSymbol.toLowerCase() !== fromSym.toLowerCase()) throw new Error(o.t.symbol + ' trades against ' + o.j.quoteSymbol + ' on Montra, not ' + fromSym.toUpperCase() + '. Try: swap ' + m[1] + ' ' + o.j.quoteSymbol + ' to ' + o.t.symbol);
              return o;
            });
          };
          if (!held) return buyIt();
          return previewSwap('sell', held.address, amt(m[1])).then(function(o){
            if (o.j.quoteSymbol.toLowerCase() !== toSym.toLowerCase()) throw new Error(o.t.symbol + ' trades against ' + o.j.quoteSymbol + ' on Montra, not ' + toSym.toUpperCase() + '. Try: swap ' + m[1] + ' ' + o.t.symbol + ' to ' + o.j.quoteSymbol);
            return o;
          }, function(e){
            // The first asset is held but is not itself a Montra launch (a pair asset such as KNTQ): treat it as a buy.
            if (/no Montra pool/.test(e && e.message || '')) return buyIt();
            throw e;
          });
        }).then(showSwap);
      }
      else return bot('Unknown command. Type help to see what works.');

      if (work){ busy(true); Promise.resolve(work).catch(fail).then(function(){ busy(false); }); }
    }
    termForm.addEventListener('submit', function(e){ e.preventDefault(); var v = tIn.value; tIn.value = ''; run(v); });
    document.querySelectorAll('[data-cmd]').forEach(function(b){ b.addEventListener('click', function(){ if (auth.user && !tBusy){ tIn.value = b.dataset.cmd; tIn.focus(); } }); });

    var termOn = null;
    paintTerm = function(){
      var on = !!auth.user;
      if (on === termOn) return;
      termOn = on;
      tIn.disabled = !on; tRun.hidden = !on; tSign.hidden = on;
      tIn.placeholder = on ? 'Type a command, or help' : 'Sign in with X to use the terminal';
      tBody.textContent = '';
      bot(on ? 'Signed in as @' + auth.user.username + '. Type help to see the commands.' : 'Sign in with X to trade from your Montrabot wallet.');
      if (on) myWallet().catch(function(){});   // makes sure the wallet exists before the first order
    };
    paintTerm();
  }

  /* ---------- home: wireframe sphere ---------- */
  var c = $('orb');
  if (c){
    var ctx = c.getContext('2d'), S = c.width, R = S * .36, ang = 0;
    var orb = function(){
      ctx.clearRect(0, 0, S, S);
      var cx = S / 2, cy = S * .42;
      var gl = ctx.createRadialGradient(cx, cy, R * .2, cx, cy, R * 1.25);
      gl.addColorStop(0, 'rgba(80,210,193,.20)'); gl.addColorStop(1, 'rgba(80,210,193,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, 7); ctx.fill();
      var body = ctx.createRadialGradient(cx - R * .3, cy - R * .4, R * .1, cx, cy, R);
      body.addColorStop(0, '#1d4a42'); body.addColorStop(.6, '#0a1a17'); body.addColorStop(1, '#04100e');
      ctx.fillStyle = body; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
      ctx.lineWidth = 1;
      var N = 46;
      for (var k = 0; k < N; k++){
        var a = ang + k * Math.PI / N;
        var rx = R * (1.02 + .22 * Math.sin(a * 2)), ry = R * (.28 + .5 * Math.abs(Math.cos(a)));
        ctx.strokeStyle = (k % 2 ? 'rgba(80,210,193,' : 'rgba(151,252,228,') + (.10 + .16 * Math.abs(Math.sin(a))) + ')';
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, a * .9 + .4, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(200,255,240,.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
      ang += .0022;
      if (!reduce) requestAnimationFrame(orb);
    };
    orb();
  }
})();
