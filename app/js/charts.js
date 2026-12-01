// Diagrams of a plain STV count for the protocol, drawn as SVG from the
// votes of each step (see STV.prototype.run's trace).

(function() {

function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function num(x) {
    return (Math.round(x * 100) / 100).toString().replace('.', ',');
}

function color(i) {
    return 'hsl(' + (i * 137.5 % 360) + ', 55%, 60%)';
}

// For each step: votes per candidate (by index), who is elected so far,
// the exhausted votes, and the step's action with its transfers.
function steps(setup, trace) {
    var quota = trace.quota, elected = {}, exhausted = 0, out = [];
    trace.forEach(function(t, k) {
        var votes = {};
        t.scores.forEach(function(f) { votes[f[1] - 1] = f[0]; });
        for (var e in elected) votes[e] = quota;
        out.push({votes: votes, elected: Object.assign({}, elected), exhausted: exhausted, winner: t.winner ? t.winner - 1 : null,
                  action: t.elected ? {cand: t.elected - 1, won: true} : t.removed ? {cand: t.removed - 1, won: false} : null});
        if (t.winner) out[k].elected[t.winner - 1] = true;
        if (!out[k].action) return;
        var c = out[k].action.cand, next = {};
        trace[k + 1].scores.forEach(function(f) { next[f[1] - 1] = f[0]; });
        var moved = out[k].action.won ? t.scores.filter(function(f) { return f[1] - 1 == c; })[0][0] - quota : votes[c];
        var gains = {}, given = 0;
        for (var d in next) {
            var g = next[d] - (votes[d] || 0);
            if (d != c && g > 1e-9) { gains[d] = g; given += g; }
        }
        out[k].gains = gains;
        out[k].lost = Math.max(0, moved - given);
        exhausted += out[k].lost;
        if (out[k].action.won) elected[c] = true;
    });
    return out;
}

// Room for the longest name in 11px text.
function nameWidth(setup) {
    return 20 + 6.5 * Math.max.apply(null, setup.candidates.map(function(c) { return c.name.length; }).concat(11));
}

// A name in so many characters: whole, "D. Moravčíková", "D. M." or cut.
function fit(s, chars) {
    var p = s.split(' '), first = p.slice(0, -1).map(function(w) { return w[0] + '.'; }).join(' ');
    if (p.length < 2) return shorten(s, chars);
    return [s, first + ' ' + p[p.length - 1], first + ' ' + p[p.length - 1][0] + '.'].filter(function(f) { return f.length <= chars; })[0] ||
        shorten(s, chars);
}

function shorten(s, chars) {
    return s.length > chars ? s.slice(0, Math.max(1, chars - 1)) + '…' : s;
}

function caption(setup, s) {
    var c = setup.candidates[s.action ? s.action.cand : s.winner], end = c && ({M: '', F: 'a'}[c.gender] ?? '(a)');
    if (!s.action) return s.winner != null ? esc(c.name) + ' zvolen' + end : 'Konec';
    return esc(c.name) + (s.action.won ? ' zvolen' : ' vyřazen') + end;
}

// Variant A: columns of the steps, bands where the votes go; the votes in the boxes, the quota on the last column.
// Laid out for a width of about 1000, the picture then scales to the page.
function flow(setup, st, total, quota) {
    var n = setup.candidates.length, colW = 30, gap = 6, H = 28 * n + 80, name = nameWidth(setup) * 12 / 11;
    var left = name + 34, right = name + 110;
    var step = st.length > 1 ? Math.max(70, (1000 - left - right - colW) / (st.length - 1)) : 0;
    var W = left + step * (st.length - 1) + colW + right;
    var scale = (H - 54 - gap * (n + 1)) / total;
    var svg = [];
    // box positions: [column][candidate or 'x'] = {y, h}
    var boxes = st.map(function(s) {
        var y = 10, b = {};
        for (var i = 0; i < n; i++) {
            var v = s.votes[i] || 0;
            if (v > 1e-9) { b[i] = {y: y, h: v * scale, v: v}; y += v * scale + gap; }
        }
        if (s.exhausted > 1e-9) b.x = {y: y, h: s.exhausted * scale, v: s.exhausted};
        return b;
    });
    function band(x0, y0, x1, y1, h, fill) {
        var m = (x0 + x1) / 2;
        svg.push('<path d="M' + x0 + ' ' + y0 + ' C' + m + ' ' + y0 + ' ' + m + ' ' + y1 + ' ' + x1 + ' ' + y1 +
                 ' L' + x1 + ' ' + (y1 + h) + ' C' + m + ' ' + (y1 + h) + ' ' + m + ' ' + (y0 + h) + ' ' + x0 + ' ' + (y0 + h) +
                 ' Z" fill="' + fill + '" fill-opacity="0.45"/>');
    }
    st.forEach(function(s, k) {
        if (k == st.length - 1) return;
        var x0 = left + k * step + colW, x1 = left + (k + 1) * step, b0 = boxes[k], b1 = boxes[k + 1];
        var inTop = {}; // filled part of each next box
        for (var key in b1) inTop[key] = b1[key].y;
        var c = s.action.cand;
        for (var key in b0) {
            var from = b0[key], y = from.y, keep = from.h;
            if (key == c) keep = s.action.won ? st[k + 1].votes[c] * scale : 0; // the elected keeps the quota
            if (keep > 0.01 && b1[key]) {
                band(x0, y, x1, inTop[key], keep, key == 'x' ? '#999' : color(key));
                inTop[key] += keep; y += keep;
            }
            if (key == c) {
                for (var d in s.gains) {
                    var h = s.gains[d] * scale;
                    band(x0, y, x1, inTop[d], h, color(c));
                    inTop[d] += h; y += h;
                }
                if (s.lost > 1e-9 && b1.x) {
                    band(x0, y, x1, inTop.x, s.lost * scale, color(c));
                    inTop.x += s.lost * scale;
                }
            }
        }
    });
    var below = 0; // the lowest label in the column, so that labels of thin boxes do not overlap
    function apart(y) { return below = Math.max(y, below + 13); }
    boxes.forEach(function(b, k) {
        var x = left + k * step, last = k == boxes.length - 1;
        below = 0;
        for (var key in b) {
            var won = key != 'x' && st[k].elected[key], v = b[key].v, mid = b[key].y + b[key].h / 2 + 4;
            // Where the quota is marked, the number goes into the part up to it.
            var over = last && key != 'x' && v >= quota - 1e-9, at = over ? b[key].y + Math.min(b[key].h, quota * scale) / 2 + 4 : mid;
            svg.push('<rect x="' + x + '" y="' + b[key].y + '" width="' + colW + '" height="' + Math.max(1, b[key].h) +
                     '" fill="' + (key == 'x' ? '#999' : color(key)) + '"' + (won ? ' stroke="#060" stroke-width="2"' : '') +
                     '><title>' + (key == 'x' ? 'Nepřenosné hlasy' : esc(setup.candidates[key].name)) + ': ' + num(v) + '</title></rect>');
            if (b[key].h >= 13) svg.push('<text x="' + (x + colW / 2) + '" y="' + at + '" text-anchor="middle" font-size="11">' + num(v) + '</text>');
            var label = key == 'x' ? 'Nepřenosné' : esc(setup.candidates[key].name);
            if (k == 0) svg.push('<text x="' + (x - 4) + '" y="' + apart(mid) + '" text-anchor="end" font-size="12">' + label + '</text>');
            if (!last) continue;
            // The quota on the last column: a dashed mark in each box that reaches it.
            if (over) svg.push('<line x1="' + (x - 4) + '" x2="' + (x + colW + 4) + '" y1="' + (b[key].y + quota * scale) + '" y2="' +
                               (b[key].y + quota * scale) + '" stroke="#000" stroke-dasharray="3,2"/>');
            svg.push('<text x="' + (x + colW + 8) + '" y="' + apart(mid) + '" font-size="12">' + label + ' ' + num(v) +
                     (over ? (v > quota + 1e-9 ? ' > kvóta ' : ' = kvóta ') + num(quota) : '') + '</text>');
        }
        if (last) return;
        // Under each step: who, and what happened; cut only what does not fit.
        var s = st[k], c = setup.candidates[s.action.cand];
        svg.push('<g text-anchor="middle" font-size="11"><title>' + (k + 1) + '. ' + caption(setup, s) + '</title>' +
                 '<text x="' + (x + colW + step / 2) + '" y="' + (H - 24) + '">' + (k + 1) + '.</text>' +
                 '<text x="' + (x + colW + step / 2) + '" y="' + (H - 10) + '" fill="' + (s.action.won ? '#060' : '#a00') + '">' +
                 (s.action.won ? '✓ ' : '✗ ') + esc(fit(c.name, Math.floor(step / 6.2) - 2)) + '</text></g>');
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 ' + W + ' ' + H + '">' + svg.join('') + '</svg>';
}

// Variant B: one bar chart per step, with the quota.
function bars(setup, st, quota, total) {
    var n = setup.candidates.length, rowH = 16, nameW = nameWidth(setup), W = nameW + 190, barW = W - nameW - 50;
    var max = Math.max(quota, Math.max.apply(null, st.map(function(s) {
        return Math.max.apply(null, Object.keys(s.votes).map(function(k) { return s.votes[k]; }));
    })));
    return '<div class="stv_bars">' + st.map(function(s, k) {
        var svg = [], y = 4;
        for (var i = 0; i < n; i++) {
            if (!(s.votes[i] > 1e-9)) continue;
            var w = s.votes[i] / max * barW, acted = s.action && s.action.cand == i;
            svg.push('<text x="' + (nameW - 4) + '" y="' + (y + 12) + '" text-anchor="end" font-size="11"' + (acted ? ' font-weight="bold"' : '') + '>' + esc(setup.candidates[i].name) + '</text>');
            svg.push('<rect x="' + nameW + '" y="' + (y + 2) + '" width="' + Math.max(1, w) + '" height="' + (rowH - 4) + '" fill="' +
                     (s.elected[i] ? '#6b6' : acted && !s.action.won ? '#d55' : acted ? '#393' : '#8ab') + '"/>');
            svg.push('<text x="' + (nameW + w + 4) + '" y="' + (y + 12) + '" font-size="10">' + num(s.votes[i]) + '</text>');
            y += rowH;
        }
        var qx = nameW + quota / max * barW;
        svg.push('<line x1="' + qx + '" y1="0" x2="' + qx + '" y2="' + (y + 2) + '" stroke="#000" stroke-dasharray="3,3"/>');
        var h = y + 8;
        return '<div><b>' + (s.action ? (k + 1) + '. krok: ' : '') + caption(setup, s) + '</b>' +
               (s.exhausted > 1e-9 ? ' <small>(nepřenosné: ' + num(s.exhausted) + ')</small>' : '') +
               '<br><svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + h + '">' + svg.join('') + '</svg></div>';
    }).join('') + '</div><p><small>Přerušovaná čára je kvóta ' + num(quota) + '. Zeleně zvolení, červeně vyřazený v daném kroku.</small></p>';
}

function charts(setup, trace, h) {
    // Removing a candidate without votes changes nothing to draw.
    var t = trace.filter(function(e) {
        return !e.removed || e.scores.some(function(f) { return f[1] == e.removed && f[0] > 1e-9; });
    });
    t.quota = trace.quota;
    var st = steps(setup, t);
    var total = Object.keys(st[0].votes).reduce(function(a, k) { return a + st[0].votes[k]; }, 0);
    if (!(total > 0)) return '<p>Žádné hlasy.</p>';
    return '<' + h + '>Varianta A: tok hlasů</' + h + '><div class="stv_flow">' + flow(setup, st, total, t.quota) + '</div>' +
           '<p><small>Sloupce jsou kroky sčítání, šířka pásu je počet hlasů. Zelený rámeček: zvolený kandidát.</small></p>' +
           '<' + h + '>Varianta B: hlasy v jednotlivých krocích</' + h + '>' + bars(setup, st, t.quota, total);
}

// One chart of a count, for the new report: the flow with the votes and the quota.
window.stv_flow = function(setup, trace) {
    var t = trace.filter(function(e) {
        return !e.removed || e.scores.some(function(f) { return f[1] == e.removed && f[0] > 1e-9; });
    });
    t.quota = trace.quota;
    if (t.length < 2) return '';
    var st = steps(setup, t), total = Object.keys(st[0].votes).reduce(function(a, k) { return a + st[0].votes[k]; }, 0);
    if (!(total > 0)) return '';
    return '<div class="stv_flow">' + flow(setup, st, total, t.quota) + '</div><p><small>Sloupce jsou kroky sčítání s počty hlasů, ' +
        'šířka pásu je počet přecházejících hlasů. Pod krokem: ✗ vyřazen, ✓ zvolen. Zelený rámeček: zvolený kandidát, přerušovaná čára: kvóta.</small></p>';
};

// A plain count is one trace; with ordered positions or gender limits each
// cycle elects one mandate, drawn on its own.
window.stv_charts = function(setup, trace) {
    if (!trace.cycles) return '<h2>Průběh sčítání v grafech</h2>' + charts(setup, trace, 'h3');
    return '<h2>Průběh sčítání v grafech</h2>' + trace.cycles.map(function(t, i) {
        return '<h3>Cyklus č. ' + (i + 1) + ': ' + (i < setup.orderedCount ? 'pozice č. ' : 'mandát č. ') + (i + 1) +
               (t.length && t[t.length - 1].winner ? '' : ' (nikdo nezvolen)') + '</h3>' + charts(setup, t, 'h4');
    }).join('');
};

})();
