// STV Ballot user interface: one state object S, the screens in index.html
// filled in by render(), and handlers found through data-action and data-bind.
'use strict';

// Saved elections are kept under these prefixes and an id each.
const VOTE_KEY = 'stvballot-vote-', MEMBER_KEY = 'stvballot-member-', NAME_KEY = 'stvballot-name';
const stv = new STV();
const params = new URLSearchParams(location.search);

const load = k => JSON.parse(localStorage.getItem(k) || 'null');
// Proves to the chair that a member coming back under the same name is the same browser.
// Not randomUUID: members on the local network have no secure context.
const TOKEN = localStorage.getItem('stvballot-token') || [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
localStorage.setItem('stvballot-token', TOKEN);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (m, k) => values[k]);
const formatTime = t => new Date(t).toLocaleString('cs-CZ', {day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'});
// Like the server: "Bříza-822" is "briza822".
const normCode = c => c.toLowerCase().normalize('NFD').replace(/[̀-ͯ\s-]/g, '');
const plural = (n, one, few, many) => n == 1 ? one : n >= 2 && n <= 4 ? few : many;

// Saved elections, newest first, as [key, data].
const saved = prefix => Object.keys(localStorage).filter(k => k.startsWith(prefix))
    .map(k => [k, load(k)]).sort((a, b) => b[1].time - a[1].time);
const memberKey = code => MEMBER_KEY + normCode(code);
// From when only one of each was kept.
for (const [old, key] of [['stvballot-vote', v => VOTE_KEY + v.time], ['stvballot-member', v => memberKey(v.code)]]) {
    const v = load(old);
    if (v) localStorage.setItem(key(v), JSON.stringify(v));
    localStorage.removeItem(old);
}
// The chair's elections stay until deleted, the members' for a year.
for (const [k, v] of saved(VOTE_KEY)) if (v.v != 2) localStorage.removeItem(k);
for (const [k, v] of saved(MEMBER_KEY)) if (!(Date.now() - v.time < 365 * 24 * 3600 * 1000)) localStorage.removeItem(k);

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
    canChair: false,
    status: null,     // of a member's connection
    found: [],        // elections running on the local network, null if hosted
    room: null,       // the chair's election: code, key, link, port
    voteKey: null,    // where the chair's or simple election is saved
    linkCopied: false,
    clients: [],      // members: sid, name
    setup: newSetup(),
    groups: [],       // the chair's piles, a main and a check pile per member
    piles: [],        // a member's piles
    current: 0,       // the pile being typed
    at: '',           // a ballot number, to remove one in the middle or add one after it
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
    if (S.mode == 'server' && S.clients.length < 2) return 'Nelze zahájit sčítání, dokud nejsou připojeni alespoň dva členové komise.';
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
// Piles are lettered like the paper stacks: "Alice — A", its ballots A1, A2, …
const letter = i => i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
const pileLetter = p => / — (\S+)$/.exec(p.name)?.[1] ?? '';
const progress = p => p.ballots.filter(isReal).length;

function ensureTrailing(p) {
    const last = p.ballots[p.ballots.length - 1];
    if (!last || isReal(last)) p.ballots.push(blankBallot());
}

// For comparing, empty ballots in the middle stay, so that positions match the table.
function pileData(p, compare) {
    const ballots = compare ? p.ballots.slice(0, p.ballots.findLastIndex(isReal) + 1) : p.ballots.filter(isReal);
    return new STVDataPile(p.name, p.note, ballots.map((b, i) =>
        new STVDataBallot(b.invalid, b.empty, b.entries.map(e => parseInt(e)), touched(b), b.highlighted, i)), false, p.client);
}

function pileFromData(d) {
    const p = {name: d.name, note: d.note || '', client: d.client ?? null,
        ballots: d.ballots.map(b => ({invalid: !!b.invalid, empty: !!b.empty, highlighted: !!b.highlighted,
                                     entries: b.entries.map(e => e > 0 ? String(e) : '')}))};
    ensureTrailing(p);
    return p;
}

// The piles compare as they are typed: the ballots both have, without the last
// one of the shorter pile, which may still be being typed. They agree when
// they have the same ballots and are not empty.
function groupStatus(g) {
    const piles = g.map(p => pileData(p, true)), [a, b] = piles.map(p => p.ballots.length), L = pileLetter(g[0]);
    const n = a == b ? a : Math.min(a, b) - 1;
    // Position by position: the paper ballots are numbered, so two swapped ones differ too.
    const positions = [...Array(Math.max(0, n)).keys()].filter(i => ballotKey(piles[0].ballots[i]) != ballotKey(piles[1].ballots[i]));
    const ids = positions.map(i => L + (i + 1));
    let diff = ids.length ? 'Liší se hlasy ' + (ids.length > 10 ? ids.slice(0, 10).join(', ') + ' a další' : ids.join(', ')) + '.' : '';
    // Compared as counted sets, the ballots really to fix: one pile's extra votes, paired with the other's.
    if (diff) {
        const count = p => p.ballots.reduce((c, b) => (c[ballotKey(b)] = (c[ballotKey(b)] || 0) + 1, c), {});
        const [x, y] = piles.map(p => count({ballots: p.ballots.slice(0, n)})), extra = (u, v) => Object.keys(u).reduce((s, k) => s + Math.max(0, u[k] - (v[k] || 0)), 0);
        const fix = Math.max(extra(x, y), extra(y, x));
        if (!fix) diff += ' Hromádky obsahují stejné hlasy, jen v jiném pořadí.';
        else if (fix < ids.length) diff += ' ' + fill(plural(fix, 'Nejspíš jde jen o {n} lístek, ostatní hlasy jsou jen posunuté.',
            'Nejspíš jde jen o {n} lístky, ostatní hlasy jsou jen posunuté.', 'Nejspíš jde jen o {n} lístků, ostatní hlasy jsou jen posunuté.'), {n: fix});
    }
    // Who is ahead: "Alice má navíc A10–A12, které Bob zatím nemá."
    const who = i => S.clients.find(c => c.sid == g[i].client)?.name ?? (i ? 'Kontrolní hromádka' : 'Hlavní hromádka');
    const lag = a == b ? '' : (([i, lo, hi]) => fill('{a} má navíc {r}, které {b} zatím nemá.', {a: who(i), b: who(1 - i),
        r: L + lo + (hi > lo ? '–' + L + hi : '')}))(a > b ? [0, b + 1, a] : [1, a + 1, b]);
    if (diff) return {status: 'error', title: 'Hromádky se liší', positions: positions, diff: diff, lag: lag};
    if (a == b && a > 0) return {status: 'ok', title: 'Hromádky byly zadány stejně'};
    return {status: 'open', title: 'Zadává se', lag: lag};
}

// What the piles agreeing cannot catch, as both may have the same mistake.
function closeWarnings() {
    const n = S.groups.reduce((s, [p]) => s + progress(p), 0), m = parseInt(S.setup.ballotCount);
    return n == m ? [] : [fill(plural(n, 'Zadán {n} lístek', 'Zadány {n} lístky', 'Zadáno {n} lístků') + ', v nastavení je {m} hlasovacích lístků.', {n: n, m: m})];
}

// Ballots both piles may have typed alike, which still must not be counted so: closing waits for them.
function closeBlocks() {
    const w = [], ids = test => S.groups.flatMap(([p]) => p.ballots.map((b, i) => test(b, i, p) ? pileLetter(p) + (i + 1) : '').filter(Boolean));
    const bad = ids(b => ballotStatus(b).cls == 'bad');
    if (bad.length) w.push(fill(bad.length == 1
        ? 'Lístek {l} má chybu v pořadí preferencí: buď je to překlep, nebo je lístek podle pokynů na lístku neplatný a je třeba ho tak označit.'
        : 'Lístky {l} mají chybu v pořadí preferencí: buď jsou to překlepy, nebo jsou lístky podle pokynů na lístku neplatné a je třeba je tak označit.', {l: bad.join(', ')}));
    const blank = ids((b, i, p) => !isReal(b) && i < p.ballots.findLastIndex(isReal));
    if (blank.length) w.push(fill(blank.length == 1
        ? 'Lístek {l} nemá nic vyplněno: označte ho jako prázdný hlas, nebo ho odeberte.'
        : 'Lístky {l} nemají nic vyplněno: označte je jako prázdný hlas, nebo je odeberte.', {l: blank.join(', ')}));
    return w;
}

// Marks the differing ballots in both piles and tells the members typing them.
function mark(g) {
    const st = groupStatus(g), d = {positions: st.positions || [], diff: st.diff || '', lag: st.lag || ''};
    for (const p of g) {
        setMarks(p, d);
        if (p.client) net.toClient(p.client, {command: 'marks', content: {name: p.name, note: p.note, ...d}});
    }
}
const setMarks = (p, d) => {
    p.ballots.forEach((b, i) => b.highlighted = d.positions.includes(i));
    Object.assign(p, {diff: d.diff, lag: d.lag});
};

// Short enough for the column; the tooltip explains it.
function ballotStatus(b) {
    if (b.invalid || b.empty) return {text: 'OK', cls: 'ok', title: b.invalid ? 'Neplatný hlas' : 'Prázdný hlas'};
    if (!touched(b)) return {text: '', cls: '', title: ''};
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
    if (S.mode == 'standalone') return mark(S.groups[0]);
    if (S.mode != 'client') return;
    clearTimeout(announceTimers[desc(p)]);
    const send = () => (delete announceTimers[desc(p)], net.toServer({command: 'pile_change', data: {pile: pileData(p, true)}}));
    if (now) send(); else announceTimers[desc(p)] = setTimeout(send, 300);
}

/* Dialogs and downloads */

function confirmDialog(msg, ok, cancel = 'Zpět') {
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

function saveFile(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type: 'text/plain'}));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const htmlFile = (title, body) => `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body { font-family: system-ui, sans-serif; } table { border-collapse: collapse; } td, th { padding: .1rem .5rem; }
table.griddy td, table.griddy th { border: 1px solid #ccc; text-align: center; }</style></head><body>${body}</body></html>`;

// Prints only this HTML; the title is the name of a PDF saved from the print dialog.
function printPage(title, html) {
    const area = document.getElementById('print'), was = document.title;
    area.innerHTML = html;
    document.title = title;
    addEventListener('afterprint', () => { area.innerHTML = ''; document.title = was; }, {once: true});
    print();
}

// Ballots of a JSON export or test case: "1:3:2" ranks candidates, "_invalid" and "_empty" count those.
// "ballots" keeps the order of an exported pile.
const ballotsOf = (t, n) => (t.ballots || Object.entries(t.ballots_ab).flatMap(([k, count]) => Array(count).fill(k))).map(k =>
    ({invalid: k == '_invalid', empty: k == '_empty', highlighted: false, entries: k[0] == '_' ? Array(n).fill('') : k.split(':').map(e => e > 0 ? e : '')}));
const ballotKey = b => b.invalid ? '_invalid' : b.empty ? '_empty' : b.entries.join(':');

const voteTitle = () => 'Volba ' + S.setup.voteNo;

function printBallots(setup, title) {
    let ret = '<div class="ballots">';
    for (let i = 0; i < setup.ballotCount; i++) {
        ret += '<div class="ballot"><h1>' + esc(title) + '</h1>' + stv.ballot_header();
        for (const c of setup.candidates) ret += '<div class="ballot_row"><span class="box">❏</span>' + esc(c.name) + '</div>';
        // Empty on every ballot: the committee numbers them after opening the box.
        ret += '<p class="for_committee">Vyplní komise — písmeno hromádky a číslo hlasu: <span></span></p></div>';
    }
    return ret + '</div>';
}

/* Persistence of the chair's or simple-mode election */

// Held by the tab running the election, so that others do not delete it.
let held = null, unlock = () => {};
function holdLock(key) {
    if (key == held) return;
    unlock();
    unlock = () => {};
    held = key;
    if (key) navigator.locks?.request(key, () => held == key ? new Promise(r => unlock = r) : null);
}
const runElsewhere = async key => key != held && (await navigator.locks?.query())?.held.some(l => l.name == key);
const ELSEWHERE = 'Tuto volbu teď řídí jiná záložka nebo okno prohlížeče. Zavřete je, než budete moci ';

let lastSaved = null;
function saveVote() {
    const on = (S.mode == 'server' || S.mode == 'standalone') && S.phase;
    holdLock(on ? S.voteKey : null);
    if (!on) return;
    const v = {v: 2, mode: S.mode, phase: S.phase, name: S.name, room: S.room && {code: S.room.code, key: S.room.key},
        clients: S.clients, setup: S.setup, groups: S.groups, kept: S.kept, report: S.report, mandates: S.mandates,
        ballots_printed: S.ballots_printed, protocol_printed: S.protocol_printed};
    const json = JSON.stringify(v);
    if (json != lastSaved) {
        lastSaved = json;
        v.time = Date.now();
        localStorage.setItem(S.voteKey, JSON.stringify(v));
    }
}

function restoreVote(key) {
    const v = load(key);
    S.voteKey = key;
    Object.assign(S, {mode: v.mode, phase: v.phase, name: v.name, clients: v.clients, setup: v.setup, groups: v.groups,
        report: v.report2 || v.report, mandates: v.mandates, ballots_printed: v.ballots_printed, protocol_printed: v.protocol_printed, current: 0, kept: v.kept});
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

// Piles typed before going back to the setup return if the number of
// candidates and the members are the same, except members removed with
// nothing typed: their pile goes, and the one they were to check gets the
// checker of theirs.
function keptGroups() {
    const k = S.kept, n = S.setup.candidates.length, empty = p => !p.ballots.some(isReal);
    if (!k || k.flat().every(empty) || !k.flat().every(p => p.ballots.every(b => b.entries.length == n))) return null;
    if (S.mode == 'standalone') return k;
    const here = name => S.clients.some(c => c.name == name), groups = k.map(g => g.map(p => ({...p})));
    for (const [own] of k.filter(([own]) => !here(own.typist))) {
        const g = groups.find(([o]) => o.typist == own.typist), z = groups.find(([, c]) => c.typist == own.typist);
        if (!empty(g[0]) || !empty(g[1]) || !empty(z[1]) || g[1].typist == z[0].typist) return null;
        Object.assign(z[1], {typist: g[1].typist, note: '(vyplnil ' + g[1].typist + ')'});
        groups.splice(groups.indexOf(g), 1);
    }
    return groups.length == S.clients.length && groups.flat().every(p => here(p.typist)) ? groups : null;
}
const keptFits = () => !!keptGroups();

function launch() {
    Object.assign(S, {phase: 2, report: '', mandates: []});
    const kept = keptGroups();
    S.kept = null;
    if (kept) {
        S.groups = kept;
        for (const p of kept.flat()) if (p.typist) p.client = S.clients.find(c => c.name == p.typist).sid;
    } else if (S.mode == 'standalone') {
        // The name is not needed here.
        const name = (S.name || 'Hromádka') + ' — A';
        S.groups = [[{name: name, note: '', ballots: [], client: null}, {name: name, note: 'kontrola', ballots: [], client: null}]];
    } else {
        const by = checkers(S.clients.length);
        S.groups = S.clients.map((c, i) => [
            {name: c.name + ' — ' + letter(i), note: '', ballots: [], client: c.sid},
            {name: c.name + ' — ' + letter(i), note: '(vyplnil ' + S.clients[by[i]].name + ')', ballots: [], client: S.clients[by[i]].sid}]);
    }
    if (S.mode == 'server') {
        const setup = setupData();
        for (const c of S.clients) net.toClient(c.sid, {command: 'set_setup', content: setup});
        for (const p of S.groups.flat()) net.toClient(p.client, {command: 'create_pile', content: pileData(p, true)});
    }
    S.groups.flat().forEach(ensureTrailing);
    S.groups.forEach(mark);
    S.current = 0;
    go('running');
}


const caseJson = () => STVDataFormats.jsonFromGroups('Volba_' + S.setup.voteNo, setupData(),
    S.groups.map(g => ({piles: g.map(pileData)})), S.mandates.map(m => m.name), []);

// JSON in few lines for print: each key on its own line, its items packed into lines of up to 90 characters,
// broken only between items, so that text copied out of the PDF is the same JSON.
function denseJson(o) {
    const one = v => Array.isArray(v) ? '[' + v.map(one).join(', ') + ']' : v && typeof v == 'object' ?
        '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + one(x)).join(', ') + '}' : JSON.stringify(v);
    return '{\n' + Object.entries(o).map(([k, v]) => {
        const items = !v || typeof v != 'object' ? null : Array.isArray(v) ? v.map(one) : Object.entries(v).map(([a, x]) => JSON.stringify(a) + ': ' + one(x));
        if (!items) return '  ' + JSON.stringify(k) + ': ' + one(v);
        const [open, close] = Array.isArray(v) ? '[]' : '{}', lines = [];
        let line = '  ' + JSON.stringify(k) + ': ' + open;
        items.forEach((it, i) => {
            const piece = it + (i < items.length - 1 ? ',' : close);
            if (line.length + piece.length + 1 > 90 && !/[\[{]$/.test(line)) lines.push(line), line = '    ' + piece;
            else line += (/[\[{]$/.test(line) ? '' : ' ') + piece;
        });
        if (!items.length) line += close;
        return lines.concat(line).join('\n');
    }).join(',\n') + '\n}';
}

// The protocol of the count; the elected kept for the exports.
function countReport() {
    const groups = S.groups.map(g => ({piles: g.map(pileData)}));
    const start = Date.now(), report = stv_report(setupData(), STVDataBallot.combineGroups(groups), mandates =>
        S.mandates = mandates.map(m => ({name: m.name, score: m.score, first_score: m.first_score, is_null: m.is_null})));
    const at = new Date(start).toLocaleDateString('cs-CZ') + ' v ' + new Date(start).toLocaleTimeString('cs-CZ'), took = ((Date.now() - start) / 1000).toFixed(2).replace('.', ',');
    S.report = '<div class="report-head"><h1>' + esc(voteTitle()) + '</h1><p class="muted">Výpočet proběhl ' + at +
        ' a trval ' + took + ' s.</p></div>' + report;
}

// Loads the scripts again, so that a changed report shows without reloading the page.
const reload = names => names.reduce((p, n) => p.then(() => new Promise((ok, fail) => {
    const s = document.createElement('script');
    Object.assign(s, {src: 'js/' + n + '.js?' + Date.now(), onload: ok, onerror: fail});
    document.head.append(s);
})), Promise.resolve());

function closeCounting() {
    countReport();
    Object.assign(S, {phase: 3, protocol_printed: false});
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
    const t = JSON.parse(text), om = parseInt(t.ordered) || 0, ballots = ballotsOf(t, t.candidates.length);
    setupFromData({voteNo: t.name || 'Import', mandateCount: t.mandates, ballotCount: ballots.length, m_max: t.m_max, f_max: t.f_max,
        orderedCount: om, gconstraints: t.gconstraints,
        candidates: t.candidates.map((name, i) => {
            const ap = (t.acceptable_positions || [])[i];
            return {name: name, gender: (t.genders || [])[i] || '', acceptable_positions: ap && ap.length ? ap : positionsFor(om)};
        })}, true);
    launch();
    for (const p of S.groups[0]) {
        p.ballots = ballots.map(b => structuredClone(b));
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
    await confirmDialog(status == 403 ? 'Předseda musí aplikaci spustit na svém počítači.' : 'Volbu se nepodařilo zahájit (' + status + ').', 'Zpět', '');
    go('start');
};

// Another tab chairs this or, locally, another election: stop here, also saving.
net.on.replaced = async other => {
    Object.assign(S, {mode: null, phase: 0, room: null, clients: []});
    go('start');
    await confirmDialog(other
        ? 'Na tomto počítači teď jiná záložka nebo okno prohlížeče řídí jinou volbu komise a najednou lze řídit jen jednu. Zavřete je a zkuste to znovu.'
        : 'Tuto volbu teď řídí jiná záložka nebo okno prohlížeče. Pokud ji chcete řídit zde, zavřete je a zkuste to znovu.', 'Rozumím', '');
};

net.on.client = async msg => {
    const client = S.clients.find(c => c.sid == msg.sid);
    switch (msg.command) {
    case 'hand_shake': {
        const fresh = {sid: msg.sid, name: msg.name, token: msg.token}, renamed = S.clients.find(c => c.sid == msg.sid);
        const orig = S.clients.find(c => c.name == msg.name && c != renamed);
        if (orig && (renamed || orig.token != msg.token && !await confirmDialog(fill('Člen komise „{name}“ se připojuje z jiného prohlížeče. ' +
                'Pokud to opravdu je on(a), povolte to; dosavadní připojení se odpojí.', {name: msg.name}), 'Povolit', 'Odmítnout'))) {
            net.toClient(msg.sid, {command: 'taken'});
            break;
        }
        if (renamed) {
            // Piles kept from before going back to the setup follow the new name.
            for (const [own, check] of S.kept || []) {
                if (own.typist == renamed.name) for (const p of [own, check]) p.name = msg.name + ' — ' + pileLetter(p);
                if (check.typist == renamed.name) check.note = '(vyplnil ' + msg.name + ')';
            }
            for (const p of (S.kept || []).flat()) if (p.typist == renamed.name) p.typist = msg.name;
            renamed.name = msg.name;
            break;
        }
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
                net.toClient(fresh.sid, {command: 'create_pile', content: pileData(p, true)});
            }
        }
        if (S.phase >= 2 && !hasPiles(fresh)) net.toClient(fresh.sid, {command: 'late'});
        break;
    }
    case 'pile_change': { // only from the member the pile was given to
        const d = msg.data.pile, p = S.groups.flat().find(p => p.name == d.name && p.note == d.note && p.client == msg.sid);
        if (p) p.ballots = pileFromData(d).ballots, mark(S.groups.find(g => g.includes(p)));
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
        net.toServer({command: 'hand_shake', name: S.name, token: TOKEN});
        break;
    case 'resend':
        resendPiles();
        break;
    case 'accepted':
        S.status = null;
        go('typing');
        return;
    // After a lost connection the member keeps its piles: they are newer than the chair's copy.
    case 'set_setup':
        setupFromData(msg.content, true);
        if (S.phase != 2) Object.assign(S, {piles: [], current: 0, phase: 2});
        saveMember();
        break;
    case 'create_pile': {
        const p = pileFromData(msg.content), own = S.piles.find(q => q.name == p.name && q.note == p.note);
        if (own) { announce(own, true); break; }
        S.piles.push(p);
        // Start on the member's own pile, not the one to check.
        if (!p.note) S.current = S.piles.length - 1;
        Object.assign(S, {phase: 2, late: false});
        break;
    }
    case 'marks': {
        const d = msg.content, p = S.piles.find(p => p.name == d.name && p.note == d.note);
        if (p) setMarks(p, d);
        break;
    }
    case 'cancel': // the chair went back to the setup
        Object.assign(S, {piles: [], current: 0, phase: 1, late: false});
        break;
    case 'chair':
        S.chairAway = !msg.present;
        break;
    case 'late': // joined after the start
        S.late = true;
        break;
    case 'taken':
    case 'disconnect':
        net.stop();
        localStorage.removeItem(memberKey(S.joinCode));
        S.joinCode = '';
        go('start');
        if (msg.command == 'taken') confirmDialog('Předseda komise nepovolil připojení pod tímto jménem, používá ho jiný člen komise.', 'Rozumím', '');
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

// A member's election, to join it again; its name is known once it starts.
const saveMember = () => localStorage.setItem(memberKey(S.joinCode), JSON.stringify({code: S.joinCode, name: S.name,
    vote: S.mode == 'client' && S.phase == 2 ? S.setup.voteNo : undefined, time: Date.now()}));

function joinSession() {
    if (!S.joinCode || !S.name) return;
    saveMember();
    net.join({code: S.joinCode, name: S.name, token: TOKEN});
}

/* Actions, found by data-action */

function start(mode, join = true) {
    if (mode != 'client') S.voteKey = VOTE_KEY + Date.now();
    localStorage.setItem(NAME_KEY, S.name);
    Object.assign(S, {mode: mode, phase: 1});
    if (mode == 'client') {
        go('connect');
        findElections();
        if (join) joinSession();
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
    rejoin: d => { S.joinCode = load(d.id).code; start('client'); },
    async restore(d) {
        if (await runElsewhere(d.id)) return confirmDialog(ELSEWHERE + 'v této volbě pokračovat zde.', 'Rozumím', '');
        return restoreVote(d.id);
    },
    async deleteSaved(d) {
        if (await runElsewhere(d.id)) return confirmDialog(ELSEWHERE + 'tuto volbu smazat.', 'Rozumím', '');
        const v = load(d.id);
        if (await confirmDialog(fill('Opravdu smazat rozdělanou volbu „{name}“ z {date}? Nedá se to vrátit.', {name: v.setup.voteNo, date: formatTime(v.time)}), 'Smazat volbu'))
            localStorage.removeItem(d.id);
    },
    async deleteMember(d) {
        const m = load(d.id);
        if (await confirmDialog(fill('Opravdu smazat volbu {code} z {date}? Smaže se jen z tohoto prohlížeče.', {code: m.code, date: formatTime(m.time)}), 'Smazat volbu'))
            localStorage.removeItem(d.id);
    },
    joinSession: joinSession,
    rename() {
        localStorage.setItem(NAME_KEY, S.name);
        saveMember();
        net.toServer({command: 'hand_shake', name: S.name, token: TOKEN});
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
    printBallots() {
        printPage('Lístky — ' + voteTitle(), printBallots(setupData(), 'Volba: ' + S.setup.voteNo));
        S.ballots_printed = true;
    },
    // The election stays saved, to be continued or deleted on the start screen.
    toStart() {
        saveVote();
        net.stop();
        Object.assign(S, {mode: null, phase: 0, room: null, clients: [], setup: newSetup()});
        go('start');
        return true;
    },
    // The start screen then offers to come back, possibly under another name.
    async leave() {
        if (S.screen != 'connect' && !S.late && !await confirmDialog('Opravdu odejít z této volby? Můžete se znovu vrátit, ale udělejte to předtím, než předseda zahájí sčítání hlasů.', 'Odejít', 'Zůstat')) return;
        net.stop();
        Object.assign(S, {mode: null, phase: 0, status: null, joinCode: ''});
        go('start');
        return true;
    },
    async cancelVote() {
        if (!await confirmDialog('Vrátit se k nastavení volby? Zadané lístky se po novém zahájení vrátí, pokud nezměníte '
                + 'počet kandidátů a připojí se stejní členové komise. Jinak se zahodí.', 'Vrátit se k nastavení', 'Pokračovat v zadávání')) return;
        for (const c of S.clients) net.toClient(c.sid, {command: 'cancel'});
        for (const p of S.groups.flat()) p.typist = S.clients.find(c => c.sid == p.client)?.name;
        Object.assign(S, {kept: S.groups, groups: [], mandates: [], report: '', phase: 1});
        go('setup');
    },
    // Found problems are first shown on the page; pressing again asks about them.
    async close() {
        const w = closeWarnings().join(' ');
        if (w && S.warned != w) return void (S.warned = w);
        if (await confirmDialog((w ? w + ' ' : '') + 'Opravdu uzavřít sčítání a spočítat výsledek?',
                                'Uzavřít sčítání', 'Pokračovat v zadávání'))
            closeCounting();
    },
    exportProtocol() {
        // Folds print open.
        printPage('Protokol — ' + voteTitle(), '<div class="stv-report">' + S.report.replace(/<details(?! open)/g, '<details open') + '</div>');
        S.protocol_printed = true;
    },
    exportCase() {
        saveFile('Volba_' + S.setup.voteNo + '.json', caseJson());
    },
    // The same as text in a PDF for the minutes; copied out of it, it is the file again.
    exportCasePdf() {
        printPage('Data volby — ' + voteTitle(), '<div class="json"><h1>' + esc(voteTitle()) + ' — data volby (JSON)</h1><pre>' +
            esc(denseJson(JSON.parse(caseJson()))) + '</pre></div>');
    },
    exportOstv() {
        const title = 'Volba_' + S.setup.voteNo;
        saveFile(title + '.blt', STVDataFormats.bltFromGroups(title, setupData(), S.groups.map(g => ({piles: g.map(pileData)}))));
    },
    newVote: newVote,
    refreshReports() {
        reload(['data', 'stv_czech_greens', 'charts', 'report']).then(() => { countReport(); render(); });
    },
    async backToCounting() {
        if (!await confirmDialog('Vrátit se ke sčítání? Výsledek i protokol se zahodí a spočítají se znovu, až sčítání opět uzavřete.',
                                 'Vrátit se ke sčítání', 'Zůstat u výsledku')) return;
        Object.assign(S, {phase: 2, report: '', mandates: [], protocol_printed: false});
        go('running');
    },
    // typing
    async clearPile() {
        if (!await confirmDialog('Opravdu vyprázdnit hromádku?', 'Vyprázdnit hromádku')) return;
        const p = currentPile();
        p.ballots = [];
        ensureTrailing(p);
        announce(p);
        render();
    },
    // Clicks fill the last ballot; a name it already has starts the next one.
    // A click gives the name the next number in the highlighted ballot, or takes its
    // number away, the higher ones moving down. A new ballot comes only with "+".
    vote: d => {
        const p = currentPile(), b = p.ballots[column()], ci = +d.c, x = parseInt(b.entries[ci]);
        if (b.invalid || b.empty) return;
        if (x > 0) b.entries = b.entries.map((v, j) => j == ci ? '' : parseInt(v) > x ? String(parseInt(v) - 1) : v);
        else b.entries[ci] = String(Math.max(0, ...b.entries.map(v => parseInt(v) || 0)) + 1);
        announce(p);
    },
    addBallot: () => { ensureTrailing(currentPile()); toLastColumn(); },
    middle() {
        const d = document.getElementById('middle');
        d.returnValue = '';
        document.activeElement.blur(); // coming back on close, it would move the highlight
        d.showModal();
    },
    // A ballot missing or extra in the middle, by its number within the pile.
    removeAt() {
        const p = currentPile();
        p.ballots.splice(atIndex(), 1);
        if (!p.ballots.length) p.ballots.push(blankBallot());
        highlight(null);
        announce(p);
    },
    insertAt() {
        const p = currentPile(), i = atIndex() + 1;
        p.ballots.splice(i, 0, blankBallot());
        highlight(i);
        announce(p);
    },
    removeBallot() {
        const p = currentPile();
        p.ballots.pop();
        if (!p.ballots.length) p.ballots.push(blankBallot());
        toLastColumn();
        announce(p);
    },
    importPile: () => chooseFile('.json', text => {
        const p = currentPile();
        p.ballots = p.ballots.filter(isReal).concat(ballotsOf(JSON.parse(text), S.setup.candidates.length));
        ensureTrailing(p);
        announce(p);
        render();
    }),
    exportBallots() {
        const p = currentPile();
        saveFile(voteTitle() + ' — ' + desc(p) + '.json', JSON.stringify({candidates: S.setup.candidates.map(c => c.name),
            ballots: p.ballots.filter(isReal).map(ballotKey)}, null, '  '));
    },
    exportPile() {
        const setup = setupData(), piles = typingPiles().map(pileData);
        saveFile(voteTitle() + ' — ' + S.name + '.html', htmlFile(voteTitle(),
            '<h1>' + esc(voteTitle()) + '</h1><p><em>' + formatTime(Date.now()) + '</em></p><p>Kandidáti:</p><ol>' +
            setup.candidates.map(c => '<li>' + esc(c.name) + '</li>').join('') + '</ol><p>Data vyplnil ' + esc(S.name) + '</p>' +
            STVDataPileGroup.reportGroups(setup, piles.map(p => ({piles: [p]})), false)));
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
    if (el.dataset.pile !== undefined) { S.current = +el.value; highlight(null); return render(); }
    const path = el.dataset.bind, b = /^ballot\.(\d+)\.(invalid|empty)$/.exec(path || '');
    if (b) {
        const p = currentPile(), ballot = p.ballots[b[1]];
        ballot[b[2]] = el.checked;
        if (el.checked) ballot[b[2] == 'invalid' ? 'empty' : 'invalid'] = false;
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
    const p = currentPile(), b = p.ballots[el.dataset.b];
    b.entries[el.dataset.c] = el.value.trim();
    announce(p);
    const st = ballotStatus(b), cell = document.querySelector(`[data-status="${el.dataset.b}"]`);
    cell.textContent = st.text;
    cell.title = st.title;
    cell.className = 'status ' + st.cls;
}

// In the setup, up and down move between the rows of a card (a select keeps
// them for its values), left and right along a row, out of a text at its edge.
const ROWS = '.crow, .field, .constraint';
document.addEventListener('keydown', e => {
    const el = e.target, row = el.closest?.(ROWS), k = e.key;
    if (!row || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const fields = r => [...r.querySelectorAll('input, select')], i = fields(row).indexOf(el);
    const text = el.type == 'text', start = !text || el.selectionEnd == 0, end = !text || el.selectionStart == el.value.length;
    let to;
    if ((k == 'ArrowUp' || k == 'ArrowDown') && el.tagName != 'SELECT') {
        const rows = [...row.closest('.card').querySelectorAll(ROWS)].filter(r => fields(r).length);
        const r = rows[rows.indexOf(row) + (k == 'ArrowUp' ? -1 : 1)];
        to = r && fields(r)[Math.min(i, fields(r).length - 1)];
    } else if (k == 'ArrowLeft' && start) to = fields(row)[i - 1];
    else if (k == 'ArrowRight' && end) to = fields(row)[i + 1];
    if (to) { e.preventDefault(); to.focus(); }
});

// The dialog's buttons name the action: removeAt or insertAt.
document.getElementById('middle').addEventListener('close', e => {
    const a = e.target.returnValue;
    if (a) actions[a]();
    render();
});

// The ballot clicks go to (null: the last one), also prefilled as the one in the middle.
function highlight(i) {
    S.col = i;
    S.at = String(column() + 1);
}

// The ballot numbered in the field for one in the middle, or -1.
const atIndex = () => {
    const n = +S.at, p = currentPile();
    return Number.isInteger(n) && n >= 1 && n <= p.ballots.length ? n - 1 : -1;
};

// The ballot the clicks on names go to.
const column = () => Math.min(S.col ?? Infinity, currentPile().ballots.length - 1);
// Folding keeps the clicked summary where it was on the screen, before anything is painted.
// Where the page would get too short for that, space below it makes room; it goes once out of sight.
function fold(d, open) {
    const s = d.firstElementChild, top = s.getBoundingClientRect().top, pad = document.getElementById('scrollpad');
    d.open = open;
    const dy = s.getBoundingClientRect().top - top, room = document.documentElement.scrollHeight - innerHeight - scrollY;
    if (dy > room) pad.style.height = pad.offsetHeight + dy - room + 'px';
    scrollBy(0, dy);
}
// A summary folds; so does the line along an open fold.
document.addEventListener('click', e => {
    const s = e.target.closest('summary'), d = e.target;
    if (s && s.parentNode.tagName == 'DETAILS') e.preventDefault(), fold(s.parentNode, !s.parentNode.open);
    else if (d.tagName == 'DETAILS' && d.open && !d.matches('.cycle, .group') && e.clientX - d.getBoundingClientRect().left < 16) fold(d, false);
});
addEventListener('scroll', () => {
    const pad = document.getElementById('scrollpad'), below = document.documentElement.scrollHeight - innerHeight - scrollY;
    if (pad.offsetHeight && below > 0) pad.style.height = Math.max(0, pad.offsetHeight - below) + 'px';
});
const barHeight = () => document.documentElement.style.setProperty('--bar', document.querySelector('.topbar').offsetHeight + 'px');
addEventListener('resize', barHeight);
barHeight();

document.addEventListener('focusin', e => {
    const b = e.target.closest?.('table.typing td')?.querySelector('[data-b]')?.dataset.b
        ?? /^ballot\.(\d+)\./.exec(e.target.dataset?.bind || '')?.[1];
    if (b === undefined || +b == column()) return;
    highlight(+b);
    render();
});

// The newest ballot comes into view and takes the clicks.
const toLastColumn = () => (highlight(null), document.activeElement.closest('table.typing td') && document.activeElement.blur(), requestAnimationFrame(() => {
    const w = document.querySelector('.typing-wrap');
    w.scrollLeft = w.scrollWidth;
}));

// Typing on a keyboard: "+" "," add a ballot, "-" "." delete the last one,
// space gives the next preference, arrows move as in a table.
document.addEventListener('keydown', e => {
    const el = e.target, td = el.closest?.('table.typing td');
    if (!td || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key, tr = td.parentElement, col = [...tr.children].indexOf(td);
    let to;
    if (k == '+' || k == ',' || k == '-' || k == '.') {
        actions[k == '+' || k == ',' ? 'addBallot' : 'removeBallot']();
        render();
        to = () => document.querySelector(`input[data-b="${currentPile().ballots.length - 1}"]`);
    } else if (k == ' ' && el.dataset.entry !== undefined) {
        if (el.readOnly) return e.preventDefault();
        const b = currentPile().ballots[el.dataset.b];
        if (el.value === '') el.value = Math.max(0, ...b.entries.map(e => parseInt(e) || 0)) + 1;
        typeEntry(el);
    } else if (k == 'ArrowLeft' || k == 'ArrowRight') {
        to = () => (k == 'ArrowLeft' ? td.previousElementSibling : td.nextElementSibling)?.querySelector('input');
    } else if (k == 'ArrowUp' || k == 'ArrowDown') {
        to = () => {
            let row = tr;
            do row = k == 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
            while (row && !row.children[col]?.querySelector('input:not(:disabled)'));
            return row?.children[col].querySelector('input');
        };
    } else return;
    e.preventDefault();
    to?.()?.focus();
});

/* Rendering */

function go(screen) {
    // Browser Back from the other screens goes through the popstate handler.
    if (screen != 'start' && !history.state) history.pushState('app', '');
    if (screen == 'start' && history.state) history.back();
    S.screen = screen;
    render();
    window.scrollTo(0, 0);
}

// Fills in the page for the current screen; index.html says how.
function render() {
    // Keep the focus and caret in a generated field that gets replaced.
    const a = document.activeElement, key = a && a.dataset && a.dataset.key;
    const sel = key && a.setSelectionRange && a.type == 'text' ? [a.selectionStart, a.selectionEnd] : null;
    const app = document.body;
    const slot = app.querySelector(`[data-screen="${S.screen}"] .panel-slot`);
    if (slot && S.mode == 'server') slot.append(document.getElementById('panel'));
    // In document order, so a parent is decided before its children.
    for (const el of app.querySelectorAll('[data-screen], [data-if]')) {
        if (el.dataset.screen && el.dataset.screen != S.screen) el.hidden = true;
        else if (!el.parentElement.closest('[hidden]')) el.hidden = !!el.dataset.if && !is(el.dataset.if);
    }
    const shown = selector => [...app.querySelectorAll(selector)].filter(el => !el.closest('[hidden]'));
    for (const el of shown('[data-list]')) {
        const html = lists[el.dataset.list]();
        if (el.listed !== html) el.innerHTML = el.listed = html;
    }
    for (const el of shown('[data-text]')) {
        const t = String(text[el.dataset.text]() ?? '');
        if (el.textContent != t) el.textContent = t;
    }
    for (const el of shown('[data-href]')) el.href = text[el.dataset.href]();
    for (const el of shown('[data-disabled]')) el.disabled = is(el.dataset.disabled);
    for (const el of shown('[data-class]'))
        for (const [cls, name] of el.dataset.class.split(' ').map(c => c.split(':'))) el.classList.toggle(cls, is(name));
    for (const el of shown('[data-bind]:not([data-list])')) {
        const v = el.dataset.bind.split('.').reduce((o, k) => o?.[k], S);
        if (v === undefined) continue;
        if (el.type == 'checkbox') el.checked = v;
        else if (el.value != v) el.value = v;
    }
    if (key) {
        const n = document.querySelector(`[data-key="${key}"]`);
        if (n && n != a) {
            n.focus();
            if (sel) n.setSelectionRange(...sel);
        }
    }
}

// <help-tip>text</help-tip> becomes a "?" showing the text in a popup,
// which works on phones too, and as a tooltip.
let tips = 0;
customElements.define('help-tip', class extends HTMLElement {
    connectedCallback() {
        if (this.box) return; // moved with the chair's panel
        const box = this.box = document.createElement('div'), button = document.createElement('button');
        box.id = 'tip' + ++tips;
        box.popover = 'auto';
        box.className = 'tipbox';
        box.append(...this.childNodes);
        const paras = box.querySelectorAll('p');
        button.type = 'button';
        button.className = 'tip';
        button.textContent = '?';
        button.ariaLabel = 'Nápověda';
        button.title = [...(paras.length ? paras : [box])].map(p => p.textContent.trim().replace(/\s+/g, ' ')).join('\n\n');
        button.setAttribute('popovertarget', box.id);
        this.append(button, box);
    }
});
const tip = text => `<help-tip>${text.split('\n\n').map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</help-tip>`;

const btn = (action, text, attrs = '', cls = '') =>
    `<button class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;

const STATUS = {searching: 'Hledám volbu…', connected: 'Volba nalezena, čekám na předsedu komise, až spustí volbu.',
                not_found: 'Volba zatím nebyla nalezena, zkouším to znovu…', too_many: 'Příliš mnoho pokusů, chvíli počkám…',
                reconnecting: 'Spojení se přerušilo, připojuji se znovu…'};

// data-if, data-disabled and data-class: name or !name
const is = name => name[0] == '!' ? !when[name.slice(1)]() : !!when[name]();
const when = {
    tabs: () => S.mode == 'standalone' && S.phase == 2,
    onRunning: () => S.screen == 'running',
    onTyping: () => S.screen == 'typing',
    noName: () => !S.name,
    // Until every candidate has a name other than the default A, B, … or a number.
    noNames: () => !S.setup.candidates.length || S.setup.candidates.some(c => /^([A-Z]|\d+)?$/.test(c.name)),
    canChair: () => S.canChair,
    notLocalhost: () => S.notLocalhost,
    found: () => S.found?.length,
    cannotJoin: () => !S.name || !S.joinCode,
    member: () => S.mode == 'client',
    lostConnection: () => S.status && S.status != 'connected',
    late: () => S.late,
    chairAway: () => S.chairAway,
    waiting: () => S.phase != 2 || !currentPile(),
    differs: () => currentPile()?.diff,
    pileLag: () => currentPile()?.lag,
    badAt: () => !(atIndex() >= 0),
    server: () => S.mode == 'server',
    standalone: () => S.mode == 'standalone',
    room: () => S.room,
    roomPort: () => S.room?.port,
    noCandidates: () => !S.setup.candidates.length,
    posHint: () => ordered() && S.setup.candidates.length,
    shuffled: () => S.setup.shuffled,
    cannotShuffle: () => S.setup.shuffled || !S.setup.candidates.length,
    launchProblem: () => launchProblem(),
    startWarning: () => S.mode == 'server' && S.clients.length >= 2,
    ballotsPrinted: () => S.ballots_printed,
    warned: () => S.warned && closeWarnings().length,
    emptyPile: () => S.groups.some(g => g.every(p => !p.ballots.some(isReal))),
    allGreen: () => S.groups.length && S.groups.every(g => groupStatus(g).status == 'ok'),
    blocked: () => is('allGreen') && closeBlocks().length,
    canClose: () => is('allGreen') && !closeBlocks().length,
    protocolPrinted: () => S.protocol_printed,
};

// data-text and data-href
const text = {
    status: () => STATUS[S.status],
    joinCode: () => S.joinCode,
    voteTitle: () => voteTitle(),
    launchProblem: () => launchProblem(),
    roomCode: () => S.room.code,
    roomLink: () => S.room.link,
    launchLabel: () => keptFits() ? 'Pokračovat ve sčítání' : 'Zahájit sčítání',
    closeWarnings: () => closeWarnings().join(' ') + ' Uzavřít sčítání přesto můžete dalším stisknutím tlačítka.',
    closeBlocks: () => closeBlocks().join(' '),
    emptyPiles: () => S.groups.filter(g => g.every(p => !p.ballots.some(isReal))).map(([p]) => fill(
        'Hromádka {name} je prázdná. Pokud k ní nejsou žádné lístky, vraťte se k nastavení volby a člena komise odeberte; lístky ostatních zůstanou.',
        {name: p.name})).join(' '),
    pileDiff: () => currentPile().diff,
    pileLag: () => currentPile().lag,
    pileLetter: () => currentPile() ? pileLetter(currentPile()) : '',
    localhost: () => `http://localhost:${location.port}/`,
    roomPort: () => S.room.port,
    copyLabel: () => S.linkCopied ? 'Zkopírováno' : 'Zkopíruj odkaz',
    topinfo: () => S.phase && S.mode != 'client' && S.screen != 'start' ? 'Označení volby: ' + S.setup.voteNo : '',
};

// data-list: generated HTML. Fields get their values from data-bind, so the
// HTML stays the same while typing and the fields are not replaced.
const lists = {
    saved: () => [...saved(VOTE_KEY), ...saved(MEMBER_KEY)].sort((a, b) => b[1].time - a[1].time).map(([k, v]) => {
        const label = k.startsWith(MEMBER_KEY)
            ? fill(v.vote ? 'Pokračovat v rozdělané volbě „{vote}“ s kódem „{code}“ jako člen komise „{name}“'
                : 'Pokračovat ve volbě s kódem „{code}“ jako člen komise „{name}“', {vote: esc(v.vote), code: esc(v.code), name: esc(S.name)})
            : fill(v.mode == 'server' ? 'Pokračovat v rozdělané volbě „{name}“ s kódem „{code}“ jako předseda komise ({date})'
                : 'Pokračovat v rozdělané jednoduché volbě „{name}“ ({date})', {name: esc(v.setup.voteNo), code: esc(v.room?.code), date: formatTime(v.time)});
        const member = k.startsWith(MEMBER_KEY), id = `data-id="${esc(k)}"`;
        return `<div class="saved">${btn(member ? 'rejoin' : 'restore', label, id + (member && !S.name ? ' disabled' : ''), 'primary')}` +
            `${btn(member ? 'deleteMember' : 'deleteSaved', 'Smazat tuto volbu', id, 'secondary')}</div>`;
    }).join(''),
    found: () => '<option value="">Vyberte volbu…</option>' +
        S.found.map(c => `<option ${c == normCode(S.joinCode) ? 'selected' : ''}>${esc(c)}</option>`).join(''),

    members: () => S.clients.map(c => `<li>${esc(c.name)}${S.phase >= 2 && !hasPiles(c) ? ' <span class="muted">(bez hromádky)</span>' : ''}
        ${S.phase == 1 ? `<button class="icon" title="Odpojit" data-action="disconnect" data-sid="${esc(c.sid)}">×</button>` : ''}</li>`).join('')
        || '<li class="muted">zatím nikdo</li>',

    constraints: () => S.setup.gconstraints.map((c, i) => {
        const box = k => `<input type="text" inputmode="numeric" pattern="[0-9]*" class="tiny" data-bind="setup.gconstraints.${i}.${k}" data-key="setup.gconstraints.${i}.${k}">`;
        return `<p class="constraint">Na ${box('from')}. až ${box('to')}. pozici je nejvyšší možný počet mužů ${box('mmax')} a žen ${box('fmax')}.</p>`;
    }).join(''),

    positionNumbers: () => {
        const om = ordered(), c = S.setup.candidates[0];
        return om && c ? c.positions.map((x, i) => `<span title="${positionTitle(i, om)}">${i < om ? i + 1 : 'Ost.'}</span>`).join('') : '';
    },

    candidates: () => S.setup.candidates.map((c, i) => `<div class="crow">
        <input type="text" data-bind="setup.candidates.${i}.name" data-key="setup.candidates.${i}.name" aria-label="Jméno kandidáta" required>
        ${usesGender() ? `<select data-bind="setup.candidates.${i}.gender" data-key="setup.candidates.${i}.gender" aria-label="Pohlaví" required>
            <option value="">–</option><option value="F">Žena</option><option value="M">Muž</option></select>` : '<span></span>'}
        <span class="pos">${c.positions.map((a, j) => `<input type="checkbox" title="${positionTitle(j, ordered())}" data-bind="setup.candidates.${i}.positions.${j}">`).join('')}</span>
    </div>`).join(''),

    progress: () => {
        const share = Math.max(1, (parseInt(S.setup.ballotCount) || 1) / Math.max(1, S.groups.length));
        const bar = p => {
            const n = progress(p);
            return `<div class="bar" title="${fill(plural(n, 'V hromádce byl spočten {n} hlas', 'V hromádce byly spočteny {n} hlasy', 'V hromádce bylo spočteno {n} hlasů'), {n: n})}">
                <progress value="${Math.min(n, share)}" max="${share}"></progress>${n}</div>`;
        };
        return S.groups.map((g, i) => {
            const st = groupStatus(g);
            return `<tr><td>${esc(g[0].name)}</td><td>${bar(g[0])}</td><td>${bar(g[1])}</td>
                <td><span class="dot ${st.status}" title="${esc(st.title)}"></span></td></tr>`
                + (st.diff || st.lag ? `<tr class="diff"><td colspan="4">${st.lag ? `<span class="muted">${esc(st.lag)}</span> ` : ''}${esc(st.diff)}</td></tr>` : '');
        }).join('');
    },


    report: () => S.report,

    piles: () => typingPiles().map((q, i) => `<option value="${i}" ${i == S.current ? 'selected' : ''}>${esc(q.note ? 'Kontrola: ' + q.name : q.name)}</option>`).join(''),

    ballots: () => {
        const p = currentPile(), cur = i => i == column() ? 'cur' : '';
        const row = (label, help, cells) => `<tr><th>${label} ${tip(help)}</th>${cells}</tr>`;
        const check = (k, title) => p.ballots.map((b, i) => `<td title="${title}" class="${cur(i)}">
            <input type="checkbox" tabindex="${i + 1}" data-key="${k}${i}" data-bind="ballot.${i}.${k}" ${b[k] ? 'checked' : ''}></td>`).join('');
        return `<tr><th>Číslo hlasu</th>${p.ballots.map((b, i) => `<td class="num ${b.highlighted ? 'hl' : ''} ${cur(i)}">${pileLetter(p)}${i + 1}</td>`).join('')}</tr>`
            + row('Status', 'Tento řádek vám řekne, pokud jste zadali hlas špatně.\n\nOK — hlas je v pořádku.\nD: X — pořadí X jste zadali dvakrát.\nCh: X — pořadí X chybí, pořadí musí být nepřerušovaná řada od jedničky.', p.ballots.map((b, i) => {
                const st = ballotStatus(b);
                return `<td class="status ${st.cls}" data-status="${i}" title="${esc(st.title)}">${st.text}</td>`;
            }).join(''))
            + row('Neplatný hlas', 'Zaškrtněte, pokud se jedná o neplatný hlas', check('invalid', 'Zaškrtněte, pokud se jedná o neplatný hlas'))
            + row('Prázdný hlas', 'Zaškrtněte, pokud se jedná o prázdný hlas', check('empty', 'Zaškrtněte, pokud se jedná o prázdný hlas'))
            + S.setup.candidates.map((c, ci) => `<tr><th><button class="cand" data-action="vote" data-c="${ci}" title="${esc(c.name)}">${esc(c.name)}</button></th>
                ${p.ballots.map((b, bi) => {
                    const off = b.invalid || b.empty;
                    return `<td title="${esc(c.name)}" class="${off ? 'off' : ''} ${cur(bi)}"><input type="text" inputmode="numeric" class="pref" tabindex="${bi + 1}"
                        data-entry data-b="${bi}" data-c="${ci}" data-key="e${bi}.${ci}" value="${esc(b.entries[ci])}" ${off ? 'readonly' : ''}></td>`;
                }).join('')}</tr>`).join('')
            + `<tr><th><span class="plus-minus"><button class="plus" data-action="addBallot" title="Přidat lístek" ${isReal(p.ballots.at(-1)) ? '' : 'disabled'}>+</button><button
                class="plus minus" data-action="removeBallot" title="Smazat poslední lístek" ${p.ballots.length > 1 || isReal(p.ballots[0]) ? '' : 'disabled'}>−</button></span>
                <small>Klikání na jména kandidátů vyplní jejich pořadí ve zvýrazněném lístku, klik na jméno s pořadím ho odebere. „+“ přidá lístek (vždy jen jeden), „−“ smaže poslední lístek.</small></th></tr>`;
    },
};

/* Start */

setInterval(saveVote, 2000);
// Save at once when the page is hidden or left, and ask before leaving an open election.
document.addEventListener('visibilitychange', () => { if (document.hidden) saveVote(); });
// The chair keeps all a member sent and gives it back on rejoining; only a change
// not yet sent, or one stuck by a lost connection, would be lost.
addEventListener('beforeunload', e => {
    if (S.mode == 'client' && S.piles.length && (is('lostConnection') || Object.keys(announceTimers).length)) e.preventDefault();
});
// Back asks before leaving the setup or the waiting room, and is ignored while counting.
addEventListener('popstate', async () => {
    const out = S.screen != 'start' && S.phase == 1 && (S.mode == 'client' ? 'leave' : 'toStart');
    if (S.screen != 'start' && !(out && await actions[out]())) history.pushState('app', '');
});
fetch('chair').then(r => { S.canChair = r.ok; S.notLocalhost = r.status == 421; if (S.screen == 'start') render(); });
const member = params.get('join') && load(memberKey(params.get('join')));
if (member && !params.get('name')) {
    S.name = member.name;
    params.set('name', member.name);
}
render();
// The members' link: join at once if the name is known, else ask for it.
if (params.get('join')) start('client', !!params.get('name'));
