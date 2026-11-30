// Experimental count, only for comparison. Positions are decided one by one as now (the last
// one standing wins), but instead of counting again in step 1, each earlier winner is paid for
// by the ballots that were with them in their own count at the first moment they had this
// cycle's quota: those ballots give up one quota, in proportion to their weight.

(function() {

var D = STVDataBallot, round = function(x) { return STVDataSetup.round(x); };

// Why candidate c cannot take position pos (1-based), if so.
function barred(setup, c, pos, placed) {
    var ap = c.acceptable_positions, om = setup.orderedCount;
    if (ap && ap.length && !ap[pos <= om ? pos - 1 : om]) return 'pos';
    if (!c.gender) return null;
    var same = function(from, to) {
        return placed.filter(function(p, i) { return p && p.gender == c.gender && from <= i + 1 && i + 1 <= to; }).length;
    };
    var max = c.gender == 'M' ? setup.m_max : setup.f_max;
    if (max > 0 && same(1, Infinity) >= max) return 'gender';
    if (setup.gconstraints.some(function(r) {
        return r.from <= pos && pos <= r.to && same(r.from, r.to) >= (c.gender == 'M' ? r.mmax : r.fmax);
    })) return 'gender';
    return null;
}

function STVExperimental() {}

STVExperimental.prototype.run = function(setup, ballots, report, done, trace) {
    var om = setup.orderedCount, M = setup.mandateCount, cs = setup.candidates;
    // Without positions or gender limits the count is plain STV, the same as now.
    if (!om && !setup.m_max && !setup.f_max && !setup.gconstraints.length) return new STV().run(setup, ballots, report, done, trace);
    var ab0 = D.aggregateBallots(ballots), fp0 = D.aggregateFirstPreferences(ab0, setup, null), first = {};
    fp0.forEach(function(f) { first[f[1]] = f[0]; });
    var valid = ballots.length - ab0._invalid, placed = [], scores = [], history = [];
    var kinds = Object.keys(ab0).filter(function(k) { return k[0] != '_'; })
        .map(function(k) { return {e: k.split(':').map(Number), n: ab0[k]}; });
    report('<h1>Experimentální výpočet volby: ' + setup.voteNo + '</h1>');
    for (var k = 1; k <= M; k++) {
        var q = valid / ((k <= om ? k : M) + 1), w = kinds.map(function(b) { return b.n; }), t = [];
        t.quota = q;
        report('<h5>Cyklus č. ' + k + '</h5>');
        history.forEach(function(h, j) {
            if (!h.winner) return;
            var s = h.steps.filter(function(s) { return s.votes[h.winner] >= q - 1e-9; })[0], W = 0;
            s.top.forEach(function(c, i) { if (c == h.winner) W += w[i]; });
            var f = W > q ? (W - q) / W : 0;
            s.top.forEach(function(c, i) { if (c == h.winner) w[i] *= f; });
            report('<p>Lístky, které zvolily ' + cs[h.winner - 1].name + ' (' + (j + 1) + '. místo), mají dohromady ' + round(W) +
                '; odečítá se kvóta ' + round(q) + ', zbývá ' + round(W * f) + ' (' + new Number(f * 100).toFixed(1).replace('.', ',') + ' %).</p>');
        });
        var cont = cs.map(function(c) { return placed.indexOf(c) < 0; });
        cs.forEach(function(c, i) {
            var why = cont[i] && barred(setup, c, k, placed);
            if (!why) return;
            cont[i] = false;
            report(why == 'gender' ? 'Vyřazen z důvodu genderové kvóty: ' + c.name + '<br/>' : '<br/>Kandidát ' + c.name +
                (k <= om ? ' nekandiduje v kole ' + k : ' nekandiduje na nečíslované pozice') + ', vyřazuji.<br/>');
        });
        report('<p>Kvóta pro zvolení: ' + round(q) + '</p>');
        var steps = [], winner = 0, last = 0;
        for (;;) {
            var ab = {}, top = kinds.map(function(b, i) {
                var best = 0;
                b.e.forEach(function(r, c) { if (r > 0 && cont[c] && (!best || r < b.e[best - 1])) best = c + 1; });
                if (!best || !(w[i] > 1e-12)) return 0;
                var key = b.e.map(function(r, c) { return cont[c] ? r : 0; }).join(':');
                ab[key] = (ab[key] || 0) + w[i];
                return best;
            });
            var fp = D.aggregateFirstPreferences(ab, setup, fp0), votes = {};
            if (!fp.length) break;
            fp.forEach(function(f) { votes[f[1]] = f[0]; });
            steps.push({top: top, votes: votes});
            report('<p>Shrnutí vyplněných preferencí</p>' + D.reportAggregatedBallots(setup, ab));
            report('<p>Počet hlasů pro kandidáty:<table>');
            fp.forEach(function(f) { report('<tr><td>' + round(f[0]) + '</td><td>' + f[1] + ' (' + cs[f[1] - 1].name + ')</td></tr>'); });
            report('</table>');
            var n = +fp[fp.length - 1][1];
            report('<p>Žádný kandidát není zvolen, odstraňuji kandidáta ' + cs[n - 1].name + ' (' + n + ')</p>');
            cont[n - 1] = false;
            if (fp.length > 1) { t.push({scores: fp, removed: n}); continue; }
            if (fp[0][0] >= q + 0.00001) {
                winner = n, last = fp[0][0];
                t.push({scores: fp, winner: n});
                report('Kandidát ' + cs[n - 1].name + ' vyřazen jako poslední a tím zvolen s počtem hlasů ' + round(last));
            }
            else {
                t.push({scores: fp, removed: n}, {scores: []});
                report('Poslední vyřazený kandidát nepřekročil kvótu. Nikdo není zvolen.');
            }
            break;
        }
        history.push({steps: steps, winner: winner});
        (trace.cycles = trace.cycles || []).push(t);
        placed.push(winner ? cs[winner - 1] : null);
        scores.push(last);
        report(winner ? '<br/>V cyklu č. ' + k + ' byl zvolen kandidát: <b>' + cs[winner - 1].name + '</b>.' :
            'V cyklu č. ' + k + ' nebyl zvolen žádný kandidát.');
    }
    var mandates = placed.map(function(c, i) {
        var n = c ? cs.indexOf(c) + 1 : 0;
        return {name: c ? c.name : 'neobsazeno', gender: c ? c.gender : '', is_null: !c,
                score: new Number(scores[i]).toFixed(0), first_score: c ? new Number(first[n] || 0).toFixed(0) : 0};
    });
    report('<h2>Zvolení kandidáti:</h2><ul><li>' + mandates.map(function(m, i) {
        return (i < om ? 'Pozice č. ' + (i + 1) + ': ' : '') + m.name + ': počet prvních míst: ' + m.first_score + ', při zvolení: ' + m.score;
    }).join('</li><li>') + '</li></ul>');
    done(mandates, []);
};

window.STVExperimental = STVExperimental;

})();
