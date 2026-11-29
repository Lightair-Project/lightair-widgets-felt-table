// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Felt Table: shared theme calculation, card-suit icons and helpers.
var FT = (function () {
  var root = document.documentElement;

  function rgb(hex, fallback) {
    var h = String(hex || fallback).replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) h = fallback.replace('#', '');
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function theme(f) {
    var fc = rgb(f.feltColor, '#1f5a3d');
    var gc = rgb(f.accent, '#d9b45a');
    var gold = f.accent || '#d9b45a';
    var felt = f.feltColor || '#1f5a3d';
    var op = (f.plateOpacity == null ? 92 : +f.plateOpacity) / 100;
    var fs = (f.textSize == null ? 100 : +f.textSize) / 100;
    var d = 0.7;
    var gRgba = function (a) { return 'rgba(' + gc[0] + ',' + gc[1] + ',' + gc[2] + ',' + a + ')'; };
    var backs = {
      lattice: 'repeating-linear-gradient(45deg,' + gRgba(0.7) + ' 0 2px,transparent 2px 9px),repeating-linear-gradient(-45deg,' + gRgba(0.7) + ' 0 2px,transparent 2px 9px),#7a1f2b',
      diamonds: 'radial-gradient(circle at 50% 50%,' + gold + ' 0 3px,transparent 3.5px) 0 0/12px 12px,#7a1f2b',
      stripes: 'repeating-linear-gradient(90deg,' + gold + ' 0 3px,#7a1f2b 3px 9px)'
    };
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--gold', gold);
    set('--gold-soft', gRgba(0.6));
    set('--gold-chat', gRgba(0.75));
    set('--gold-div', gRgba(0.5));
    set('--felt', felt);
    set('--plate', 'radial-gradient(rgba(255,255,255,.04) 1px,transparent 1.6px) 0 0/7px 7px,rgba(' +
      Math.round(fc[0] * d) + ',' + Math.round(fc[1] * d) + ',' + Math.round(fc[2] * d) + ',' + op + ')');
    set('--deep', 'rgb(' + Math.round(fc[0] * 0.45) + ',' + Math.round(fc[1] * 0.45) + ',' + Math.round(fc[2] * 0.45) + ')');
    set('--back', backs[f.cardBack] || backs.lattice);
    set('--fs', String(fs));
  }
  Kit.onFields(theme);

  var SUITS = {
    heart: '<path class="su" d="M12 21C4 15 2 11 2 8a5 5 0 0110-1 5 5 0 0110 1c0 3-2 7-10 13z"/>',
    diamond: '<path class="su" d="M12 2l8 10-8 10L4 12z"/>',
    spade: '<path class="su" d="M12 2C7 8 3 11 3 15a4.5 4.5 0 008 2c-.2 2-1 3.5-2.5 5h7C13 20.5 12.2 19 12 17a4.5 4.5 0 008-2c0-4-4-7-8-13z"/>',
    club: '<path class="su" d="M12 3a4 4 0 00-3.4 6A4.5 4.5 0 107 17.5c1.6 0 2.9-.6 4-1.5-.2 2-1 3.8-2 5.5h6c-1-1.7-1.8-3.5-2-5.5 1.1.9 2.4 1.5 4 1.5A4.5 4.5 0 1015.4 9 4 4 0 0012 3z"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>'
  };

  function svg(name, cls, style) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"' +
      (style ? ' style="' + style + '"' : '') + '>' + (SUITS[name] || '') + '</svg>';
  }

  var NAMES = ['#ffb3d0', '#9ff0cc', '#ffd98a', '#c9bbff', '#a9f5c4'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  // Short display amount: "$25.00" -> "$25", "$12.50" -> "$12.50"
  function shortMoney(s) {
    return String(s || '').replace(/\.00$/, '');
  }

  // Extract months integer from Kit.amount(e) for sub events (never shows tier/gift counts)
  function subMonths(e) {
    var a = Kit.amount(e);
    var m = /^(\d+)\s*months?$/i.exec(a || '');
    return m ? m[1] : '';
  }

  return {
    svg: svg,
    nameColour: nameColour,
    shortMoney: shortMoney,
    subMonths: subMonths
  };
})();

