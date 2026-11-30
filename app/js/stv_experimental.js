// Experimental count, only for comparison: position k goes to whom an ordinary STV count
// for k seats elects besides those already placed, who cannot be removed in it. The other
// mandates come from one count for all seats. A ballot thus reaches a placed candidate only
// the usual way, so ranking someone low does not weaken the preferences before.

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

// Elects up to need new candidates into placed; t collects the steps for the charts.
STVExperimental.prototype.count = function(setup, ab, quota, need, placed, report, t, fp0) {
    var cs = setup.candidates, om = setup.orderedCount, won = [];
    var isPlaced = function(n) { return placed.indexOf(cs[n - 1]) >= 0; };
    var bar = function(n, why) {
        report(why == 'gender' ? 'Vyřazen z důvodu genderové kvóty: ' + cs[n - 1].name + '<br/>' :
            '<br/>Kandidát ' + cs[n - 1].name + (placed.length < om ? ' nekandiduje v kole ' + (placed.length + 1) :
            ' nekandiduje na nečíslované pozice') + ', vyřazuji.<br/>');
        return D.removeCandidateFromAggregatedBallots(ab, n, 0, false);
    };
    cs.forEach(function(c, i) {
        var why = !isPlaced(i + 1) && barred(setup, c, placed.length + 1, placed);
        if (why) ab = bar(i + 1, why);
    });
    report('<p>Kvóta pro zvolení: ' + round(quota) + '</p>');
    t.quota = quota;
    while (won.length < need) {
        var fp = D.aggregateFirstPreferences(ab, setup, fp0);
        if (!fp.length) break;
        report('<p>Shrnutí vyplněných preferencí</p>' + D.reportAggregatedBallots(setup, ab));
        report('<p>Počet hlasů pro kandidáty:<table>');
        fp.forEach(function(f) { report('<tr><td>' + round(f[0]) + '</td><td>' + f[1] + ' (' + cs[f[1] - 1].name + ')</td></tr>'); });
        report('</table>');
        var n = +fp[0][1];
        if (fp[0][0] >= quota + 0.00001) {
            if (!isPlaced(n)) {
                // A gender limit can be reached only by those elected in this count.
                var why = barred(setup, cs[n - 1], placed.length + 1, placed);
                if (why) { t.push({scores: fp, removed: n}); ab = bar(n, why); continue; }
                placed.push(cs[n - 1]);
                won.push([cs[n - 1], fp[0][0]]);
            }
            report('<p>Kandidát ' + cs[n - 1].name + ' (' + n + ') zvolen, na další místa se přesouvá ' + round(fp[0][0] - quota) +
                ' (' + new Number((fp[0][0] - quota) / fp[0][0] * 100).toFixed(1) + ' %) hlasů</p>');
            t.push({scores: fp, elected: n});
            ab = D.removeCandidateFromAggregatedBallots(ab, n, quota, false);
            continue;
        }
        var k = fp.length - 1;
        while (k >= 0 && isPlaced(+fp[k][1])) k--;
        if (k < 0) break;
        if (k < fp.length - 1) report('<p>Již zvolené nelze vyřadit: ' + fp.slice(k + 1).map(function(f) { return cs[f[1] - 1].name; }).join(', ') + '.</p>');
        n = +fp[k][1];
        report('<p>Žádný kandidát není zvolen, odstraňuji kandidáta ' + cs[n - 1].name + ' (' + n + ')</p>');
        t.push({scores: fp, removed: n});
        ab = D.removeCandidateFromAggregatedBallots(ab, n, 0, false);
    }
    t.push({scores: D.aggregateFirstPreferences(ab, setup, fp0)});
    return won;
};

STVExperimental.prototype.run = function(setup, ballots, report, done, trace) {
    var ab = D.aggregateBallots(ballots), fp0 = D.aggregateFirstPreferences(ab, setup, null), first = {};
    var valid = ballots.length - ab._invalid, om = setup.orderedCount, M = setup.mandateCount, placed = [], scores = [];
    fp0.forEach(function(f) { first[f[1]] = f[0]; });
    report('<h1>Experimentální výpočet volby: ' + setup.voteNo + '</h1>');
    for (var k = 1; k <= om && k <= M; k++) {
        report('<h5>Cyklus č. ' + k + '</h5>');
        var t = [], won = this.count(setup, D.clone_ab(ab), valid / (k + 1), 1, placed, report, t, fp0);
        (trace.cycles = trace.cycles || []).push(t);
        if (won.length) {
            t[t.length - 1].winner = setup.candidates.indexOf(won[0][0]) + 1;
            report('<br/>V cyklu č. ' + k + ' byl zvolen kandidát: <b>' + won[0][0].name + '</b>.');
            scores.push(won[0][1]);
        }
        else {
            report('V cyklu č. ' + k + ' nebyl zvolen žádný kandidát.');
            placed.push(null);
            scores.push(0);
        }
    }
    if (M > om) {
        var rest = om ? [] : trace;
        if (om) report('<h3>Ostatní mandáty</h3>'), rest.title = 'Ostatní mandáty';
        this.count(setup, D.clone_ab(ab), valid / (M + 1), M - om, placed, report, rest, fp0).forEach(function(w) { scores.push(w[1]); });
        if (om) trace.cycles.push(rest);
        while (om && placed.length < M) placed.push(null), scores.push(0);
    }
    var mandates = placed.map(function(c, i) {
        var n = c ? setup.candidates.indexOf(c) + 1 : 0;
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
