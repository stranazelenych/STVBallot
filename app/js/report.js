// A more readable protocol: the ballots once with names, whole numbers without decimals.

(function() {

function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function num(x) {
    return (Math.round(x * 100) / 100).toString().replace('.', ',');
}

// Each kind of ballot as one row: how many, then the names in the order of preference.
function ballots(setup, ab) {
    var count = {};
    Object.keys(ab).forEach(function(k) {
        if (k == '_invalid' || k == '_empty') return;
        var order = k.split(':').map(function(x, i) { return [parseInt(x), i]; })
            .filter(function(e) { return e[0] > 0; }).sort(function(a, b) { return a[0] - b[0]; });
        var names = order.map(function(e) { return esc(setup.candidates[e[1]].name); }).join(' › ');
        count[names] = (count[names] || 0) + ab[k];
    });
    var rows = Object.keys(count).map(function(n) { return [count[n], n]; }).sort(function(a, b) { return b[0] - a[0]; });
    return '<table class="votes">' + rows.map(function(r) {
        return '<tr><td>' + num(r[0]) + '×</td><td>' + r[1] + '</td></tr>';
    }).join('') + '</table>';
}

window.stv_report = function(setup, list) {
    var shown = ballots(setup, STVDataBallot.aggregateBallots(list)), out = '', trace = [], first = false;
    var round = STVDataSetup.round, table = STVDataBallot.reportAggregatedBallots;
    STVDataSetup.round = num;
    STVDataBallot.reportAggregatedBallots = ballots;
    try {
        new STV().run(setup, list, function(msg) {
            if (!out) return out = msg + '<h2>Odevzdané hlasy</h2>' + shown;
            if (msg.indexOf('Kvóta pro zvolení') >= 0) first = true;
            // Only the state at the start of each round, not before every step.
            if (/^<p>Preference po vrácení/.test(msg)) return;
            if (/^<p>Shrnutí vyplněných/.test(msg)) {
                if (!first) return;
                first = false;
                if (msg.endsWith(shown)) return;
                shown = msg.slice(msg.indexOf('<table'));
            }
            out += msg.replace(/^<tr><td>([^<]*)<\/td><td>\d+ \((.*)\)<\/td><\/tr>$/, '<tr><td>$2</td><td>$1</td></tr>');
        }, function() {}, trace);
    } finally {
        STVDataSetup.round = round;
        STVDataBallot.reportAggregatedBallots = table;
    }
    return out + stv_charts(setup, trace);
};

})();
