// A more readable protocol: the ballots once with names, whole numbers without decimals.

(function() {

function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function num(x) {
    return (Math.round(x * 100) / 100).toString().replace('.', ',');
}

// n with the right Czech form; a fraction takes the genitive singular ("2,5 hlasu").
function pl(n, one, few, many, part) {
    var w = n != Math.round(n) ? (part || many) : n == 1 ? one : n >= 2 && n <= 4 ? few : many;
    return num(n) + ' ' + w;
}

function rule(c) {
    return 'Mezi místy ' + c.from + ' a ' + c.to + ' smí být nejvýše ' + pl(c.mmax, 'muž', 'muži', 'mužů') +
           ' a nejvýše ' + pl(c.fmax, 'žena', 'ženy', 'žen') + '.';
}

function header(setup, ab, total) {
    var valid = total - ab._invalid, om = setup.orderedCount, c = setup.candidates;
    var ret = '<p>Z ' + pl(setup.candidateCount, 'kandidáta', 'kandidátů', 'kandidátů') + ' se volí ' +
        pl(setup.mandateCount, 'mandát', 'mandáty', 'mandátů') + (om ? ', u ' + om + ' z nich záleží na pořadí' : '') + '.<br>' +
        (total == 1 ? 'Odevzdán ' : total >= 2 && total <= 4 ? 'Odevzdány ' : 'Odevzdáno ') +
        pl(total, 'hlasovací lístek', 'hlasovací lístky', 'hlasovacích lístků') + ': ' + pl(valid, 'platný', 'platné', 'platných') +
        (ab._empty ? ' (z toho ' + pl(ab._empty, 'prázdný', 'prázdné', 'prázdných') + ')' : '') +
        (ab._invalid ? ' a ' + pl(ab._invalid, 'neplatný', 'neplatné', 'neplatných') : '') + '.</p>';
    var cols = [];
    for (var i = 0; i < om; i++) cols.push([i, (i + 1) + '. pozice']);
    if (om) cols.push([om, 'Ostatní pozice']);
    if (c.every(function(x) { return cols.every(function(k) { return x.acceptable_positions[k[0]] !== false; }); })) cols = [];
    var gender = c.some(function(x) { return x.gender; });
    ret += '<table class="cand-table"><tr><th>Kandidát</th>' + (gender ? '<th>Pohlaví</th>' : '') +
        cols.map(function(k) { return '<th>' + k[1] + '</th>'; }).join('') + '</tr>' +
        c.map(function(x) {
            return '<tr><td>' + esc(x.name) + '</td>' + (gender ? '<td>' + ({M: 'Muž', F: 'Žena'}[x.gender] || '') + '</td>' : '') +
                cols.map(function(k) { return '<td>' + (x.acceptable_positions[k[0]] === false ? '✗' : '✓') + '</td>'; }).join('') + '</tr>';
        }).join('') + '</table>';
    var g = setup.gconstraints;
    if (!setup.m_max && !setup.f_max && !g.length) return ret + '<p>Bez omezení podle pohlaví.</p>';
    return ret + '<p>Maximální počet mužů: ' + (setup.m_max > 0 ? setup.m_max : 'neomezen') + '<br>' +
        'Maximální počet žen: ' + (setup.f_max > 0 ? setup.f_max : 'neomezen') + '<br>' +
        'Genderová omezení pořadí: ' + (g.length ? (g.length > 1 ? '<br>' : '') + g.map(rule).join('<br>') : 'žádná') + '</p>';
}

// Each kind of ballot as one row: how many, then the names in the order of preference.
function ballots(setup, ab) {
    var count = {}, width = 0;
    Object.keys(ab).forEach(function(k) {
        if (k == '_invalid' || k == '_empty') return;
        var order = k.split(':').map(function(x, i) { return [parseInt(x), i]; })
            .filter(function(e) { return e[0] > 0; }).sort(function(a, b) { return a[0] - b[0]; });
        width = Math.max(width, order.length);
        var names = order.map(function(e) { return esc(setup.candidates[e[1]].name); });
        names = JSON.stringify(names);
        count[names] = (count[names] || 0) + ab[k];
    });
    var rows = Object.keys(count).map(function(n) { return [count[n], n]; }).sort(function(a, b) { return b[0] - a[0]; });
    var head = '<tr><th>Počet</th>';
    for (var i = 1; i <= width; i++) head += '<th>' + i + '.</th>';
    return '<table class="votes">' + head + '</tr>' + rows.map(function(r) {
        var names = JSON.parse(r[1]);
        while (names.length < width) names.push('');
        return '<tr><td>' + num(r[0]) + '</td><td>' + names.join('</td><td>') + '</td></tr>';
    }).join('') + '</table>';
}

window.stv_report = function(setup, list, elected) {
    var ab = STVDataBallot.aggregateBallots(list), shown = ballots(setup, ab), out = '', trace = [], first = false;
    var prev = null, cur = null; // votes per candidate in the previous and this step of a round
    var step = 0, zero = null; // where this step's table starts; the line removing candidates without votes
    var steps = false; // inside the row of steps
    var k1 = null; // step 1 of a cycle: 'open' in a folded box, 'skip' when nobody was elected yet
    function fold(title, t) {
        return '<details><summary>' + title + ' (' + pl((t.match(/<tr>/g) || []).length - 1, 'různé pořadí', 'různá pořadí', 'různých pořadí') +
            ')</summary>' + t + '</details>';
    }
    var cycle = 0, group = false, plain = false, results = {}, top = 0, quota = false; // the current cycle, inside its box; where it starts; its quota shown
    var lastOut = null, lastWin = null, k1won = '', qv = 0; // …; the quota of this cycle // the line removing the last candidate; those elected again in step 1
    // The word for a man, a woman, or both forms without a gender.
    function g(name, m, f) {
        var c = setup.candidates.find(function(c) { return esc(c.name) == name; });
        if (c && c.gender) return c.gender == 'F' ? f : m;
        // Word by word: "zvolen(a)", "volitelný/á", "jeho/jejího"
        var fw = f.split(' ');
        return m.split(' ').map(function(w, i) {
            var p = 0;
            while (w[p] && w[p] == fw[i][p]) p++;
            return w == fw[i] ? w : p == w.length ? w + '(' + fw[i].slice(p) + ')' : w + '/' + fw[i].slice(p < 3 ? 0 : p);
        }).join(' ');
    }
    // "Odstraněn Pavel", "Odstraněna Jana", "Odstraněn(a) X" without a gender.
    function done(word, name) {
        return g(name, word, word + 'a') + ' ' + name;
    }
    var round = STVDataSetup.round, table = STVDataBallot.reportAggregatedBallots, desc = STVDataGConstraint.desc;
    STVDataSetup.round = num;
    STVDataBallot.reportAggregatedBallots = ballots;
    STVDataGConstraint.desc = function(c) { return '„' + rule(c).slice(0, -1) + '“'; };
    // The engine writes names into HTML: give it them escaped.
    var copy = function(o, x) { return Object.assign(Object.create(Object.getPrototypeOf(o)), o, x); };
    var safe = copy(setup, {candidates: setup.candidates.map(function(c) { return copy(c, {name: esc(c.name)}); })});
    try {
        new STV().run(safe, list, function(msg) {
            if (!out) return out = '<h2>Zadání volby</h2><details><summary>Zobrazit zadání (' +
                pl(setup.candidateCount, 'kandidát', 'kandidáti', 'kandidátů') + ', ' + pl(setup.mandateCount, 'mandát', 'mandáty', 'mandátů') +
                ')</summary>' + header(setup, ab, list.length) + '</details><h2>Odevzdané hlasy</h2>' +
                fold('Zobrazit lístky', shown) + '<h2>Sčítání</h2>';
            var inStep = msg.indexOf('<tr>') == 0 || msg == '</table>' ||
                /^<p>(Počet hlasů pro kandidáty:|Shrnutí vyplněných|Žádný kandidát není zvolen|Kandidát .* zvolen, na další)|je volitelný v kroce 1|nemůže být (vyřazen|zvolen)/.test(msg);
            if (steps && !inStep) steps = false, out += '</div></div>';
            var m = /^<h5>Cyklus č. (\d+)<\/h5>$/.exec(msg);
            if (m) {
                // Each cycle folds, its result in the summary; with both kinds, ordered positions and the rest in two groups.
                var k = +m[1], om = setup.orderedCount, both = om > 0 && setup.mandateCount > om;
                out += cycle ? '</details></details>' : '';
                if (both && (k == 1 || k == om + 1))
                    out += (k > 1 ? '</details>' : '') + '<details class="group" open><summary><h3>' +
                        (k == 1 ? 'Pozice s pořadím' : 'Mandáty bez pořadí') + '</h3></summary>';
                out += '<details class="cycle" open><summary><h3>Cyklus č. ' + k + ': ' + (k <= om ? 'pozice' : 'mandát') + ' č. ' + k +
                    '</h3><span class="result"><!--R' + k + '--></span></summary><!--G' + k + '-->' + '<details class="text"><summary>Textový průběh výpočtu</summary>';
                return cycle = k, group = both, top = out.length, quota = false, zero = lastOut = lastWin = null;
            }
            if (msg.indexOf('<h2>') == 0) out += cycle ? '</details></details>' + (group ? '</details>' : '') : plain ? '</details>' : '', cycle = 0, plain = false;
            m = /^Krok 1: odstranění již zvolených kandidátů \((.*)\)<br\/>$/.exec(msg);
            // Step 1 counts again with this cycle's quota until those elected are elected again,
            // only so that their surplus passes on: folded, as it repeats the earlier cycles.
            if (m) {
                // What step 1 does here: with ordering, the quota is for the positions so far, without it for all mandates.
                var one = m[1].indexOf(', ') < 0, ordered = cycle <= setup.orderedCount, M = setup.mandateCount;
                return k1 = m[1] ? 'open' : 'skip', out += '<h4>Krok 1: odstranění již zvolených kandidátů</h4>' + (m[1] ?
                    '<p>Nejdřív se znovu ' + (one ? g(m[1], 'zvolí již zvolený', 'zvolí již zvolená') : 'zvolí již zvolení') + ' ' + m[1].replace(/, ([^,]*)$/, ' a $1') + ' s kvótou ' +
                    (ordered ? 'pro ' + pl(cycle, 'místo', 'místa', 'míst') + ' (pozice 1 ' + (cycle == 2 ? 'a ' : 'až ') + cycle + ')' :
                        'pro ' + (M <= 4 ? 'všechna ' : 'všech ') + pl(M, 'místo', 'místa', 'míst') + ' (stejnou jako ve volbě bez pořadí)') + '. ' +
                    (one ? g(m[1], 'Jeho', 'Její') : 'Jejich') + ' voliči tím spotřebují část váhy svých lístků a o ' +
                    (ordered ? cycle + '. pozici' : 'dalším mandátu') + ' rozhodují jen zbytkem.</p>' +
                    '<details><summary>Podrobný průběh kroku 1</summary>' : '<p>Zatím nikdo nebyl zvolen, krok 1 odpadá.</p>');
            }
            if (/^<b>Krok 2 cyklu/.test(msg))
                return out += (k1 == 'open' ? '</details>' + k1won : '') + '<h4>Krok 2: volba mandátu</h4>', k1 = null, k1won = '';
            if (k1 == 'skip') return;
            if (k1 && /^<p>Sčítání ukončeno/.test(msg)) return;
            // The result: the ordered positions numbered, the other mandates as a plain list.
            if (msg.indexOf('<h2>Zvolení kandidáti:</h2>') == 0) {
                var items = msg.split('<li>').slice(1).map(function(li) {
                    var r = /^(?:Pozice č\. \d+: )?(.*): počet prvních míst: ([^,]*), při zvolení: ([^<]*)/.exec(li);
                    return r && '<li>' + (r[1] == 'neobsazeno' ? '<span class="muted">neobsazeno</span>' : '<b>' + r[1] +
                        '</b> <span class="muted">první místa: ' + r[2] + ', při zvolení: ' + r[3] + '</span>') + '</li>';
                }).filter(Boolean), om = setup.orderedCount, pos = items.slice(0, om).join(''),
                    places = om + 1 + (items.length > om + 1 ? '.–' + items.length : '') + '.',
                    rest = items.slice(om).map(function(li) { return li.replace('<li>', '<li><span class="place">' + places + '</span> '); }).join('');
                msg = '<h2>Zvolení kandidáti</h2>' + (!items.length ? '<p>Nikdo nebyl zvolen.</p>' :
                    (pos ? (rest ? '<h3>Pozice s pořadím</h3>' : '') + '<ol class="mandates">' + pos + '</ol>' : '') +
                    (rest ? (pos ? '<h3>Mandáty bez pořadí</h3>' : '') + '<ul class="mandates unordered">' + rest + '</ul>' : ''));
            }
            m = /^<p>Kvóta pro zvolení: ([\d,]+)<\/p>$/.exec(msg);
            if (m) {
                // How the quota comes about, once at the top of each cycle.
                var om = setup.orderedCount, n = cycle && cycle <= om ? cycle : setup.mandateCount, ordered = cycle && cycle <= om;
                var mrow = function(a, b) { return '<mfrac>' + a + '<mrow>' + b + '<mo>+</mo><mn>1</mn></mrow></mfrac>'; };
                first = true, prev = null, qv = parseFloat(m[1].replace(',', '.'));
                if (quota) return;
                // Mandates without order all share the quota: the formula only in the first of their cycles.
                var q = cycle > om + 1 ? '<p>V cyklu č. ' + cycle + ' se obsazuje další mandát bez pořadí, kvóta je stejná jako v cyklu č. ' +
                    (om + 1) + ': ' + m[1] + '.</p>' : '<p class="quota"><math displaystyle="true"><mtext>Kvóta</mtext><mo>=</mo>' +
                    mrow('<mtext>platné lístky</mtext>', '<mtext>počet míst</mtext>') + '<mo>=</mo>' +
                    mrow('<mn>' + (list.length - ab._invalid) + '</mn>', '<mn>' + n + '</mn>') + '<mo>=</mo><mn>' + m[1] + '</mn></math></p><p>' +
                    // Where the number of places comes from: the position filled now, or all mandates without order at once.
                    (ordered ? 'V cyklu č. ' + n + ' se obsazuje ' + n + '. pozice, počítá se tedy s ' + (n == 1 ? '1 místem' :
                        n + ' místy (pozice 1 ' + (n == 2 ? 'a ' : 'až ') + n + ')') :
                        (cycle ? 'U mandátů bez pořadí se počítá se všemi ' : 'Všechny mandáty se obsazují najednou, počítá se tedy s ') + n + ' místy') + '.</p>';
                // A plain count: the chart, then its text folded.
                if (!cycle) return plain = true, out += '<!--G0-->' + '<details class="text"><summary>Textový průběh výpočtu</summary>' + q;
                return quota = true, out = out.slice(0, top) + q + out.slice(top);
            }
            // Only the state at the start of each round, not before every step.
            if (/^<p>Preference po vrácení/.test(msg)) return;
            if (/^<p>Shrnutí vyplněných/.test(msg)) {
                if (!first) return;
                first = false;
                if (msg.endsWith(shown)) return;
                shown = msg.slice(msg.indexOf('<table'));
                return out += fold('Shrnutí vyplněných preferencí', shown);
            }
            if (msg == '</table>' && cur) return prev = cur, cur = null, out += msg + '</div>';
            // The steps of a round side by side, each its votes and what happened.
            if (msg == '<p>Počet hlasů pro kandidáty:<table>') {
                step = out.length;
                out += (steps ? '</div>' : '<div class="steps">') + '<div class="step"><div class="votes-in-step">';
                return steps = true, cur = {}, out += '<table class="scores"><tr><th>Kandidát</th><th>Hlasů</th>' +
                    (prev ? '<th>Přírůstek</th>' : '') + '</tr>';
            }
            var row = /^<tr><td>([^<]*)<\/td><td>(\d+) \((.*)\)<\/td><\/tr>$/.exec(msg);
            if (row && cur) {
                var v = parseFloat(row[1].replace(',', '.')), d = prev ? v - (prev[row[2]] || 0) : 0;
                cur[row[2]] = v;
                return out += '<tr><td>' + row[3] + '</td><td>' + row[1] + '</td>' +
                    (prev ? '<td>' + (d > 0.005 ? '+' + num(d) : '') + '</td>' : '') + '</tr>';
            }
            m = /^<p>Žádný kandidát není zvolen, odstraňuji kandidáta (.*) \((\d+)\)<\/p>$/.exec(msg);
            // Candidates without votes, removed in a row, in one line: nothing changes between those steps.
            if (m && prev && !prev[m[2]]) {
                if (zero && zero.end == step) out = out.slice(0, zero.start);
                else zero = {start: out.length, names: []};
                zero.names.push(m[1]);
                out += zero.names.length == 1 ? '<p class="out">' + done('Odstraněn', m[1]) + ' (bez hlasů)</p>' :
                    '<p>Odstraněni bez hlasů: ' + zero.names.slice(0, -1).join(', ') + ' a ' + m[1] + '</p>';
                return zero.end = out.length;
            }
            if (m) return lastOut = {start: out.length, name: m[1], votes: prev && prev[m[2]]}, out += '<p class="out">' + done('Odstraněn', m[1]) + '</p>', lastOut.end = out.length;
            m = /^<p>Kandidát (.*) \((\d+)\) zvolen, na další místa se přesouvá ([\d,]+) \(([\d.]+) %\) hlasů<\/p>$/.exec(msg);
            if (m) {
                // Those elected again in step 1 below the fold, with how their surplus comes about.
                if (k1 == 'open') {
                    var v = prev[m[2]], sur = m[3], pc = m[4].replace('.', ',') + '\u00a0%';
                    return k1won += '<div class="won"><p>' + done('Zvolen', m[1]) + ' (<math><mn>' + num(v) + '</mn><mspace width=".25em"/><mtext>' + pl(v, 'hlas', 'hlasy', 'hlasů', 'hlasu').replace(/^\S+ /, '') +
                        '</mtext><mo>&gt;</mo><mtext>kvóta</mtext><mspace width=".25em"/><mn>' + num(qv) + '</mn></math>).</p><p class="quota"><math displaystyle="true">' +
                        '<mtext>Přebytek</mtext><mo>=</mo><mn>' + num(v) + '</mn><mo>−</mo><mn>' + num(qv) + '</mn><mo>=</mo><mn>' + sur +
                        '</mn><mspace width="2em"/><mfrac><mn>' + sur + '</mn><mn>' + num(v) + '</mn></mfrac>' +
                        '<mo>=</mo><mn>' + pc + '</mn></math></p><p>Přebytek nad kvótu přechází na další preference a z každého ' + g(m[1], 'jeho', 'jejího') + ' lístku tak dál přechází ' + pc +
                        ' jeho váhy.</p></div>';
                }
                return out += '<p>' + done('Zvolen', m[1]) + ', dál se přesouvá ' +
                    pl(parseFloat(m[3].replace(',', '.')), 'hlas', 'hlasy', 'hlasů', 'hlasu') + ' (' + m[4].replace('.', ',') + ' %)</p>';
            }
            // The last one standing is elected, told once with the cycle's result instead of the line removing them.
            m = /^Kandidát (.*) vyřazen jako poslední a tím zvolen s počtem hlasů ([\d,]+)$/.exec(msg);
            if (m) {
                if (lastOut && lastOut.name == m[1]) out = out.slice(0, lastOut.start) + out.slice(lastOut.end);
                return lastWin = {name: m[1], votes: m[2]};
            }
            var line, named = [
                [/^Vyřazen z důvodu genderové kvóty: (.*)<br\/>$/, function(m) { return done('Vyřazen', m[1]) + ' z důvodu genderové kvóty.'; }],
                [/^<br\/>Kandidát (.*) nekandiduje na nečíslované pozice, vyřazuji\.<br\/>$/,
                    function(m) { return done('Vyřazen', m[1]) + ': nekandiduje na ostatní pozice.'; }],
                [/^<br\/>Kandidát (.*) nekandiduje v kole (\d+), vyřazuji\.<br\/>$/,
                    function(m) { return done('Vyřazen', m[1]) + ': nekandiduje na ' + m[2] + '. pozici.'; }],
                [/^(.*) je volitelný v kroce 1\.$/, function(m) { return m[1] + ' je ' + g(m[1], 'volitelný', 'volitelná') + ' v kroku 1, protože již ' +
                    g(m[1], 'byl zvolen', 'byla zvolena') + '.'; }],
                [/^<p>(.*) nemůže být zvolen v kroce 1, ignoruji\.<\/p>$/,
                    function(m) { return m[1] + ' ' + g(m[1], 'překročil', 'překročila') + ' kvótu, ale zatím ' + g(m[1], 'nebyl zvolen', 'nebyla zvolena') +
                        ', a tak v kroku 1 ' + g(m[1], 'zvolen', 'zvolena') + ' být nemůže.'; }],
                [/^(.*) nemůže být vyřazen, aby mohl v kroce 1 být zvolen\.$/, function(m) {
                    return m[1] + ' nemůže být ' + g(m[1], 'vyřazen', 'vyřazena') + ', aby ' + g(m[1], 'mohl', 'mohla') + ' být v kroku 1 ' +
                        g(m[1], 'zvolen', 'zvolena') + '.'; }],
                [/^<br\/>V cyklu č\. (\d+) byl zvolen kandidát: <b>(.*)<\/b>\.$/, function(m) {
                    results[m[1]] = done('zvolen', m[2]);
                    return 'V cyklu č. ' + m[1] + ' ' + g(m[2], 'byl zvolen', 'byla zvolena') + ' <b>' + m[2] + '</b>' + (lastWin && lastWin.name == m[2] ?
                        ' jako poslední zbývající s počtem hlasů ' + lastWin.votes + ', což je více než kvóta ' + num(qv) : '') + '.'; }],
                [/^V cyklu č\. (\d+) nebyl zvolen žádný kandidát\.$/, function(m) {
                    results[m[1]] = 'nikdo nezvolen';
                    return 'V cyklu č. ' + m[1] + ' nebyl nikdo zvolen' + (lastOut ? ': ' + lastOut.name + ' jako poslední ' +
                        'zbývající' + ' s počtem hlasů ' + num(lastOut.votes || 0) + ' ' +
                        g(lastOut.name, 'nepřekročil', 'nepřekročila') + ' kvótu ' + num(qv) : '') + '.'; }],
                [/^Poslední vyřazený kandidát nepřekročil kvótu\. Nikdo není zvolen\.$/, function() { return null; }]
            ];
            for (var i = 0; i < named.length; i++) {
                m = named[i][0].exec(msg);
                if (m) return (line = named[i][1](m)) && (out += '<p>' + line + '</p>');
            }
            // One line per message, and full stops after sentences.
            msg = msg.replace(/^<br\/>/, '').replace(/([^>])$/, '$1<br>')
                .replace(/(odstraňuji kandidáta [^<]*\)|přesouvá [^<]*hlasů|pro pravidlo „[^“]*“)(?=<)/, '$1.');
            out += msg.replace(/přesouvá ([\d,]+) \(([\d.]+) %\) hlasů/, function(m, n, p) {
                    return 'přesouvá ' + pl(parseFloat(n.replace(',', '.')), 'hlas', 'hlasy', 'hlasů', 'hlasu') + ' (' + p.replace('.', ',') + ' %)';
                });
        }, function(mandates) {
            if (elected) elected(mandates.map(function(m) { return copy(m, {name: setup.candidates[safe.candidates.indexOf(m)]?.name ?? m.name}); }));
        }, trace);
    } finally {
        STVDataSetup.round = round;
        STVDataBallot.reportAggregatedBallots = table;
        STVDataGConstraint.desc = desc;
    }
    out += (steps ? '</div></div>' : '') + (cycle ? '</details></details>' + (group ? '</details>' : '') : plain ? '</details>' : '');
    // The chart of each cycle at its end, or of the whole count after it; folded, but open.
    return out.replace(/<!--R(\d+)-->/g, function(x, k) { return results[k] ? '— ' + results[k] : ''; })
        .replace(/<!--G(\d+)-->/g, function(x, k) {
            var c = stv_flow(setup, k > 0 ? trace.cycles[k - 1] : trace);
            return c && '<details class="chart" open><summary>Graf průběhu výpočtu</summary>' + c + '</details>';
        });
};

})();
