// STV Ballot user interface: one state object, screens rendered from
// templates, and handlers found through data-action and data-bind attributes.
'use strict';

const VOTE_KEY = 'stvballot-vote', MEMBER_KEY = 'stvballot-member', NAME_KEY = 'stvballot-name';
const stv = new STV();
const params = new URLSearchParams(location.search);

const load = k => JSON.parse(localStorage.getItem(k) || 'null');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (m, k) => values[k]);
const formatTime = t => new Date(t).toLocaleString('cs-CZ', {day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'});
// Like the server: "Bříza-822" is "briza822".
const normCode = c => c.toLowerCase().normalize('NFD').replace(/[̀-ͯ\s-]/g, '');
const plural = (n, one, few, many) => n == 1 ? one : n >= 2 && n <= 4 ? few : many;

// Saved data is kept for a week; older formats are dropped.
for (const k of [VOTE_KEY, MEMBER_KEY]) {
    const v = load(k);
    if (v && (!(Date.now() - v.time < 7 * 24 * 3600 * 1000) || k == VOTE_KEY && v.v != 2)) localStorage.removeItem(k);
}

/* State */

const blankConstraint = () => ({from: '', to: '', mmax: '', fmax: ''});
const newSetup = () => ({voteNo: '1', candidateCount: '', mandateCount: '3', ballotCount: '8', m_max: '', f_max: '',
                         orderedCount: '', candidates: [], gconstraints: [blankConstraint()], shuffled: false});

const S = {
    screen: 'start',  // start, connect, setup, running, results, typing
    mode: null,       // client, server, standalone
    phase: 0,         // 1 setup, 2 counting, 3 closed
    name: params.get('name') || localStorage.getItem(NAME_KEY) || '',
    joinCode: params.get('join') || '',
    linkCode: params.get('join'), // opened the members' link
    canChair: false,
    status: null,     // of a member's connection
    found: [],        // elections running on the local network, null if hosted
    room: null,       // the chair's election: code, key, link, port
    linkCopied: false,
    clients: [],      // members: sid, name
    setup: newSetup(),
    groups: [],       // the chair's piles, a main and a check pile per member
    piles: [],        // a member's piles
    current: 0,       // the pile being typed
    report: '', mandates: [], ballots_printed: false, protocol_printed: false,
};

/* Setup */

const ordered = () => parseInt(S.setup.orderedCount) || 0;
const positionsFor = om => om > 0 ? new Array(om + 1).fill(true) : [];
const ORDINALS = ['První', 'Druhá', 'Třetí', 'Čtvrtá', 'Pátá', 'Šestá', 'Sedmá', 'Osmá', 'Devátá'];
const positionTitle = (i, om) => i == om ? 'Ostatní, rovnocenné mandáty' : (i < 9 ? ORDINALS[i] : (i + 1) + '.') + ' pozice';

// Removed candidates and unticked positions come back when the counts grow again,
// also after passing through an empty field while typing.
function setCandidateCount() {
    const c = S.setup.candidates, spare = S.setup.spare ||= [], n = Math.min(parseInt(S.setup.candidateCount) || 0, 200);
    spare.unshift(...c.splice(n));
    while (c.length < n) c.push(spare.shift() || {name: c.length < 26 ? String.fromCharCode(65 + c.length) : String(c.length + 1), gender: '', positions: []});
    setOrdered();
}

function setOrdered() {
    const om = ordered();
    for (const c of S.setup.candidates) {
        if (c.positions.length) Object.assign(c.kept ||= [], c.positions.slice(0, -1)), c.other = c.positions.at(-1);
        c.positions = om > 0 ? Array.from({length: om}, (_, i) => c.kept?.[i] ?? true).concat(c.other ?? true) : [];
    }
}

// A new row appears when the last one is filled; 0 is a valid maximum.
// Emptied rows disappear; a completed last row gets an empty one after it.
const KEYS = ['from', 'to', 'mmax', 'fmax'], emptyRow = c => KEYS.every(k => c[k] === '');
function tidyConstraints() {
    const g = S.setup.gconstraints = S.setup.gconstraints.filter(c => !emptyRow(c)), last = g[g.length - 1];
    if (!last || KEYS.every(k => last[k] !== '')) g.push(blankConstraint());
}

// Genders matter only with a limit on men or women.
const usesGender = () => parseInt(S.setup.m_max) > 0 || parseInt(S.setup.f_max) > 0 || !S.setup.gconstraints.every(emptyRow);

// Why the election cannot start yet, or ''.
function launchProblem() {
    const s = S.setup, m = parseInt(s.mandateCount) || 0, o = ordered();
    if (!s.voteNo) return 'Vyplňte označení volby.';
    if (!(parseInt(s.candidateCount) > 0)) return 'Vyplňte počet kandidátů.';
    if (m <= 0) return 'Vyplňte počet mandátů.';
    if (!(parseInt(s.ballotCount) > 0)) return 'Vyplňte počet hlasovacích lístků.';
    if (o > m) return 'Pozic s pořadím nesmí být víc než mandátů.';
    let rows = 0;
    for (const c of s.gconstraints) {
        if (emptyRow(c)) continue;
        rows++;
        const from = parseInt(c.from) || 0, to = parseInt(c.to) || 0, row = rows + '. řádek omezení pohlaví';
        if (!o) return 'Omezení pohlaví platí jen pro pozice s pořadím, vyplňte „Pozic s pořadím“.';
        if (from <= 0 || to <= 0) return row + ': vyplňte obě pozice, nejmenší je 1.';
        if (to < from) return row + ': druhá pozice nesmí být menší než první.';
        if (to - from + 1 > o) return row + ' stanoví rozmezí ' + (to - from + 1) + (to == from ? ' pozice' : ' pozic') + ', ale hodnota „Pozic s pořadím“ je pouze ' + o + '. Zvyšte hodnotu „Pozic s pořadím“ nebo snižte rozsah omezení pohlaví.';
        if (to > o) return row + ' sahá až na ' + to + '. pozici, ale hodnota „Pozic s pořadím“ je pouze ' + o + '. Zvyšte hodnotu „Pozic s pořadím“ nebo posuňte rozmezí omezení pohlaví.';
        if (!(parseInt(c.mmax) >= 0) || !(parseInt(c.fmax) >= 0)) return row + ': vyplňte nejvyšší počet mužů i žen.';
    }
    const names = new Set();
    for (const c of s.candidates) {
        if (!c.name) return 'Vyplňte jména všech kandidátů.';
        if (names.has(c.name)) return 'Jméno „' + c.name + '“ je v seznamu dvakrát.';
        names.add(c.name);
        if (usesGender() && !c.gender) return 'Vyplňte pohlaví všech kandidátů, platí omezení podle pohlaví.';
    }
    if (S.mode == 'server' && S.clients.length < 2) return 'Nelze zahájit volbu, dokud nejsou připojeni alespoň dva členové komise.';
    return '';
}

function setupData() {
    const s = S.setup;
    return new STVDataSetup(s.voteNo, s.candidateCount, s.mandateCount, s.ballotCount, false,
        s.candidates.map(c => new STVDataCandidate(c.name, usesGender() ? c.gender : '', c.positions.slice(), false)),
        s.gconstraints.map(c => new STVDataGConstraint(parseInt(c.from), parseInt(c.to), parseInt(c.mmax), parseInt(c.fmax)))
            .filter(c => c.from > 0 && c.to > 0),
        s.m_max, s.f_max, s.orderedCount);
}

function setupFromData(d, shuffled) {
    const str = v => v ? String(v) : '';
    S.setup = {voteNo: String(d.voteNo ?? ''), candidateCount: String(d.candidates.length), mandateCount: str(d.mandateCount),
        ballotCount: str(d.ballotCount), m_max: str(d.m_max), f_max: str(d.f_max), orderedCount: str(d.orderedCount),
        candidates: d.candidates.map(c => ({name: c.name, gender: c.gender || '', positions: (c.acceptable_positions || []).slice()})),
        gconstraints: (d.gconstraints || []).map(c => ({from: str(c.from), to: str(c.to), mmax: String(c.mmax ?? ''), fmax: String(c.fmax ?? '')}))
            .concat([blankConstraint()]),
        shuffled: !!shuffled};
}

/* Piles and ballots */

const blankBallot = () => ({invalid: false, empty: false, entries: S.setup.candidates.map(() => ''), highlighted: false});
const touched = b => b.entries.some(e => e !== '');
const isReal = b => b.invalid || b.empty || touched(b);
const desc = p => (p.name + ' ' + (p.note || '')).trim();
const progress = p => p.ballots.filter(isReal).length;

function ensureTrailing(p) {
    const last = p.ballots[p.ballots.length - 1];
    if (!last || isReal(last)) p.ballots.push(blankBallot());
}

function pileData(p) {
    return new STVDataPile(p.name, p.note, p.ballots.filter(isReal).map((b, i) =>
        new STVDataBallot(b.invalid, b.empty, b.entries.map(e => parseInt(e)), touched(b), b.highlighted, i)), p.closed, p.client);
}

function pileFromData(d) {
    const p = {name: d.name, note: d.note || '', closed: !!d.pileClosed, client: d.client ?? null,
        ballots: d.ballots.map(b => ({invalid: !!b.invalid, empty: !!b.empty, highlighted: !!b.highlighted,
                                     entries: b.entries.map(e => e > 0 ? String(e) : '')}))};
    ensureTrailing(p);
    return p;
}

function groupStatus(g) {
    if (g.every(p => !p.closed)) return {status: 'open', title: 'Otevřená'};
    if (!g.every(p => p.closed)) return {status: 'partial', title: 'Jednou vyplněná'};
    const r = stv.crosscheck({piles: g.map(pileData)});
    return r.status == 'ok' ? {status: 'ok', title: 'Hromádky byly zadány stejně'}
        : {status: 'error', title: fill('Hromádky se od sebe liší (lišících se hlasů: {n})', {n: r.positions.length}), positions: r.positions};
}

// Short enough for the column; the tooltip explains it.
function ballotStatus(b) {
    if (!touched(b) && !b.invalid && !b.empty) return {text: '', cls: '', title: ''};
    const m = stv.validate(new STVDataBallot(b.invalid, b.empty, b.entries.map(e => parseInt(e)))), n = /(\d+)$/.exec(m);
    if (m == 'ok') return {text: 'OK', cls: 'ok', title: 'Vše je v pořádku'};
    if (/^Chybí/.test(m)) {
        const x = +n[1], after = Math.min(...b.entries.map(Number).filter(o => o > x));
        return {text: 'Ch: ' + x, cls: 'bad', title: x == 1 ? 'Pořadí musí být nepřerušovaná řada začínající jedničkou. Chybí 1.'
            : fill('Pořadí musí být nepřerušovaná řada. Chybí {x}, takže jste zadali {b} a pak až {a}.', {x: x, b: x - 1, a: after})};
    }
    if (n) return {text: 'D: ' + n[1], cls: 'bad', title: 'Zadali jste dvakrát toto pořadí: ' + n[1]};
    return {text: '', cls: '', title: ''};
}

// The piles typed here: a member's own, or both of the simple mode.
const typingPiles = () => S.mode == 'client' ? S.piles : S.groups.flat();
const currentPile = () => typingPiles()[S.current];

// A member's changes reach the chair a moment later.
const announceTimers = {};
function announce(p, now) {
    if (S.mode != 'client') return;
    clearTimeout(announceTimers[desc(p)]);
    const send = () => net.toServer({command: 'pile_change', data: {pile: pileData(p)}});
    if (now) send(); else announceTimers[desc(p)] = setTimeout(send, 300);
}

function lastIncomplete(p) {
    const b = p.ballots, prev = b[b.length - 2];
    return prev && prev.entries.includes('') && !prev.empty && !prev.invalid ? prev : b[b.length - 1];
}

/* Dialogs and downloads */

function confirmDialog(msg, ok, cancel = 'Zrušit') {
    const d = document.getElementById('dialog');
    d.querySelector('.msg').textContent = msg;
    d.querySelector('[value=ok]').textContent = ok;
    const c = d.querySelector('[value=cancel]');
    c.textContent = cancel;
    c.hidden = !cancel;
    d.returnValue = '';
    d.showModal();
    return new Promise(resolve => d.addEventListener('close', () => resolve(d.returnValue == 'ok'), {once: true}));
}

function download(config) {
    window.download_config = config;
    window.open('download.html');
}

const voteTitle = () => 'Volba ' + S.setup.voteNo;

function printBallots(setup, title) {
    let ret = '<div class="ballots">';
    for (let i = 0; i < setup.ballotCount; i++) {
        ret += '<div class="ballot"><h1>' + esc(title) + '</h1>' + stv.ballot_header();
        for (const c of setup.candidates) ret += '<div class="ballot_row"><span class="box">❏</span>' + esc(c.name) + '</div>';
        ret += '<div class="cut">✂ ' + '- '.repeat(60) + '</div></div>';
    }
    return ret + '</div>';
}

/* Persistence of the chair's or simple-mode election */

let lastSaved = null;
function saveVote() {
    if ((S.mode != 'server' && S.mode != 'standalone') || !S.phase) return;
    const v = {v: 2, mode: S.mode, phase: S.phase, name: S.name, room: S.room && {code: S.room.code, key: S.room.key},
        clients: S.clients, setup: S.setup, groups: S.groups, report: S.report, mandates: S.mandates,
        ballots_printed: S.ballots_printed, protocol_printed: S.protocol_printed};
    const json = JSON.stringify(v);
    if (json != lastSaved) {
        lastSaved = json;
        v.time = Date.now();
        localStorage.setItem(VOTE_KEY, JSON.stringify(v));
    }
}

function restoreVote() {
    const v = load(VOTE_KEY);
    Object.assign(S, {mode: v.mode, phase: v.phase, name: v.name, clients: v.clients, setup: v.setup, groups: v.groups,
        report: v.report, mandates: v.mandates, ballots_printed: v.ballots_printed, protocol_printed: v.protocol_printed, current: 0});
    for (const p of S.groups.flat()) ensureTrailing(p);
    if (v.mode == 'server') net.start(v.room);
    go(v.phase == 1 ? 'setup' : v.phase == 2 ? 'running' : 'results');
}

/* The chair */

// Each member checks another one's pile, nobody their own (Sattolo's shuffle).
function checkers(n) {
    const a = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * i);
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function launch() {
    Object.assign(S, {phase: 2, report: '', mandates: []});
    if (S.mode == 'standalone') {
        S.groups = [[{name: S.name, note: '', ballots: [], closed: false, client: null},
                     {name: S.name, note: 'kontrola', ballots: [], closed: false, client: null}]];
    } else {
        const by = checkers(S.clients.length);
        S.groups = S.clients.map((c, i) => [
            {name: c.name, note: '', ballots: [], closed: false, client: c.sid},
            {name: c.name, note: '(vyplnil ' + S.clients[by[i]].name + ')', ballots: [], closed: false, client: S.clients[by[i]].sid}]);
        const setup = setupData();
        for (const c of S.clients) net.toClient(c.sid, {command: 'set_setup', content: setup});
        for (const p of S.groups.flat()) net.toClient(p.client, {command: 'create_pile', content: pileData(p)});
    }
    S.groups.flat().forEach(ensureTrailing);
    S.current = 0;
    go('running');
}

function reopen(g) {
    const st = groupStatus(g);
    for (const p of g) {
        p.ballots.forEach((b, i) => b.highlighted = st.status == 'error' && st.positions.includes(i));
        p.closed = false;
        if (p.client) net.toClient(p.client, {command: 'reopen_pile', content: pileData(p)});
    }
}

function closeCounting() {
    const setup = setupData(), groups = S.groups.map(g => ({piles: g.map(pileData)})), trace = [];
    let report = '<h1>' + esc(voteTitle()) + '</h1><p><em>' + formatTime(Date.now()) + '</em> Výpočet zahájen</p>' +
        STVDataPileGroup.reportGroups(setup, groups, true);
    stv.run(setup, STVDataBallot.combineGroups(groups), msg => report += msg, mandates => {
        S.mandates = mandates.map(m => ({name: m.name, score: m.score, first_score: m.first_score, is_null: m.is_null}));
        report += stv_charts(setup, trace) + '<p><em>' + formatTime(Date.now()) + '</em> Výpočet ukončen.</p>';
    }, trace);
    Object.assign(S, {phase: 3, report: report, protocol_printed: false});
    go('results');
}

function newVote() {
    const n = S.setup.voteNo, m = /\d+$/.exec(n);
    S.setup.voteNo = m ? n.slice(0, m.index) + (parseInt(m[0]) + 1) : n + ' 2';
    Object.assign(S, {phase: 1, ballots_printed: false});
    S.setup.shuffled = false;
    go('setup');
}

// Loads an election from its JSON export or a test case: setup and ballots,
// with both piles typed the same, ready to be counted again.
function importVote(text) {
    const t = JSON.parse(text), om = parseInt(t.ordered) || 0, ballots = [];
    for (const k in t.ballots_ab)
        for (let i = 0; i < t.ballots_ab[k]; i++)
            ballots.push({invalid: k == '_invalid', empty: k == '_empty', highlighted: false,
                          entries: k[0] == '_' ? t.candidates.map(() => '') : k.split(':').map(e => e > 0 ? e : '')});
    setupFromData({voteNo: t.name || 'Import', mandateCount: t.mandates, ballotCount: ballots.length, m_max: t.m_max, f_max: t.f_max,
        orderedCount: om, gconstraints: t.gconstraints,
        candidates: t.candidates.map((name, i) => {
            const ap = (t.acceptable_positions || [])[i];
            return {name: name, gender: (t.genders || [])[i] || '', acceptable_positions: ap && ap.length ? ap : positionsFor(om)};
        })}, true);
    launch();
    for (const p of S.groups[0]) {
        p.ballots = ballots.map(b => structuredClone(b));
        p.closed = true;
        ensureTrailing(p);
    }
    render();
}

net.on.room = room => {
    S.room = room;
    // After a reconnect: members may have typed while the chair was away.
    for (const c of S.clients) net.toClient(c.sid, {command: 'resend'});
    render();
};

net.on.roomError = async status => {
    const texts = {409: 'Tento kód volby už je použitý.', 400: 'Kód volby smí obsahovat jen písmena a číslice.', 403: 'Předseda musí aplikaci spustit na svém počítači.'};
    await confirmDialog(texts[status] || 'Volbu se nepodařilo zahájit (' + status + ').', 'Zpět', '');
    go('start');
};

// Another tab chairs this or, locally, another election: stop here, also saving.
net.on.replaced = async () => {
    Object.assign(S, {mode: null, phase: 0, room: null, clients: []});
    go('start');
    await confirmDialog('Tuto volbu, nebo jinou na tomto počítači, teď řídí jiná záložka nebo okno prohlížeče. Pokud ji chcete řídit zde, zavřete je a na úvodní obrazovce zvolte „Pokračovat v rozdělané volbě“.', 'Rozumím', '');
};

net.on.client = msg => {
    const client = S.clients.find(c => c.sid == msg.sid);
    switch (msg.command) {
    case 'hand_shake': {
        const fresh = {sid: msg.sid, name: msg.name}, renamed = S.clients.find(c => c.sid == msg.sid);
        if (renamed) {
            renamed.name = msg.name;
            break;
        }
        const orig = S.clients.find(c => c.name == msg.name);
        if (!orig) {
            S.clients.push(fresh);
        } else { // the same member again, e.g. after reloading the page
            S.clients[S.clients.indexOf(orig)] = fresh;
            net.toClient(orig.sid, {command: 'disconnect'});
        }
        net.toClient(fresh.sid, {command: 'accepted'});
        if (orig && S.phase >= 2) {
            net.toClient(fresh.sid, {command: 'set_setup', content: setupData()});
            for (const p of S.groups.flat()) {
                if (p.client != orig.sid) continue;
                p.client = fresh.sid;
                net.toClient(fresh.sid, {command: 'create_pile', content: pileData(p)});
            }
        }
        if (S.phase >= 2 && !hasPiles(fresh)) net.toClient(fresh.sid, {command: 'late'});
        break;
    }
    case 'pile_change': {
        const d = msg.data.pile, p = S.groups.flat().find(p => p.name == d.name && p.note == d.note);
        if (p) Object.assign(p, {ballots: pileFromData(d).ballots, closed: !!d.pileClosed});
        break;
    }
    case 'disconnect':
        S.clients = S.clients.filter(c => c != client);
        break;
    case 'left': // after the start the member keeps their piles until they return
        if (client && (S.phase == 1 || !hasPiles(client))) S.clients = S.clients.filter(c => c != client);
        break;
    }
    render();
};

/* A member */

const hasPiles = c => S.groups.flat().some(p => p.client == c.sid);

net.on.status = s => { S.status = s; render(); };

function resendPiles() {
    for (const p of S.piles) announce(p, true);
}

net.on.server = msg => {
    switch (msg.command) {
    case 'connected':
        S.status = 'connected';
        resendPiles();
        net.toServer({command: 'hand_shake', name: S.name});
        break;
    case 'resend':
        resendPiles();
        break;
    case 'accepted':
        S.status = null;
        go('typing');
        return;
    case 'set_setup':
        setupFromData(msg.content, true);
        Object.assign(S, {piles: [], current: 0, phase: 2});
        break;
    case 'create_pile': {
        const p = pileFromData(msg.content);
        S.piles.push(p);
        // Start on the member's own pile, not the one to check.
        if (!p.note) S.current = S.piles.length - 1;
        Object.assign(S, {phase: 2, late: false});
        break;
    }
    case 'reopen_pile': {
        const p = pileFromData(msg.content), i = S.piles.findIndex(q => desc(q) == desc(p));
        if (i >= 0) S.piles[i] = p, S.current = i;
        break;
    }
    case 'cancel': // the chair went back to the setup
        Object.assign(S, {piles: [], current: 0, phase: 1, late: false});
        break;
    case 'late': // joined after the start
        S.late = true;
        break;
    case 'disconnect':
        net.stop();
        localStorage.removeItem(MEMBER_KEY);
        S.linkCode = S.joinCode = '';
        go('start');
        return;
    }
    render();
};

function findElections() {
    if (S.found === null) return;
    fetch('codes?scan').then(r => r.ok ? r.json() : null).then(found => {
        if (JSON.stringify(found) == JSON.stringify(S.found)) return;
        S.found = found;
        if (S.screen == 'connect') render();
    });
}
setInterval(() => { if (S.screen == 'connect') findElections(); }, 5000);

function joinSession() {
    if (!S.joinCode) return;
    localStorage.setItem(MEMBER_KEY, JSON.stringify({code: S.joinCode, name: S.name, time: Date.now()}));
    net.join({code: S.joinCode, name: S.name});
}

/* Actions, found by data-action */

function start(mode) {
    if (mode != 'client') localStorage.removeItem(VOTE_KEY);
    localStorage.setItem(NAME_KEY, S.name);
    Object.assign(S, {mode: mode, phase: 1});
    if (mode == 'client') {
        go('connect');
        findElections();
        joinSession();
    } else {
        if (mode == 'server') net.start({code: ''});
        go('setup');
    }
}

function chooseFile(accept, then) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => input.files[0].text().then(then));
    input.click();
}

