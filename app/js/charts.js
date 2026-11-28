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
        out.push({votes: votes, elected: Object.assign({}, elected), exhausted: exhausted,
                  action: t.elected ? {cand: t.elected - 1, won: true} : t.removed ? {cand: t.removed - 1, won: false} : null});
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

function caption(setup, s) {
    if (!s.action) return 'Konec';
    return esc(setup.candidates[s.action.cand].name) + (s.action.won ? ' zvolen' : ' vyřazen');
}

// Variant A: columns of the steps, bands where the votes go.
function flow(setup, st, total) {
    var n = setup.candidates.length, colW = 14, gap = 6, H = 26 * n + 60;
    var left = 140, step = Math.max(50, Math.min(130, 700 / Math.max(1, st.length - 1)));
    var W = left + step * (st.length - 1) + colW + 150;
    var scale = (H - 40 - gap * (n + 1)) / total;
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
    boxes.forEach(function(b, k) {
        var x = left + k * step;
        for (var key in b) {
            var won = key != 'x' && st[k].elected[key];
            svg.push('<rect x="' + x + '" y="' + b[key].y + '" width="' + colW + '" height="' + Math.max(1, b[key].h) +
                     '" fill="' + (key == 'x' ? '#999' : color(key)) + '"' + (won ? ' stroke="#060" stroke-width="2"' : '') +
                     '><title>' + (key == 'x' ? 'Nepřenosné hlasy' : esc(setup.candidates[key].name)) + ': ' + num(b[key].v) + '</title></rect>');
            if (k == 0 || k == boxes.length - 1) {
                var label = (key == 'x' ? 'Nepřenosné' : esc(setup.candidates[key].name)) + ' ' + num(b[key].v);
                svg.push(k == 0 ? '<text x="' + (x - 4) + '" y="' + (b[key].y + b[key].h / 2 + 4) + '" text-anchor="end" font-size="11">' + label + '</text>'
                                : '<text x="' + (x + colW + 4) + '" y="' + (b[key].y + b[key].h / 2 + 4) + '" font-size="11">' + label + '</text>');
            }
        }
        if (k < st.length - 1)
            svg.push('<text x="' + (x + colW + step / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10">' + (k + 1) + '. ' + caption(setup, st[k]) + '</text>');
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' + svg.join('') + '</svg>';
}

// Variant B: one bar chart per step, with the quota.
function bars(setup, st, quota, total) {
    var n = setup.candidates.length, rowH = 16, W = 300, nameW = 110, barW = W - nameW - 50;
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

window.stv_charts = function(setup, trace) {
    if (!trace.length) return '<p><em>Grafy průběhu jsou zatím jen pro volbu bez pozic s pořadím a bez omezení pohlaví.</em></p>';
    var st = steps(setup, trace);
    var total = Object.keys(st[0].votes).reduce(function(a, k) { return a + st[0].votes[k]; }, 0);
    return '<h2>Průběh sčítání v grafech</h2>' +
           '<h3>Varianta A: tok hlasů</h3><div class="stv_flow">' + flow(setup, st, total) + '</div>' +
           '<p><small>Sloupce jsou kroky sčítání, šířka pásu je počet hlasů. Zelený rámeček: zvolený kandidát (drží kvótu).</small></p>' +
           '<h3>Varianta B: hlasy v jednotlivých krocích</h3>' + bars(setup, st, trace.quota, total);
};

})();