// Felt Table alerts: dealt as a playing card from the left, with a chip dropping on the right.
var al = document.getElementById('al');
var R = '#c0392b', K = '#1c1a17';
var CR = { red: '#b3261e', blue: '#2a5fa8', black: '#2b2b2b' };
var CARDS = {
  follow: { rank: 'J', suit: 'club', ink: K, chip: CR.black },
  sub: { rank: 'Q', suit: 'heart', ink: R, chip: CR.red },
  paid: { rank: 'K', suit: 'diamond', ink: R, chip: CR.blue },
  cheer: { rank: '10', suit: 'spade', ink: K, chip: CR.red },
  raid: { rank: 'A', suit: 'spade', ink: K, chip: CR.black },
  redeem: { rank: '9', suit: 'diamond', ink: R, chip: CR.blue }
};

function chipData(e, k) {
  if (k === 'follow') return { v: '+1', u: 'new' };
  if (k === 'sub') {
    var m = FT.subMonths(e);
    return m ? { v: 'x' + m, u: m === '1' ? 'month' : 'months' } : { v: '+1', u: 'sub' };
  }
  if (k === 'paid') {
    var amt = FT.shortMoney(Kit.amount(e));
    return { v: amt || '+1', u: 'tip' };
  }
  if (k === 'cheer') {
    var bits = e.paid && e.paid.amount ? Math.round(e.paid.amount) : 0;
    return { v: bits ? String(bits) : '★', u: 'bits' };
  }
  if (k === 'raid') {
    return { v: String((e.kind && e.kind.viewers) || 0), u: 'players' };
  }
  if (k === 'redeem') {
    var pts = e.paid && e.paid.amount ? Math.round(e.paid.amount) : 0;
    return { v: pts ? String(pts) : '★', u: 'points' };
  }
  return { v: '+1', u: '' };
}

function tagText(e, k, f) {
  var base = f[k + 'Text'] || k;
  if (k === 'sub') {
    var m = FT.subMonths(e);
    if (m) return base + ', month ' + m;
  }
  return base;
}

function messageHtml(e, k, f) {
  if (k === 'redeem') return Kit.esc(e.headline || e.text || '');
  if (f.showMessage !== false && e.text) return Kit.message(e, '1.15em');
  if (k === 'follow') return Kit.esc(f.followLine || 'pulled up a chair and joined the table.');
  if (k === 'raid') return Kit.esc(f.raidLine || 'is bringing the whole table over to sit in.');
  if (k === 'sub') return Kit.esc(f.subLine || 'took a seat at the table!');
  return '';
}

Kit.alerts({
  outMs: 320,
  show: function (e, k, f) {
    var cfg = CARDS[k] || CARDS.follow;
    var ch = chipData(e, k);
    al.classList.remove('on', 'out');
    al.style.setProperty('--cr', cfg.chip);

    var rk = document.getElementById('rk');
    var pp = document.getElementById('pp');
    var bg = document.getElementById('bg');
    rk.textContent = cfg.rank;
    rk.style.color = cfg.ink;
    pp.style.color = cfg.ink;
    bg.style.color = cfg.ink;
    pp.innerHTML = FT.svg(cfg.suit);
    bg.innerHTML = FT.svg(cfg.suit);

    document.getElementById('tag').textContent = tagText(e, k, f);
    document.getElementById('who').textContent = Kit.name(e);
    document.getElementById('msg').innerHTML = messageHtml(e, k, f);

    var cv = document.getElementById('cv');
    cv.textContent = ch.v;
    cv.className = 'dp v' + (ch.v.length >= 6 ? ' xs' : ch.v.length >= 4 ? ' sm' : '');
    document.getElementById('cu').textContent = ch.u;

    void al.offsetWidth;
    al.classList.add('on');
  },
  hide: function () {
    al.classList.remove('on');
    al.classList.add('out');
  }
});