const actions = {
    start: d => start(d.mode),
    joinLink: () => { S.joinCode = S.linkCode; start('client'); },
    rejoin: () => { S.joinCode = load(MEMBER_KEY).code; start('client'); },
    restore: restoreVote,
    async deleteSaved() {
        const v = load(VOTE_KEY);
        if (await confirmDialog(fill('Opravdu smazat rozdělanou volbu „{name}“ z {date}? Nedá se to vrátit.', {name: v.setup.voteNo, date: formatTime(v.time)}), 'Smazat volbu'))
            localStorage.removeItem(VOTE_KEY);
    },
    async deleteMember() {
        const m = load(MEMBER_KEY);
        if (await confirmDialog(fill('Opravdu smazat volbu {code} z {date}? Smaže se jen z tohoto prohlížeče.', {code: m.code, date: formatTime(m.time)}), 'Smazat volbu'))
            localStorage.removeItem(MEMBER_KEY);
    },
    joinSession: joinSession,
    rename() {
        localStorage.setItem(NAME_KEY, S.name);
        localStorage.setItem(MEMBER_KEY, JSON.stringify({code: S.joinCode, name: S.name, time: Date.now()}));
        net.toServer({command: 'hand_shake', name: S.name});
    },
    copyLink() {
        navigator.clipboard.writeText(S.room.link).then(() => {
            S.linkCopied = true;
            render();
            setTimeout(() => { S.linkCopied = false; render(); }, 2000);
        });
    },
    disconnect: d => {
        net.toClient(d.sid, {command: 'disconnect'});
        S.clients = S.clients.filter(c => c.sid != d.sid);
    },
    shuffle() {
        const c = S.setup.candidates;
        for (let i = c.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [c[i], c[j]] = [c[j], c[i]];
        }
        S.setup.shuffled = true;
    },
    launch: launch,
    importVote: () => chooseFile('.json', importVote),
    tab: d => go(d.to),
    reopen: d => reopen(S.groups[d.g]),
    printBallots() {
        download({header: '', footer: '', extension: 'html', title: 'Volba: ' + S.setup.voteNo,
                  content: printBallots(setupData(), 'Volba: ' + S.setup.voteNo), print: true});
        S.ballots_printed = true;
    },
    async toStart() {
        if (!await confirmDialog(S.mode == 'server'
                ? 'Opravdu zahodit tuto volbu? Připojení členové komise budou odpojeni a kód i odkaz přestanou platit.'
                : 'Opravdu zahodit nastavení této volby?', 'Zahodit volbu', 'Pokračovat v nastavení')) return;
        for (const c of S.clients) net.toClient(c.sid, {command: 'disconnect'});
        net.stop();
        localStorage.removeItem(VOTE_KEY);
        Object.assign(S, {mode: null, phase: 0, room: null, clients: [], setup: newSetup()});
        go('start');
        return true;
    },
    // The start screen then offers to come back, possibly under another name.
    async leave() {
        if (S.screen != 'connect' && !await confirmDialog('Opravdu odejít z této volby? Můžete se znovu vrátit, ale udělejte to předtím, než předseda zahájí sčítání hlasů.', 'Odejít', 'Zůstat')) return;
        net.stop();
        Object.assign(S, {mode: null, phase: 0, status: null, linkCode: '', joinCode: ''});
        go('start');
        return true;
    },
    async cancelVote() {
        if (!await confirmDialog('Opravdu zahodit sčítání? Všechny dosud zadané hlasy se smažou a členové komise budou čekat, až volbu znovu zahájíte.',
                                 'Zahodit sčítání', 'Pokračovat v zadávání')) return;
        for (const c of S.clients) net.toClient(c.sid, {command: 'cancel'});
        Object.assign(S, {groups: [], mandates: [], report: '', phase: 1});
        go('setup');
    },
    async close() {
        if (await confirmDialog('Opravdu uzavřít sčítání? Výsledek se spočítá z hlavních hromádek a hromádky už nepůjde opravit ani znovu otevřít.',
                                'Uzavřít sčítání', 'Pokračovat v zadávání'))
            closeCounting();
    },
    exportProtocol() {
        download({header: '', footer: '', extension: 'html', title: '', content: S.report, print: true,
                  pdf: 'V okně tisku zvolte jako tiskárnu „Uložit jako PDF“ (ve Windows „Microsoft Print to PDF“).'});
        S.protocol_printed = true;
    },
    exportCase() {
        const title = 'Volba_' + S.setup.voteNo;
        download({header: '<pre>', footer: '</pre>', extension: 'json', title: title,
                  content: STVDataFormats.jsonFromGroups(title, setupData(), S.groups.map(g => ({piles: g.map(pileData)})), S.mandates.map(m => m.name), [])});
    },
    exportOstv() {
        const title = 'Volba_' + S.setup.voteNo;
        download({header: '<pre>', footer: '</pre>', extension: 'blt', title: title,
                  content: STVDataFormats.bltFromGroups(title, setupData(), S.groups.map(g => ({piles: g.map(pileData)})))});
    },
    newVote: newVote,
    // typing
    async clearPile() {
        if (!await confirmDialog('Opravdu vyprázdnit hromádku?', 'Vyprázdnit hromádku')) return;
        const p = currentPile();
        p.ballots = [];
        ensureTrailing(p);
        announce(p);
        render();
    },
    vote: d => {
        const p = currentPile(), ci = +d.c;
        if (p.closed) return;
        let b = lastIncomplete(p);
        if (b.entries[ci] !== '') b = p.ballots[p.ballots.length - 1];
        b.entries[ci] = String(Math.max(0, ...b.entries.map(e => parseInt(e) || 0)) + 1);
        ensureTrailing(p);
        announce(p);
    },
    addBallot: () => { currentPile().ballots.push(blankBallot()); },
    done: () => { const p = currentPile(); p.closed = true; announce(p, true); },
    importPile: () => chooseFile('.json', text => {
        const p = currentPile(), data = JSON.parse(text);
        p.ballots = p.ballots.filter(isReal);
        for (const k in data.ballots_ab)
            for (let i = 0; i < data.ballots_ab[k]; i++)
                p.ballots.push({invalid: k == '_invalid', empty: k == '_empty', highlighted: false,
                                entries: k[0] == '_' ? S.setup.candidates.map(() => '') : k.split(':').map(e => e > 0 ? e : '')});
        ensureTrailing(p);
        announce(p);
        render();
    }),
    exportPile() {
        const setup = setupData(), piles = typingPiles().map(pileData);
        download({header: '', footer: '', extension: 'html', title: voteTitle(), content:
            '<h1>' + esc(voteTitle()) + '</h1><p><em>' + formatTime(Date.now()) + '</em></p><p>Kandidáti:</p><ol>' +
            setup.candidates.map(c => '<li>' + esc(c.name) + '</li>').join('') + '</ol><p>Data vyplnil ' + esc(S.name) + '</p>' +
            STVDataPileGroup.reportGroups(setup, piles.map(p => ({piles: [p]})), false)});
    },
};

document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    Promise.resolve(actions[el.dataset.action](el.dataset)).then(render);
});

/* Input, found by data-bind (a path into S) or data-entry (a ballot box) */

function setPath(path, value) {
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((o, k) => o[k], S)[last] = value;
}

document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.entry !== undefined) return typeEntry(el);
    if (el.dataset.pile !== undefined) { S.current = +el.value; return render(); }
    const path = el.dataset.bind, b = /^ballot\.(\d+)\.(invalid|empty)$/.exec(path || '');
    if (b) {
        const p = currentPile();
        p.ballots[b[1]][b[2]] = el.checked;
        ensureTrailing(p);
        announce(p);
    } else if (path) {
        setPath(path, el.type == 'checkbox' ? el.checked : el.value);
        if (path == 'setup.candidateCount') setCandidateCount();
        if (path == 'setup.orderedCount') setOrdered();
        if (path.startsWith('setup.gconstraints')) tidyConstraints();
    } else return;
    render();
});

// Typing a preference updates its column only, unless a new ballot is needed.
function typeEntry(el) {
    const p = currentPile(), b = p.ballots[el.dataset.b], wasLast = b == p.ballots[p.ballots.length - 1];
    b.entries[el.dataset.c] = el.value.trim();
    announce(p);
    if (wasLast && isReal(b)) return (ensureTrailing(p), render());
    const st = ballotStatus(b), cell = document.querySelector(`[data-status="${el.dataset.b}"]`);
    cell.textContent = st.text;
    cell.title = st.title;
    cell.className = 'status ' + st.cls;
}

/* Rendering */

function go(screen) {
    // Browser Back from the other screens goes through the popstate handler.
    if (screen != 'start' && !history.state) history.pushState('app', '');
    if (screen == 'start' && history.state) history.back();
    S.screen = screen;
    render();
    window.scrollTo(0, 0);
}

function render() {
    // Keep the focus and caret on the same field across re-rendering.
    const a = document.activeElement, key = a && a.dataset && a.dataset.key;
    const sel = key && a.setSelectionRange && a.type == 'text' ? [a.selectionStart, a.selectionEnd] : null;
    const open = document.querySelector('#app :popover-open');
    tips = 0;
    document.getElementById('app').innerHTML = views[S.screen]();
    if (open) document.getElementById(open.id)?.showPopover({source: document.querySelector(`[popovertarget="${open.id}"]`)});
    document.getElementById('topinfo').textContent = S.phase && S.mode != 'client' && S.screen != 'start' ? 'Označení volby: ' + S.setup.voteNo : '';
    if (key) {
        const n = document.querySelector(`[data-key="${key}"]`);
        if (n) {
            n.focus();
            if (sel) n.setSelectionRange(...sel);
        }
    }
}

const btn = (action, text, attrs = '', cls = '') =>
    `<button class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
// A "?" that shows the text in a popup; works on phones too, unlike title.
let tips = 0;
const tip = text => `<button type="button" class="tip" popovertarget="tip${++tips}" aria-label="Nápověda" title="${esc(text)}">?</button><div popover id="tip${tips}" class="tipbox">${esc(text)}</div>`;
const field = (path, label, help, attrs = '') =>
    `<div class="field"><span><label for="${path}">${label}</label>${tip(help)}</span><input type="text" id="${path}" data-bind="${path}" data-key="${path}"
     value="${esc(path.split('.').reduce((o, k) => o[k], S))}" ${attrs}></div>`;

function membersPanel() {
    const r = S.room;
    return `<aside class="panel card">
        ${r ? `<div class="code">Kód volby: <b>${esc(r.code)}</b></div>
            <p class="linkrow">Odkaz pro komisi: <a class="link" href="${esc(r.link)}" target="_blank">${esc(r.link)}</a>
            ${btn('copyLink', S.linkCopied ? 'Zkopírováno' : 'Zkopíruj odkaz', '', 'secondary small')}</p>
            ${r.port ? `<p class="hint">Pokud se členové komise nemohou připojit, má předseda komise nejspíše zapnutý firewall:
                na jeho počítači je potřeba povolit příchozí spojení na port ${esc(r.port)}. Celá komise musí být připojená ke stejné wifi.
                Veřejné wifi od sebe připojená zařízení někdy stíní, v&nbsp;takovém případě zkuste hotspot telefonu.</p>` : ''}`
            : '<p class="small">Zakládám volbu…</p>'}
        <h3>Připojení členové komise:</h3>
        <ul class="members">${S.clients.map(c => `<li>${esc(c.name)}${S.phase >= 2 && !hasPiles(c) ? ' <span class="muted">(bez hromádky)</span>' : ''}
            ${S.phase == 1 ? `<button class="icon" title="Odpojit" data-action="disconnect" data-sid="${esc(c.sid)}">×</button>` : ''}</li>`).join('')
            || '<li class="muted">zatím nikdo</li>'}</ul>
    </aside>`;
}

function tabs() {
    if (S.mode != 'standalone' || S.phase != 2) return '';
    const t = (to, text) => `<button class="tab ${S.screen == to ? 'active' : ''}" data-action="tab" data-to="${to}">${text}</button>`;
    return `<nav class="tabs">${t('running', 'Kontrolní panel')}${t('typing', 'Zadání lístků')}</nav>`;
}

// Chair screens get the members' panel beside them.
const withPanel = html => S.mode == 'server' ? `<div class="layout">${membersPanel()}<div class="content">${html}</div></div>` : tabs() + html;

const STATUS = {searching: 'Hledám volbu…', connected: 'Volba nalezena, čekám na předsedu komise, až spustí volbu.',
                not_found: 'Volba zatím nebyla nalezena, zkouším to znovu…', too_many: 'Příliš mnoho pokusů, chvíli počkám…',
                reconnecting: 'Spojení se přerušilo, připojuji se znovu…'};

const views = {
    start() {
        const v = load(VOTE_KEY), m = load(MEMBER_KEY), noName = S.name ? '' : 'disabled';
        const choice = (mode, title, text, help) => `<div class="choicerow"><button class="choice" data-action="start" data-mode="${mode}" ${noName}>
            <b>${title}</b><span>${text}</span></button>${help ? tip(help) : ''}</div>`;
        return `<section class="card narrow start">
            <h1>Sčítání hlasů</h1>
            <p class="muted">Volba jedním přenosným hlasem podle volebního řádu Strany zelených.</p>
            ${field('name', 'Zadejte své jméno', 'Pod tímto jménem vás uvidí předseda komise.', 'autocomplete="name"')}
            ${S.linkCode ? `<p>Kód volby: <b>${esc(S.linkCode)}</b></p>
                ${btn('joinLink', 'Připojit se jako člen komise', noName, 'primary wide')}` : `
            <div class="choices">
                ${choice('client', 'Člen komise', 'Zadáváte hlasovací lístky.',
                    'Slouží k zadávání lístků pro řadové členy komise. Připojíte se k volbě, kterou založí předseda komise nebo někdo, koho tím pověřil.')}
                ${S.canChair ? choice('server', 'Předseda komise', 'Založíte volbu a řídíte sčítání.',
                    'Sami v této záložce pak nezadáváte lístky, to dělají členové komise. Pokud chcete zadávat lístky, musíte si otevřít další záložku nebo okno prohlížeče.') : ''}
                ${choice('standalone', 'Jednoduchá volba bez komise', 'Sami zadáte a spočítáte lístky.',
                    'Tato volba slouží zejména pro testování a pro případ, kdy chcete importovat a prozkoumat již proběhlou volbu nebo volbu, kde se hlasy sečetly externě: pak potřebujete příslušný soubor JSON s hlasy.\n\nVolební komise musí vždy být alespoň dvoučlenná a pro kontrolu je lepší i v takovém případě použít dvě zařízení a spočítat hlasy nadvakrát.')}
            </div>
            ${v ? `<div class="saved">${btn('restore', fill(v.mode == 'server' ? 'Pokračovat v rozdělané volbě „{name}“ jako předseda komise ({date})'
                    : 'Pokračovat v rozdělané jednoduché volbě „{name}“ ({date})', {name: esc(v.setup.voteNo), date: formatTime(v.time)}), '', 'primary')}
                ${btn('deleteSaved', 'Smazat tuto volbu', '', 'secondary')}</div>` : ''}
            ${m ? `<div class="saved">${btn('rejoin', fill('Pokračovat ve volbě {code} jako člen komise „{name}“', {code: esc(m.code), name: esc(S.name)}), noName, 'primary')}
                ${btn('deleteMember', 'Smazat tuto volbu', '', 'secondary')}</div>` : ''}`}
        </section>`;
    },

    connect() {
        return `<section class="card narrow">
            <h2>Připojení</h2>
            ${field('joinCode', 'Kód volby', 'Kód vám sdělí předseda komise.', 'autocapitalize="none"')}
            ${S.found?.length ? `<div class="field"><span><label for="found">Nalezené volby</label>${tip('Volby spuštěné v místní síti. Výběrem vyplníte kód volby.')}</span>
                <select id="found" data-bind="joinCode"><option value="">Vyberte volbu…</option>${S.found.map(c =>
                    `<option ${c == normCode(S.joinCode) ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>` : ''}
            <div class="buttons">${btn('joinSession', 'Připojit', '', 'primary')} ${btn('leave', 'Zpět na úvodní obrazovku', '', 'secondary')}</div>
            <p class="status">${STATUS[S.status] || ''}</p>
        </section>`;
    },

    setup() {
        const s = S.setup, om = ordered(), problem = launchProblem(), gender = usesGender();
        const num = (path, label, tip) => field(path, label, tip, 'inputmode="numeric"');
        const cons = s.gconstraints.map((c, i) => {
            const box = k => `<input type="text" inputmode="numeric" class="tiny" data-bind="setup.gconstraints.${i}.${k}" data-key="setup.gconstraints.${i}.${k}" value="${esc(c[k])}">`;
            return `<p class="constraint">Na ${box('from')}. až ${box('to')}. pozici je nejvyšší možný počet mužů ${box('mmax')} a žen ${box('fmax')}.</p>`;
        }).join('');
        const head = `<div class="crow head"><h3>Seznam kandidátů ${tip(`Jména kandidátů v pořadí na lístku a jejich pohlaví (viditelné, pokud aplikujeme kvóty, což obvykle děláme). Zaškrtnutí určuje, na které pozice kandidát kandiduje.

Pokud kandidátka kandiduje jen na první místopředsedkyni (spolupředsedové jsou již zvoleni), zaškrtneme políčko pod jedničkou a ostatní necháme volná, pokud kandiduje jen na řadovou členku PSZ, kteří se volí bez pořadí, zaškrtneme jen políčko pod „Ost.“, pokud kandiduje na všechny pozice, zaškrtneme všechna políčka.`)}</h3>
            <span class="pos">${om && s.candidates[0] ? s.candidates[0].positions.map((x, i) =>
            `<span title="${positionTitle(i, om)}">${i < om ? i + 1 : 'Ost.'}</span>`).join('') : ''}</span></div>`;
        return (S.mode == 'server' ? '' : tabs()) + `<div class="headline"><h2>Parametry volby</h2>
            ${'<span class="nobr">' + btn('toStart', 'Zpět na úvodní obrazovku', '', 'secondary') + tip('Zahodí tuto volbu a vrátí vás na úvodní obrazovku, např. abyste mohli založit volbu s novým kódem.') + '</span>'}</div>
        <div class="setup">
            <div class="stack">${S.mode == 'server' ? membersPanel() : ''}<section class="card">
                ${field('setup.voteNo', 'Označení volby', 'Libovolný název volby. Objeví se v protokolu, na příklad: „Volba členů ÚRK“.')}
                ${num('setup.candidateCount', 'Počet kandidátů', 'Kolik lidí v této volbě kandiduje. Určuje počet řádků v seznamu kandidátů.')}
                ${num('setup.mandateCount', 'Počet mandátů', 'Kolik lidí má být zvoleno.')}
                ${num('setup.ballotCount', 'Počet hlasovacích lístků', 'Počet oprávněných voličů. Určuje, kolik lístků se vytiskne, a ukazuje postup sčítání. Když se vrátí jiný počet lístků, všechny půjdou zadat, nehledě na to, zda jich je méně nebo více.')}
                ${num('setup.m_max', 'Mužů maximálně', 'Nejvýše tolik mužů smí celkem být zvoleno. Pokud žádnou hodnotu nezadáte, kvóta pro ženy se neuplatňuje. Vyžaduje vyplněné pohlaví všech kandidátů.')}
                ${num('setup.f_max', 'Žen maximálně', 'Nejvýše tolik žen smí být zvoleno celkem. Obvykle zůstává prázdné, uplatní se jen při volbě kandidátních listin, kdy aspoň třetina kandidátů musí být muži, ledaže o ještě nižší mužské kvótě rozhodne orgán čtyřpětinovou většinou. Vyžaduje vyplněné pohlaví všech kandidátů.')}
                ${num('setup.orderedCount', 'Pozic s pořadím', 'U kolika čelních mandátů záleží na pořadí. Zbylé mandáty jsou rovnocenné. Pokud žádnou hodnotu nezadáte, na pořadí zvolení nezáleží. Pokud zadáte nějakou hodnotu, na seznamu kandidátů je pak možné zaškrtnout, že kandidují jen na určité pozice.\n\nToto se používá typicky pro volby do PSZ, kdy záleží na pozici prvních dvou, kteří se stanou místopředsedy. Pak se použije hodnota 2.\n\nPokud volíte kandidátní listinu, zadejte zde číslo rovné počtu volených mandátů.')}
                <div class="constraints">
                    <h3>Omezení pohlaví na pozicích s pořadím ${tip(`Zde nastavte podrobnější omezení pohlaví dle čl. 10 stanov. Po vyplnění řádku se objeví nový. Rozmezí určená jednotlivými řádky se mohou překrývat a platí všechna zároveň. První dvě políčka určují rozmezí pozic, druhá dvě nejvyšší počet mužů a žen na nich.

Když dané pohlaví může obsadit všechny pozice v daném rozmezí, zadejte pro něj hodnotu rovnou počtu pozic v daném rozmezí (pokud na prvních dvou místech mohou být dvě ženy, maximální počet žen je 2).

Například pro kandidátní listinu o 9 lidech podle odst. 4 čl. 10 stanov zadáte „1, 2, 1, 2“, „1, 5, 3, 5“ a „1, 9, 6, 6“. Omezení platí jen pro pozice s pořadím.

Mimo volby kandidátní listiny se používá na společnou volbu místopředsedů SZ a dalších členů PSZ a na volbu delegátů, kde v každé ukončené trojici musí být alespoň jedna žena.`)}</h3>${cons}</div>
                ${S.mode == 'standalone' ? '<span class="nobr">' + btn('importVote', 'Načíst volbu ze souboru JSON', '', 'secondary') + tip('Načte nastavení i hlasy volby ze souboru z „Export do JSONu“ (nebo z testů programu), aby se dala znovu spočítat.') + '</span>' : ''}
            </section></div>
            <section class="card">
                <div class="candidates">${head}${s.candidates.map((c, i) => `<div class="crow">
                    <input type="text" data-bind="setup.candidates.${i}.name" data-key="setup.candidates.${i}.name" value="${esc(c.name)}" aria-label="Jméno kandidáta">
                    ${gender ? `<select data-bind="setup.candidates.${i}.gender" data-key="setup.candidates.${i}.gender" aria-label="Pohlaví">
                        ${[['', '–'], ['F', 'Žena'], ['M', 'Muž']].map(([v, t]) => `<option value="${v}" ${c.gender == v ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>` : '<span></span>'}
                    <span class="pos">${c.positions.map((a, j) => `<input type="checkbox" title="${positionTitle(j, om)}" data-bind="setup.candidates.${i}.positions.${j}" ${a ? 'checked' : ''}>`).join('')}</span>
                </div>`).join('') || '<p class="muted">Nejdřív vyplňte počet kandidátů.</p>'}</div>
                ${om && s.candidates.length ? '<p class="poshint">Zaškrtněte ty pozice, na které kandidát(ka) kandiduje.</p>' : ''}
                <div class="split">
                    <div>${'<span class="nobr">' + btn('shuffle', 'Zamíchat kandidáty', `${s.shuffled || !s.candidates.length ? 'disabled' : ''}`, 'secondary') + tip('Jednou náhodně zamíchá pořadí kandidátů, pokud ho komise nevylosovala předem. Pořadí určuje pořadí na lístku a při rovnosti hlasů rozhoduje.\n\nPokud jste tlačítko zmáčkli omylem moc brzy, vylosujte pořadí kandidátů fyzicky například pomocí tahání jejich jmen z\u00a0klobouku. Omezení na jedno míchání je zde proto, aby se nemíchalo podruhé, pokud se vám první výsledek nelíbí.') + '</span>'}
                        ${s.shuffled ? '<p class="note plain">Kandidáti již byli zamícháni.</p>' : '<p class="note">Pokud jste pořadí kandidátů nelosovali fyzicky, udělejte to stiskem tlačítka. Kandidáti musí být zamícháni.</p>'}</div>
                    <div class="right">${'<span class="nobr">' + btn('launch', 'Zahájit volbu', `${problem ? 'disabled' : ''}`, 'primary') + tip('Rozdělí hromádky lístků mezi připojené členy komise a zahájí sčítání.\n\nZahájení volby lze vrátit a neztratíte nastavení, ale ztratí se všechny doposud zadané lístky. Pokud se někdo v průběhu volby odpojí, může se zase připojit pod stejným jménem, ale musí tam být v okamžiku, kdy je volba zahájena.') + '</span>'}
                        ${problem ? `<p class="note">${esc(problem)}</p>` : ''}
                        ${S.mode == 'server' && S.clients.length >= 2 ? `<p class="note plain">Nezahajujte volbu, dokud se nepřipojili všichni členové komise!</p>` : ''}</div>
                </div>
            </section>
        </div>`;
    },

    running() {
        const all = S.groups.map(groupStatus), canClose = S.groups.length && all.every(s => s.status == 'ok');
        const share = Math.max(1, (parseInt(S.setup.ballotCount) || 1) / Math.max(1, S.groups.length));
        const bar = p => {
            const n = progress(p);
            return `<div class="bar ${p.closed ? 'closed' : ''}" title="${fill(plural(n, 'V hromádce byl spočten {n} hlas', 'V hromádce byly spočteny {n} hlasy', 'V hromádce bylo spočteno {n} hlasů'), {n: n})}">
                <i style="--p: ${Math.min(100, Math.round(n / share * 100))}%"></i><span>${n}</span></div>`;
        };
        return withPanel(`<div class="headline"><h2>Průběh volby</h2>
            <div class="print">${btn('printBallots', 'Tisk hlasovacích lístků', '', S.ballots_printed ? 'secondary' : 'primary')}
            <p class="note">Spustí novou stránku, ze které budete moci vytisknout předvyplněné hlasovací lístky.</p></div></div>
        <section class="card">
            <h3>Pokrok v zadávání</h3>
            <table class="progress">
                <thead><tr><th>Hromádka</th><th>Hlavní</th><th>Kontrolní</th><th>Stav</th><th></th></tr></thead>
                <tbody>${S.groups.map((g, i) => `<tr><td>${esc(g[0].name)}</td><td>${bar(g[0])}</td><td>${bar(g[1])}</td>
                    <td><span class="dot ${all[i].status}" title="${esc(all[i].title)}"></span></td>
                    <td>${btn('reopen', 'Opravit', `data-g="${i}" title="Znovu otevře hromádku, aby ji člen komise mohl opravit."`, 'secondary small')}</td></tr>`).join('')}</tbody>
            </table>
        </section>
        <div class="actions">
            ${'<span class="nobr">' + btn('cancelVote', 'Zpět k nastavení volby', '', 'secondary') + tip('Zahodí sčítání a vrátí vás k nastavení volby, např. aby se mohl připojit další člen komise.') + '</span>'}
            <div class="right">${canClose ? '' : '<p class="note">Sčítání lze uzavřít, až budou všechny hromádky svítit zeleně.</p>'}
                ${'<span class="nobr">' + btn('close', 'Uzavřít sčítání', `${canClose ? '' : 'disabled'}`, 'primary') + tip('Spočítá výsledek volby z hlavních hromádek. Nelze vrátit: hromádky pak už nepůjde opravit ani znovu otevřít.') + '</span>'}</div>
        </div>`);
    },

    results() {
        return withPanel(`<h2>Volba uzavřena</h2>
        <section class="card">
            <h3>Výsledky – mandáty</h3>
            <ol class="mandates">${S.mandates.map(m => `<li><b>${esc(m.name)}</b> <span class="muted">první místa: ${esc(m.first_score)}, při zvolení: ${esc(m.score)}</span></li>`).join('')}</ol>
        </section>
        <section class="card exports">
            <div>${'<span class="nobr">' + btn('exportProtocol', 'Export protokolu do PDF', '', 'primary') + tip('Uloží protokol o výpočtu jako soubor, který se přikládá ke zprávě o výsledcích voleb.') + '</span>'}<p class="note">Tento soubor se připojí k zápisu.</p></div>
            <div>${btn('exportCase', 'Export do JSONu', '', 'primary')}<p class="note">Tento soubor se připojí k zápisu.</p></div>
            <div>${btn('exportOstv', 'Export do OpenSTV', '', 'secondary')}</div>
        </section>
        <section class="card report"><h3>Zpráva o výpočtu</h3>${S.report}</section>
        <div class="actions"><span></span>${btn('newVote', 'Přejít k nové volbě', `title="Uložili jste protokol?" ${S.protocol_printed ? '' : 'disabled'}`, 'primary')}</div>`);
    },

    typing() {
        const piles = typingPiles(), p = currentPile();
        if (S.phase != 2 || !p) return tabs() + `<section class="card narrow waiting"><h2>Čekám na zadání</h2>
            ${S.late ? `<div class="muted">Volba už běží bez vás.${tip('Předseda komise zahájil volbu dřív, než jste se připojili, a hromádky už rozdělil. Pokud máte zadávat lístky, musí předseda volbu vrátit do nastavení a zahájit ji znovu.')}</div>`
                : `<div class="muted">Předseda komise ještě volbu nezahájil.${tip('Předseda musí volbu nastavit a spustit. Pokud jste si již v\u00a0komisi hlasy rozdělili na hromádky, nemáte nyní nic na práci.')}</div>`}
            ${S.mode == 'client' ? `<p>Kód volby: <b>${esc(S.joinCode)}</b></p>
                ${S.status && S.status != 'connected' ? `<p class="status">${STATUS[S.status]}</p>` : ''}` + field('name', 'Vaše jméno', 'Pod tímto jménem vás vidí předseda komise.', 'autocomplete="name"') +
                `<div class="buttons">${btn('rename', 'Změnit jméno', S.name ? '' : 'disabled', 'secondary')} ${btn('leave', 'Odejít z volby', '', 'secondary')}</div>` : ''}</section>`;
        const closed = p.closed ? 'disabled' : '', cands = S.setup.candidates;
        const row = (label, help, cells) => `<tr><th>${label} ${tip(help)}</th>${cells}</tr>`;
        return tabs() + `<div class="headline"><h2>${esc(voteTitle())}</h2>
            <div class="toolbar"><select data-pile data-key="pile" aria-label="Hromádka">${piles.map((q, i) =>
                `<option value="${i}" ${i == S.current ? 'selected' : ''}>${esc(desc(q))}</option>`).join('')}</select>
            ${btn('clearPile', 'Začít znovu', closed, 'secondary')}</div></div>
        ${p.closed ? '<p class="banner">Hromádka je uzavřená. Znovu ji otevřít může jen předseda komise.</p>' : ''}
        <div class="typing-wrap"><table class="typing">
            ${row('Status', 'Tento řádek vám řekne, pokud jste zadali hlas špatně.\n\nOK – hlas je v pořádku.\nD: X – pořadí X jste zadali dvakrát.\nCh: X – pořadí X chybí, pořadí musí být nepřerušovaná řada od jedničky.', p.ballots.map((b, i) => {
                const st = ballotStatus(b);
                return `<td class="status ${st.cls}" data-status="${i}" title="${esc(st.title)}">${st.text}</td>`;
            }).join(''))}
            ${['invalid', 'empty'].map(k => row(k == 'invalid' ? 'Neplatný hlas' : 'Prázdný hlas',
                k == 'invalid' ? 'Zaškrtněte, pokud se jedná o neplatný hlas' : 'Zaškrtněte, pokud se jedná o prázdný hlas',
                p.ballots.map((b, i) => `<td title="${k == 'invalid' ? 'Zaškrtněte, pokud se jedná o neplatný hlas' : 'Zaškrtněte, pokud se jedná o prázdný hlas'}">
                    <input type="checkbox" data-bind="ballot.${i}.${k}" ${b[k] ? 'checked' : ''} ${closed}></td>`).join(''))).join('')}
            ${cands.map((c, ci) => `<tr><th><button class="cand" data-action="vote" data-c="${ci}" title="${esc(c.name)}" ${closed}>${esc(c.name)}</button></th>
                ${p.ballots.map((b, bi) => `<td title="${esc(c.name)}"><input type="text" inputmode="numeric" class="pref" tabindex="${bi + 1}"
                    data-entry data-b="${bi}" data-c="${ci}" data-key="e${bi}.${ci}" value="${esc(b.entries[ci])}" ${closed}></td>`).join('')}</tr>`).join('')}
            <tr><th><button class="plus" data-action="addBallot" title="Přidat hlas" ${closed}>+</button>
                <small>Klikání na jména kandidátů vyplní jejich pořadí</small></th>
                ${p.ballots.map((b, i) => `<td class="num ${b.highlighted ? 'hl' : ''}" title="Toto je hlas č. ${i + 1}">${i + 1}</td>`).join('')}</tr>
        </table></div>
        <div class="actions">
            ${btn('importPile', 'Importuj data', `title="Importuj data ze souboru" ${closed}`, 'secondary')}
            <div class="right">${'<span class="nobr">' + btn('exportPile', 'Export protokolu', `${p.closed ? '' : 'disabled'}`, 'secondary') + tip('Uloží přehled hlasů zadaných v této hromádce jako soubor, např. jako doklad toho, co jste zadali.') + '</span>'}
            ${btn('done', 'Uzavřít tuto hromádku (znovu ji otevřít může jen předseda komise)', closed, 'primary')}</div>
        </div>`;
    },
};

/* Start */

setInterval(saveVote, 2000);
// Save at once when the page is hidden or left, and ask before leaving an open election.
document.addEventListener('visibilitychange', () => { if (document.hidden) saveVote(); });
addEventListener('beforeunload', e => {
    if (S.phase == 2 || S.phase == 1 && S.mode == 'server') e.preventDefault();
});
// Back asks before leaving the setup or the waiting room, and is ignored while counting.
addEventListener('popstate', async () => {
    const out = S.screen != 'start' && S.phase == 1 && (S.mode == 'client' ? 'leave' : 'toStart');
    if (S.screen != 'start' && !(out && await actions[out]())) history.pushState('app', '');
});
fetch('chair').then(r => { S.canChair = r.ok; if (S.screen == 'start') render(); });
const member = load(MEMBER_KEY);
if (member && !params.get('name')) {
    S.name = member.name;
    if (params.get('join') && normCode(params.get('join')) == normCode(member.code)) params.set('name', member.name);
}
render();
if (params.get('join') && params.get('name')) {
    S.name = params.get('name');
    S.joinCode = params.get('join');
    start('client');
}
