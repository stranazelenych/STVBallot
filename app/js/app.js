/*
 * Licensed to Václav Novák under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership. ElasticSearch licenses this
 * file to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *    http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
var App = Em.Application.create();
var VOTE_KEY = 'stvballot-vote', MEMBER_KEY = 'stvballot-member', NAME_KEY = 'stvballot-name';
// Saved data is kept for a week.
[VOTE_KEY, MEMBER_KEY].forEach(function(k) {
    var v = JSON.parse(localStorage.getItem(k) || 'null');
    if (v && !(Date.now() - v.time < 7 * 24 * 3600 * 1000)) localStorage.removeItem(k);
});
var params = new URLSearchParams(window.parent.location.search);
var stv = new STV();

/*   MODELS  */
Candidates = Em.ArrayProxy.extend({});

Candidate = Em.Object.extend({
    name: null,
    gender: null,
    index: null,
    acceptable_positions: null, // ArrayProxy of Objects with boolean flag
    toString: function () {
        return this.index + " ~ " + this.name + " (" + this.gender + ")";
    },
    init: function() {
        this.set('acceptable_positions', Em.ArrayProxy.create({content: []}));
    },
    setOrderedMandates: function(om) {
        var a = this.get('acceptable_positions');
        a.clear();
        if (om > 0) {
            for (var i = 0; i <= om; i++) {
                a.pushObject(Ember.Object.create({"accepted": true, title: position_title(i, om)}));
            }
        }
    },
});

GConstraints = Em.ArrayProxy.extend({
    autoAdd: function() {
        var cCount = this.content.length;
        var lastC = this.objectAt(cCount - 1);
        var filled = function(v) { return v != null && v !== ''; }; // 0 is a valid maximum
        if (lastC != null && filled(lastC.from) && filled(lastC.to) && filled(lastC.mmax) && filled(lastC.fmax)) {
            this.pushObject(GConstraint.create({}));
        }
    }.observes('@each.from', '@each.to', '@each.mmax', '@each.fmax'),
});

GConstraint = Em.Object.extend({
    from: null,
    to: null,
    mmax: null,
    fmax: null,
    toString: function () {
        return this.from + "-" + this.to + ": " + this.mmax + "/" + this.fmax;
    },
});

BEntry = Em.Object.extend({
    order: "",
});

BEntries = Em.ArrayProxy.extend({});

Ballots = Em.ArrayProxy.extend({});

Ballot = Em.Object.extend({
    invalid: null,
    empty: null,
    entries: null,
    touched: null,
    highlighted: null,
    index: null, // no builtin #each_with_index in handlebars
    init: function() {
        this._super();
        var candidates = App.router.get('voteSetupController').get('candidates');
        if (!this.get('entries')) this.set('entries', BEntries.create({content: candidates.map(function(candidate) {
            return BEntry.create();
        })}));
    },
    index_1: function() {
        return 1 + this.get('index');
    }.property('index'),
    errorMessage: function() {
        return stv.validate(STVDataBallot.fromGUI(this));
    }.property('empty', 'invalid', 'entries.@each.order'),
    // Short enough for the column; the tooltip explains it.
    status: function() {
        var m = this.get('errorMessage'), n;
        if (!this.get('touched') && !this.get('invalid') && !this.get('empty')) return {text: '', cls: '', title: ''};
        if (m == 'ok') return {text: 'OK', cls: 'status_ok', title: '_status_ok_tip'.loc()};
        if ((n = /^Chybí (\d+)/.exec(m))) {
            var x = +n[1];
            var after = Math.min.apply(null, this.get('entries').mapProperty('order').map(Number).filter(function(o) { return o > x; }));
            return {text: 'Ch: ' + x, cls: 'status_bad',
                    title: fill((x == 1 ? '_status_first_tip' : '_status_missing_tip').loc(), {x: x, before: x - 1, after: after})};
        }
        if ((n = /(\d+)$/.exec(m))) return {text: 'D: ' + n[1], cls: 'status_bad', title: fill('_status_dup_tip'.loc(), {x: n[1]})};
        return {text: '', cls: '', title: ''};
    }.property('errorMessage', 'touched'),
    numberTitle: function() {
        return fill('_Ballot number_tip'.loc(), {n: this.get('index') + 1});
    }.property('index'),
    checkNumbers: function() {
        this.set('touched', !this.get('entries').everyProperty('order', ''));
    }.observes('entries.@each.order'),
    // The pile only notices added ballots, so tell the chair about edits too.
    announceEdit: function() {
        if (App.router.get('applicationController').get('appMode') != 'client') return;
        clearTimeout(window.announce_timer);
        window.announce_timer = setTimeout(function() {
            var p = App.router.get('typingController').get('currentPile');
            if (p) send_command('to_server', {command: "pile_change", data: {pile: STVDataPile.fromGUI(p)}});
        }, 300);
    }.observes('entries.@each.order', 'invalid', 'empty'),
    addVoteAt: function (i) {
        var maxOrder = this.get('entries').reduce(function(p,e){
            return e.get('order') > p ? e.get('order') : p;
        },0);
        this.get('entries').objectAt(i).set('order', parseInt(maxOrder) + 1);
    },
});

Pile = Em.Object.extend({
    name: null,
    note: "", // "crosscheck"
    ballots: null,
    pileClosed: false,
    client: null,
    pileOpened: function () {
        return !this.get('pileClosed');
    }.property('pileClosed'),
    progress: function () {
        return this.get('ballots').content.length - 1;
    }.property('ballots', 'ballots.@each'),
    progressTitle: function () {
        var n = this.get('progress');
        return fill((n == 1 ? '_counted one' : n >= 2 && n <= 4 ? '_counted few' : '_counted many').loc(), {n: n});
    }.property('progress'),
    progressstyle: function () {
        var ccount = App.router.get('applicationController').get('clients').content.length || 1;
        var total = App.router.get('voteSetupController').get('ballotCount');
        var ret = this.get('pileClosed') ? "background: #DDD;" : "";
        ret += "width: " + Math.min(100, Math.round((this.get('ballots').content.length - 1) / (total / ccount) * 100)) + "%;";
        return ret;
    }.property('ballots', 'ballots.@each', 'pileClosed'),
    announceProgress: function() {
        if (App.router.get('applicationController').get('appMode') == 'client') {
            console.log("Change detected", this, this.get('ballots'));
            send_command('to_server', {command: "pile_change", data: {pile: STVDataPile.fromGUI(this)}});
        }
    }.observes('ballots', 'ballots.@each', 'pileClosed', 'client'),
    desc: function () {
        return this.get('name') + " " + this.get('note');
    }.property('name', 'note'),
    init: function() {
        this._super();
        if (!this.get('ballots')) this.set('ballots', Ballots.create({content: []}));
    },
    addBallot: function() {
        var bCount = this.get('ballots').content.length;
        this.get('ballots').pushObject(Ballot.create({index: bCount}));
    },
    newBallotsCreator: function() {
        var bCount = this.get('ballots').content.length;
        if (bCount > 0) {
            var lastB = this.get('ballots').objectAt(bCount - 1);
            if (lastB.invalid || lastB.empty || lastB.touched) {
                this.addBallot();
            }
        }
        else {
            this.addBallot();
        }
    }.observes('ballots', 'ballots.@each.touched', 'ballots.@each.invalid', 'ballots.@each.empty'),
    lastIncompleteBallot: function () {
        var bCount = this.get('ballots').content.length;
        if (bCount == 1) {
            return this.get('ballots').objectAt(bCount - 1);
        }
        var lastFilled = this.get('ballots').objectAt(bCount - 2);
        if (lastFilled.get('entries').someProperty('order', '') && !lastFilled.get('empty') && !lastFilled.get('invalid')) {
            return lastFilled;
        }
        else    {
            return this.get('ballots').objectAt(bCount - 1);
        }
    },
});

PileGroup = Em.ArrayProxy.extend({
    ready: function() {
        return this.every(function(item) {return item.get('pileClosed')}) &&
        stv.crosscheck(STVDataPileGroup.fromGUI(this)).status == 'ok';
    }.property('content.@each.pileClosed'),
    toString: function() {
        if (this.content.objectAt(0)) return this.content.objectAt(0).get('name');
        return "empty pileGroup";
    },
    crosscheckstatus: function() {
        if (this.every(function(item) {return !item.get('pileClosed')})) {
            return {status: "open", message: "_Open".loc()};
        }
        else if (this.every(function(item) {return item.get('pileClosed')})) {
            return stv.crosscheck(STVDataPileGroup.fromGUI(this));
        }
        else {
            return {status: "partial", message: "_Partial".loc()};
        }
    }.property('content.@each.pileClosed'),
    statusTitle: function() {
        var s = this.get('crosscheckstatus');
        if (s.status == 'ok') return '_Piles same'.loc();
        if (s.status == 'error') return fill('_Piles differ'.loc(), {n: s.positions.length});
        return s.message;
    }.property('crosscheckstatus'),
    statusimg: function() {
        var s = this.get('crosscheckstatus');
        switch (s.status) {
            case "open":
                return "img/gray.png";
            case "partial":
                return "img/yellow.png";
            case "ok":
                return "img/green.png";
            case "error":
                return "img/red.png";
        }
    }.property('crosscheckstatus'),
    openPiles: function() {
        return false; // TODO
        if (App.router.get('applicationController').get('appState') != 2 || this.every(function(item) {return !item.get('pileClosed')})) {
            return "disabled";
        }
        else {
            return false;
        }
    }.property('content.@each.pileClosed')
});

PileGroups = Em.ArrayProxy.extend({});

Tab = Em.Object.extend({
    currentStateBinding: 'App.router.currentState.name',
    appModeBinding: 'App.router.applicationController.appMode',
    desc: null,
    tabAction: null,
    currentClass: function() {
        if (this.get('appMode') == 'client'
         || this.get('appMode') == 'server' && this.get('tabAction') == 'typing') {
            return "navigation_hidden";
        }
        if (this.get('currentState') == this.get('tabAction')) {
            return "navigation_current";
        }
        return "navigation_active";
    }.property('currentState', 'appMode')
});

Client = Em.Object.extend({
    sid: null,
    name: null,
    pilesCaptions: null,
    last_alive: null,
    init: function() {
        this._super();
        this.set('last_alive', new Date());
        this.set('pilesCaptions', Em.ArrayProxy.create({content: []}));
    },
});

/* CONTROLLERS */
App.ApplicationController = Em.Controller.extend({
    appState: null, // 0: setup, 1: vote spec, 2: vote running, 3: vote finished
    appMode: null,
    userName: params.get('name') || localStorage.getItem(NAME_KEY) || '',
    joinCode: params.get('join') || '',
    roomCode: null,
    roomKey: null,
    roomLink: null,
    roomPort: null,
    linkCopied: false,
    savedVote: saved_vote_desc(),
    savedMember: saved_member_desc(),
    linkCode: params.get('join'), // opened the members' link
    canChair: false,
    popup_ok: 'OK',
    popup_cancel: '_Cancel'.loc(),
    tabs: null,
    clients: null, //TODO diconnect clients manually in appState 0
    popup_msg: null,
    popup_action: null,
    isServerMode: function() {
        return this.get('appMode') == 'server';
    }.property('appMode'),
    tabsEnabled: function() {
        return this.get('appMode') == 'standalone' && this.get('appState') == 2;
    }.property('appState', 'appMode'),
    connectionsEnabled: function() {
        return this.get('appState') == 1;
    }.property('appState'),
    init: function() {
        this._super();
        this.set('tabs', Em.ArrayProxy.create({
            content: [
                Tab.create({desc: "_Vote Progress".loc(), tabAction: "voteRunning"}),
                Tab.create({desc: "_Ballot Typing".loc(), tabAction: "typing"}),
             ]
        }));
        this.set('clients', Em.ArrayProxy.create({content: []}));
    },
});
App.AppSetupController = Em.Controller.extend({
    canChairBinding: 'App.router.applicationController.canChair',
    buttons: function() {
        return [
            {ba: 'client',     desc: "_Join the committee".loc()},
            this.get('canChair') ? {ba: 'server', desc: "_Host ballots".loc()} : null,
            {ba: 'standalone', desc: "_Standalone mode".loc()},
        ].compact();
    }.property('canChair'),
    userNameBinding: 'App.router.applicationController.userName',
    btnState: function() {
        return this.get('userName') ? false : "disabled";
    }.property('userName')
});
App.VoteSetupController = Em.Controller.extend({
    voteNo: 1,
    candidateCount: null,
    mandateCount: 3,
    ballotCount: 8,
    candidates: null,
    gconstraints: null,
    shuffled: null,
    m_max: null,
    f_max: null,
    orderedCount: null,
    genders: [{caption: '---', code: ''}, {caption: "_Female".loc(), code: 'F'},{caption: "_Male".loc(), code: 'M'}],
    updateCandidates: function() {
        var no = this.candidateCount;
        var current_no = this.get('candidates').content.length || 0;
        if (no > current_no) {
            for (var i = current_no; i < no; i++) {
                var candidate = Candidate.create({
                    name:   String.fromCharCode(65 + i),
                    gender: '',
                    index: i
                });
                candidate.setOrderedMandates(this.get('orderedCount'));
                this.get('candidates').pushObject(candidate);
            }
        }
        else if (no < current_no) {
            for (var i = no; i < current_no; i++) {
                this.get('candidates').popObject();
            }
        }
    }.observes('candidateCount'),
    updateOrderedMandates: function() {
        var vsc = this;
        vsc.get('candidates').forEach (function(candidate) {
                candidate.setOrderedMandates(vsc.get('orderedCount'));
        });
    }.observes('orderedCount'),
    launchState: function() {
        var mandateCount = parseInt(this.get('mandateCount')) || 0;
        var orderedCount = parseInt(this.get('orderedCount')) || 0;
        var candidateCount = parseInt(this.get('candidateCount')) || 0;
        if (this.get('voteNo') != "" && candidateCount > 0 && mandateCount > 0 && parseInt(this.get('ballotCount')) > 0) {
            var names = {};
            var problem = "";
            var ccount = 0;
            this.get('gconstraints').forEach (function(c) {
                if (c.from != null && c.from != '' || c.to != null && c.to != '' || c.mmax != null && c.mmax != '' || c.fmax != null && c.fmax != '') {
                    var from = parseInt(c.from) || 0;
                    var to = parseInt(c.to) || 0;
                    var mmax = parseInt(c.mmax) || 0;
                    var fmax = parseInt(c.fmax) || 0
                    if (mmax < 0 || fmax < 0 || from <= 0 || to < from || to > orderedCount) {
                        problem = "bad constraint: " + c.toString();
                    }
                    ccount += 1;
                }
            });
            var genders = (parseInt(this.get('m_max')) > 0 || parseInt(this.get('f_max')) > 0 || ccount > 0) ? true : false;
            this.get('candidates').forEach (function(item) {
                var name = item.get("name");
                var gender = item.get("gender");
                if (name.length < 1) {
                    problem = "short name";
                    return;
                }
                if (names[name]) problem = "duplicate name";
                names[name] = true;

                if (gender && genders != (gender.code != '')) problem = "candidate gender info missing or superfluous";
            });
            if (orderedCount > mandateCount) problem = "too many ordered mandates";
            if (problem != '') console.log(problem);
            return problem != '' ? 'disabled' : false;
        }
        else {
            return "disabled";
        }
    }.property('voteNo', 'candidateCount', 'mandateCount', 'ballotCount', 'candidates.@each.name', 'candidates.@each.gender', 'orderedCount', 'f_max', 'm_max', 'gconstraints.@each', 'gconstraints.@each.from', 'gconstraints.@each.to', 'gconstraints.@each.mmax', 'gconstraints.@each.fmax'),
    shuffle: function() {
        var c = this.get('candidates');
        var i = c.content.length;
        while (--i > 0) {
            var j = Math.floor(Math.random() * (i + 1));
            var oi = c.objectAt(i);
            var oj = c.objectAt(j);
            var iname = oi.get('name');
            var igeneder = oi.get('gender');
            var iacceptable_positions = oi.get('acceptable_positions');
            oi.set('name', oj.get('name'));
            oi.set('gender', oj.get('gender'));
            oi.set('acceptable_positions', oj.get('acceptable_positions'));
            oj.set('name', iname);
            oj.set('gender', igeneder);
            oj.set('acceptable_positions', iacceptable_positions);
        }
        this.set('shuffled', true);
    },
    init: function() {
        this._super();
        this.set('candidates', Candidates.create({content: []}));
        this.set('gconstraints', GConstraints.create({content: [GConstraint.create()]}));
    },
    cantShuffle: function() {
        return !this.get('shuffled') && parseInt(this.get('candidateCount')) > 0 ? false : "disabled";
    }.property('shuffled', 'candidateCount')
});

App.VoteRunningController = Em.Controller.extend({
    appStateBinding: 'App.router.applicationController.appState',
    pileGroups: null,
    report: null,
    mandates: null,
    replacements: null,
    ballots_printed: null,
    protocol_printed: null,
    init: function() {
        this._super();
        this.set('pileGroups', PileGroups.create({content: []}));
        this.set('report', "");
        this.set('mandates', Em.ArrayProxy.create({content: []}));
        this.set('replacements', Em.ArrayProxy.create({content: []}));
    },
    isRunning: function() {
        return this.get('appState') == 2 ? "disabled" : false;
    }.property('appState'),
    // Only when every pile was typed twice the same.
    cantClose: function() {
        var groups = this.get('pileGroups');
        return this.get('appState') == 2 && groups.get('length') > 0 && groups.every(function(g) {
            return g.get('crosscheckstatus').status == "ok";
        }) ? false : "disabled";
    }.property('appState', 'pileGroups.@each.crosscheckstatus'),
    cantReset: function() {
        return this.get('protocol_printed') ? false : "disabled";
    }.property('protocol_printed'),
    updatePileExternally: function(pile) {
        var affected_pile = find_pile(this.get('pileGroups'), pile);
        affected_pile.set('ballots', STVDataPile.toGUI(pile).get('ballots'));
        affected_pile.set('pileClosed', pile.pileClosed);
    },
    report_append: function(msg) {
        this.set('report', this.get('report') + msg);
    },
    printBtnStyle: function() {
        return this.get('ballots_printed') ?
        "background: #DDDDDD;" :
        ""
    }.property('ballots_printed'),
});

App.TypingController = Em.Controller.extend({
    pileGroupsBinding: 'App.router.voteRunningController.pileGroups',
    candidatesBinding: 'App.router.voteSetupController.candidates',
    voteNoBinding: 'App.router.voteSetupController.voteNo',
    appStateBinding: 'App.router.applicationController.appState',
    currentPileCaption: null,
    currentPile: function() {
        var cc = this.get('currentPileCaption');
        var ret = null;
        this.get('pileGroups').find(function(item){
            ret = item.findProperty('desc', cc);
            return ret;
        });
        return ret;
    }.property('currentPileCaption', 'pileGroups','pileGroups.@each'),
    pilesCaptions: function() {
        var a = [];
        this.get('pileGroups').forEach(function(item) {
            item.forEach(function(it){a.push(it.get('desc'))});
        });
        return a;
    }.property('pileGroups', 'pileGroups.@each'),
    obstruct_style: function () {
        return this.get('appState') == 2 ? "display: none;" : "position: absolute; top: 0%; left: 0%; width: 100%; height: 100%; background-color: black; z-index: 1001; opacity: .60; text-align: center; color: white; font-size: 20pt; padding-top: 20%";
    }.property('appState'),
    init: function() {
        this.set('currentPileCaption', this.get('pilesCaptions')[0]);
    },
});

App.ConnectingController = Em.Controller.extend({
    userNameBinding: 'App.router.applicationController.userName',
    joinCodeBinding: 'App.router.applicationController.joinCode',
    status: null,
    statusText: function() {
        var s = this.get('status');
        return s ? ('_status_' + s).loc() : '';
    }.property('status'),
    joinSession: function() {
        // Read directly: the bindings may not have synced yet.
        var ac = App.router.get('applicationController');
        if (!ac.get('joinCode')) return;
        localStorage.setItem(MEMBER_KEY, JSON.stringify({code: ac.get('joinCode'), name: ac.get('userName'), time: Date.now()}));
        send_command('connect_to_host', {
            code: ac.get('joinCode'),
            name: ac.get('userName')
        });
    }
});

/*  VIEWS  */
App.AppSetupView = Em.View.extend({
    templateName: 'app-setup'
});
App.ApplicationView = Em.View.extend({
    templateName: 'application'
});
App.VoteSetupView = Em.View.extend({
    templateName: 'vote-setup',
});

App.VoteRunningView = Em.View.extend({
    templateName: 'vote-running',
});

App.TypingView = Em.View.extend({
    templateName: 'typing',
});

App.ConnectingView = Em.View.extend({
    templateName: 'connecting',
});

/* ROUTING */
App.Router = Em.Router.extend({
    enableLogging: true,
    root: Em.Route.extend({
        index: Em.Route.extend({
            route: '/',
            redirectsTo: 'modeSetup'
        }),
        modeSetup: Em.Route.extend({
            route: '/modeSetup',
            start: function(router, mode){
                if (mode.context != 'client') localStorage.removeItem(VOTE_KEY);
                localStorage.setItem(NAME_KEY, router.get('applicationController').get('userName'));
                router.get('applicationController').set('appMode', mode.context);
                router.get('applicationController').set('appState', 1);
                if (mode.context == 'client') {
                    router.transitionTo('connect');
                }
                else if (mode.context == 'server'){
                    router.transitionTo('startServer');
                }
                else { // standalone
                    router.transitionTo('voteSetup');
                }
            },
            restore: function(router) {
                restore_vote(JSON.parse(localStorage.getItem(VOTE_KEY)));
            },
            joinLink: function(router) {
                router.get('applicationController').set('joinCode', params.get('join'));
                router.send('start', {context: 'client'});
            },
            rejoin: function(router) {
                var m = JSON.parse(localStorage.getItem(MEMBER_KEY));
                router.get('applicationController').setProperties({userName: m.name, joinCode: m.code});
                router.send('start', {context: 'client'});
            },
            deleteMember: function(router) {
                var ac = router.get('applicationController');
                var m = JSON.parse(localStorage.getItem(MEMBER_KEY));
                ac.set('popup_msg', fill("_Really delete member vote?".loc(), {code: m.code, date: format_time(m.time)}));
                ac.set('popup_ok', "_Delete vote confirm".loc());
                ac.set('popup_cancel', "_Cancel".loc());
                ac.set('popup_action', function() {
                    localStorage.removeItem(MEMBER_KEY);
                    ac.set('savedMember', null);
                });
                document.getElementById('black_overlay').style.display='block';
                document.getElementById('popup').style.display='block';
            },
            deleteSaved: function(router) {
                var ac = router.get('applicationController');
                var v = JSON.parse(localStorage.getItem(VOTE_KEY));
                ac.set('popup_msg', fill("_Really delete saved vote?".loc(), {name: v.setup.voteNo, date: format_time(v.time)}));
                ac.set('popup_ok', "_Delete vote confirm".loc());
                ac.set('popup_cancel', "_Cancel".loc());
                ac.set('popup_action', function() {
                    localStorage.removeItem(VOTE_KEY);
                    ac.set('savedVote', null);
                });
                document.getElementById('black_overlay').style.display='block';
                document.getElementById('popup').style.display='block';
            },
            connectOutlets: function(router) {
                router.get('applicationController').connectOutlet('appSetup');
            }
        }),
        voteSetup: Em.Route.extend({
            route: '/voteSetup',
            shuffle: function(router) {
                router.get('voteSetupController').shuffle();
            },
            importVote: function(router) {
                var chooser = document.createElement("input");
                chooser.type = 'file';
                chooser.accept = '.json';
                chooser.addEventListener('change', function(evt) {
                    var reader = new FileReader();
                    reader.onload = function(e) { import_vote(e.target.result); };
                    reader.readAsText(evt.target.files[0]);
                });
                chooser.click();
            },
            disconnect: function(router, clientEvent) {
                var client = clientEvent.context;
                console.log("Disconnect pressed:", client);
                send_command('to_client', {client: client, content: {command: "disconnect"}});
                router.get('applicationController').get('clients').removeObject(client);
            },
            launch: function(router) {
                var ac = router.get('applicationController');
                ac.set('appState', 2);
                var vrc = router.get('voteRunningController');
                vrc.set('report', "");
                vrc.get('mandates').clear();
                vrc.get('replacements').clear();
                var pileGroups = vrc.get('pileGroups');
                pileGroups.clear();
                if (ac.get('appMode') == 'standalone') {
                    pileGroups.pushObject(PileGroup.create({
                      content: [
                        Pile.create({
                            name: ac.get('userName'),
                        }),
                        Pile.create({
                            name: ac.get('userName'),
                            note: "_crosscheck".loc(),
                        })
                    ]}));
                }
                else {
                    var crosscheck_map = create_derranged_map(ac.get('clients'));
                    ac.get('clients').forEach(function (client) {
                        pileGroups.pushObject(PileGroup.create({
                          content: [
                            Pile.create({
                                name: client.name,
                                client: client,
                            }),
                            Pile.create({
                                name: client.name,
                                note: "(" + "_filled by".loc() + " " + crosscheck_map[client].name  + ")",
                                client:  crosscheck_map[client],
                            })
                        ]}));
                    });
                    var setup = STVDataSetup.fromGUI(router.get('voteSetupController'));
                    ac.get('clients').forEach(function (client) {
                        send_command('to_client', {client: client, content: {command: "set_setup", content: setup}});
                    });
                    pileGroups.forEach(function(pileGroup) {
                        pileGroup.forEach(function(pile) {
                            send_command('to_client', {client: pile.client, content: {command: "create_pile", content: STVDataPile.fromGUI(pile)}});
                        });
                    });
                }
                router.transitionTo('voteRunning');
            },
            connectOutlets: function(router) {
                router.get('applicationController').connectOutlet('voteSetup');
            }
        }),
        voteRunning: Em.Route.extend({
            route: '/voteRunning',
            reopenAction: function(router, pileGroupEvent) {
                var pileGroup = pileGroupEvent.context;
                router.get('voteRunningController').get('pileGroups').forEach(function(item){
                    if (item === pileGroup) {
                        pileGroup.forEach(function(pile) {
                            pile.get('ballots').forEach(function (b) {
                                b.set('highlighted', false);
                            });
                            if (pileGroup.get('crosscheckstatus').status == "error") {
                                pileGroup.get('crosscheckstatus').positions.forEach(function(p) {
                                    if (pile.get('ballots').objectAt(p) != null)
                                        pile.get('ballots').objectAt(p).set('highlighted', true);
                                });
                            }
                        });
                        pileGroup.forEach(function(pile) {
                            pile.set('pileClosed', false);
                            if (pile.client) {
                                send_command('to_client', {client: pile.client, content: {command: "reopen_pile", content: STVDataPile.fromGUI(pile)}});
                            }
                        });
                    }
                });
            },
            confirmClose: function(router) {
                var ac = router.get('applicationController');
                ac.set('popup_msg', "_Really close counting?".loc());
                ac.set('popup_ok', "_Close counting".loc());
                ac.set('popup_cancel', "_Continue typing".loc());
                ac.set('popup_action', function() { router.send('runSTV'); });
                document.getElementById('black_overlay').style.display='block';
                document.getElementById('popup').style.display='block';
            },
            cancelVote: function(router) {
                var ac = router.get('applicationController');
                ac.set('popup_msg', "_Really cancel counting?".loc());
                ac.set('popup_ok', "_Cancel counting confirm".loc());
                ac.set('popup_cancel', "_Continue typing".loc());
                ac.set('popup_action', function() {
                    ac.get('clients').forEach(function(c) {
                        send_command('to_client', {client: c, content: {command: "cancel"}});
                    });
                    var vrc = router.get('voteRunningController');
                    vrc.get('pileGroups').clear();
                    vrc.get('mandates').clear();
                    vrc.set('report', "");
                    ac.set('appState', 1);
                    router.transitionTo('voteSetup');
                });
                document.getElementById('black_overlay').style.display='block';
                document.getElementById('popup').style.display='block';
            },
            exportOstv: function(router) {
                var pileGroups = router.get('voteRunningController').get('pileGroups');
                var groups = pileGroups.map(function (group) {return STVDataPileGroup.fromGUI(group);});
                var setup = STVDataSetup.fromGUI(router.get('voteSetupController'));
                var title = "_Vote".loc() + "_" + setup.voteNo;
                send_command('download_data', {
                    header: "<pre>",
                    footer: "</pre>",
                    extension: "blt",
                    content: STVDataFormats.bltFromGroups(title, setup, groups),
                    title: title
                });
            },
            exportCase: function(router) {
                var pileGroups = router.get('voteRunningController').get('pileGroups');
                var groups = pileGroups.map(function (group) {return STVDataPileGroup.fromGUI(group);});
                var setup = STVDataSetup.fromGUI(router.get('voteSetupController'));
                var mandates = router.get('voteRunningController').get('mandates').mapProperty('name');
                var replacements = router.get('voteRunningController').get('replacements');
                var title = "_Vote".loc() + "_" + setup.voteNo;
                send_command('download_data', {
                    header: "<pre>",
                    footer: "</pre>",
                    extension: "json",
                    content: STVDataFormats.jsonFromGroups(title, setup, groups, mandates, replacements),
                    title: title
                });
            },
            exportProtocol: function(router) {
                var vrc = router.get('voteRunningController');
                send_command('download_data', {
                   header: "",
                   footer: "",
                   extension: "html",
                   content: vrc.get('report'),
                   title: "",
                   print: true,
                   pdf: "_PDF hint".loc(),
                });
                vrc.set('protocol_printed', true);
            },
            printBallots: function(router) {
                var setup = STVDataSetup.fromGUI(router.get('voteSetupController'));
                var title = "_Vote".loc() + ": " + setup.voteNo;
                send_command('download_data', {
                   header: "",
                   footer: "",
                   extension: "html",
                   content: print_ballots(setup, title),
                   title: title,
                   print: true,
                });
                router.get('voteRunningController').set('ballots_printed', true);
            },
            runSTV: function(router) {
                router.get('applicationController').set('appState', 3);
                var setup = STVDataSetup.fromGUI(router.get('voteSetupController'));
                var vrc = router.get('voteRunningController');
                vrc.set('protocol_printed', false);
                var pileGroups = vrc.get('pileGroups');
                var groups = pileGroups.map(function (group) {return STVDataPileGroup.fromGUI(group);});
                vrc.report_append("<h1>" + "_Vote".loc() + " " + setup.voteNo + "</h1>" +
                    "<p><em>" + format_time(Date.now()) + "</em> " + "_Computation started".loc() + "</p>");
                vrc.report_append(STVDataPileGroup.reportGroups(setup, groups, true));
                var ballots = STVDataBallot.combineGroups(groups);
                var trace = [];
                stv.run(setup, ballots, function(msg) {
                    //console.log(msg);
                    vrc.report_append(msg);
                },
                function(mandates, replacements) {
                    vrc.get('mandates').pushObjects(mandates.map(function(m){return Em.Object.create(m);}));
                    vrc.get('replacements').pushObjects(replacements);
                    vrc.report_append(stv_charts(setup, trace));
                    vrc.report_append("<p><em>" + format_time(Date.now()) + "</em> " + "_Computation done".loc() + ".</p>");
                }, trace);
            },
            resetAll: function(router) {
                var ac = router.get('applicationController');
                var vsc = router.get('voteSetupController');
                var n = vsc.get('voteNo');
                if (parseInt(n) > 0) {
                    n = parseInt(n) + 1;
                }
                else {
                    var m = /\d+$/;
                    var l = n.search(m);
                    if (l >= 0) {
                        var x = parseInt(n.match(m)[0]);
                        n = n.replace(m, x+1);
                    }
                    else {
                        n = n + " 2";
                    }
                }
                vsc.set('voteNo', n);
                ac.set('appState', 1);
                vsc.set('shuffled', false);
                router.get('voteRunningController').set('ballots_printed', false);
                router.transitionTo('voteSetup');
            },
            connectOutlets: function(router) {
                router.get('applicationController').connectOutlet('voteRunning');
            }
        }),
        typing: Em.Route.extend({
            route: '/typing',
            connectOutlets: function(router) {
                router.get('applicationController').connectOutlet('typing');
            },
            clearTable: function(router) {
                var ac = router.get('applicationController');
                ac.set('popup_msg', "_Really clear this pile?".loc());
                ac.set('popup_ok', 'OK');
                ac.set('popup_cancel', "_Cancel".loc());
                ac.set('popup_action', function() {
                    router.get('typingController').get('currentPile').get('ballots').clear();
                });
                document.getElementById('black_overlay').style.display='block';
                document.getElementById('popup').style.display='block';
            },
            addBallot: function(router) {
                router.get('typingController').get('currentPile').addBallot();
            },
            import: function (router) {
                var fileChooser = document.createElement("input");
                fileChooser.type = 'file';

                fileChooser.addEventListener('change', function (evt) {
                    var f = evt.target.files[0];
                    if (f) {
                        var reader = new FileReader();
                        reader.onload = function (e) {
                            var contents = e.target.result;
                            import_data(contents, router.get('typingController').get('currentPile'));
                        }
                        const text = reader.readAsText(f);
                    }
                });
                fileChooser.click();
            },
            done: function(router) {
                router.get('typingController').get('currentPile').set('pileClosed', true);
            },
            print: function(router) {
                var setup = STVDataSetup.fromGUI(router.get('voteSetupController'));
                var vrc = router.get('voteRunningController');
                var pileGroups = vrc.get('pileGroups');
                var groups = pileGroups.map(function (group) {return STVDataPileGroup.fromGUI(group);});
                var c = "<h1>" + "_Vote".loc() + " " + setup.voteNo + "</h1>" +
                    "<p><em>" + format_time(Date.now()) + "</em> " +
                    "<p>"+ "_Candidates".loc() + ":<ol><li>" + setup.candidates.map(function(c){return c.name;}).join("</li><li>") +
                    "</li></ol></p>" +
                    "_Data filled by ".loc() + " " +  router.get('applicationController').get('userName') + "</p>" +
                    STVDataPileGroup.reportGroups(setup, groups, false);
                send_command('download_data', {
                   header: "",
                   footer: "",
                   extension: "html",
                   content: c,
                   title:  "_Vote".loc() + " " + setup.voteNo,
                   print: false,
                });
            },
            addVoteFor: function(router, candidate) {
                var cindex = candidate.context.get('index');
                var c = router.get('typingController');
                var p = c.get('currentPile');
                if (!p.get('pileClosed')) {
                    var lastB = p.lastIncompleteBallot();
                    if (lastB.get('entries').objectAt(cindex).get('order')) {
                         var bCount = p.get('ballots').content.length;
                         lastB = p.get('ballots').objectAt(bCount - 1);
                    }
                    lastB.addVoteAt(cindex);
                }
            },
        }),
        connect: Em.Route.extend({
            route: '/connect',
            joinSession: function(router) {
                router.get('connectingController').joinSession();
            },
            enter: function(router) {
                router.get('connectingController').joinSession();
            },
            connectOutlets: function(router) {
                router.get('applicationController').connectOutlet('connecting');
            }
        }),
        startServer: Em.Route.extend({
            route: '/server_start',
            enter: function(router) {
                console.log('Starting server');
                send_command("start_server", {code: ''});
            },
            redirectsTo: 'voteSetup'
        }),
        copyLink: function(router) {
            var ac = router.get('applicationController');
            navigator.clipboard.writeText(ac.get('roomLink')).then(function() {
                ac.set('linkCopied', true);
                setTimeout(function() { ac.set('linkCopied', false); }, 2000);
            });
        },
        changeTab: function(router, newTab) {
            router.transitionTo(newTab.context);
        }
    }),
    popupAct: function(router) {
        router.get('applicationController').get('popup_action')();
        document.getElementById('popup').style.display='none';
        document.getElementById('black_overlay').style.display='none';
    }
});

Em.Handlebars.registerHelper('findBEntry', function(ca, ba, options) {
    var candidate = options.data.keywords[ca];
    var ballot = options.data.keywords[ba];
    var bentry = ballot.entries.objectAt(candidate.index);
    options.data.keywords.bentry = bentry;
    options.data.keywords.computedindex = ballot.get('index') + 2;
    return options.fn(this);
});

Em.Handlebars.registerHelper('t', function(str) {
    return str.loc();
});

/* Non-emberjs functions */
function send_command(c, d) {
    console.log("Sending message", c, d);
    window.parent.postMessage({
       command: c,
       data: d,
    }, '*');
}

function handle_client_message(data) {
    var ac = App.router.get('applicationController');
    var client = ac.get('clients').find(function (item) {
        return item.sid == data.sid;
    });
    console.log("Message from client", data);
    switch(data.command) {
        case 'hand_shake':
            var orig_client = ac.get('clients').find(function (item) {
                return item.name == data.name;
            });
            client = Client.create({
                sid: data.sid,
                name: data.name,
            });
            if (orig_client == undefined) {
                ac.get('clients').pushObject(client);
                send_command('to_client', {client: client, content: {command: "accepted"}});
            }
            else {
                // replace the client with the same name
                ac.get('clients').removeObject(orig_client);
                send_command('to_client', {client: orig_client, content: {command: "disconnect"}});
                ac.get('clients').pushObject(client);
                send_command('to_client', {client: client, content: {command: "accepted"}});
                if (ac.get('appState') < 2) break;
                var pileGroups = App.router.get('voteRunningController').get('pileGroups');
                var setup = STVDataSetup.fromGUI(App.router.get('voteSetupController'));
                send_command('to_client', {client: client, content: {command: "set_setup", content: setup}});
                pileGroups.forEach(function(pileGroup) {
                    pileGroup.forEach(function(pile) {
                        if (pile.client.sid == orig_client.sid) {
                            pile.set('client', client);
                            send_command('to_client', {client: client, content: {command: "create_pile", content: STVDataPile.fromGUI(pile)}});
                            //send_command('to_client', {client: client, content: {command: "reopen_pile", content: STVDataPile.fromGUI(pile)}});
                        }
                    });
                });
            }
            break;
        case 'alive':
            client.set('last_alive', new Date())
            break;
        case 'pile_change':
            App.router.get('voteRunningController').updatePileExternally(data.data.pile);
            break;
        case 'disconnect':
            ac.get('clients').removeObject(client);
            break;
        default:
            console.warn(data);
    };
}

// Sends the member's piles to the chair, which may have missed changes.
function resend_piles() {
    App.router.get('typingController').get('pileGroups').forEach(function(g) {
        g.forEach(function(pile) {
            send_command('to_server', {command: "pile_change", data: {pile: STVDataPile.fromGUI(pile)}});
        });
    });
}

function handle_server_message(data) {
    console.log("Message from server", data);
    switch(data.command) {
        case 'connected':
            App.router.get('connectingController').set('status', 'connected');
            resend_piles();
            send_command('to_server', {command: "hand_shake", name: App.router.get('applicationController').get('userName')});
            break;
        case 'resend':
            resend_piles();
            break;
        case 'cancel': // the chair went back to the setup
            App.router.get('typingController').get('pileGroups').clear();
            App.router.get('applicationController').set('appState', 1);
            break;
        case 'accepted':
            App.router.get('connectingController').set('status', null);
            App.router.transitionTo('typing');
            break;
        case 'create_pile':
            var tc = App.router.get('typingController');
            var pgs = tc.get('pileGroups');
            var newPile = STVDataPile.toGUI(data.content);
            pgs.pushObject(PileGroup.create({content: [newPile]}));
            // Start on the member's own pile, not the one to check.
            if (!newPile.get('note') || !tc.get('currentPile'))
                tc.set('currentPileCaption', newPile.get('desc'));
            newPile.addBallot();
            App.router.get('applicationController').set('appState', 2);
            break;
        case 'reopen_pile':
            var p = STVDataPile.toGUI(data.content);
            App.router.get('voteRunningController').get('pileGroups').forEach(function(pileGroup){
                var pindex = -1;
                pileGroup.forEach(function(pile, i) {
                    if (pile.get('desc') == p.get('desc')) {
                        pindex = i;
                    }
                });
                if (pindex >= 0) {
                    pileGroup.replace(pindex, 1, [p]);
                    App.router.get('typingController').set('currentPileCaption', null);
                    App.router.get('typingController').set('currentPileCaption', p.get('desc'));
                }
            });
            break;
        case 'set_setup':
            STVDataSetup.toGUI(data.content, App.router.get('voteSetupController'));
            App.router.get('typingController').get('pileGroups').clear();
            App.router.get('applicationController').set('appState', 2);
            break;
        case 'disconnect':
            localStorage.removeItem(MEMBER_KEY);
            App.router.transitionTo('modeSetup');
            break;
        default:
            console.warn(data);
    };
}

function handle_request (data) {
    var command = data.command;
    console.log(data);
    switch(command) {
        case 'client_request':
            handle_client_message(data.message);
            break;
        case 'server_request':
            handle_server_message(data.message);
            break;
        case 'room':
            var ac = App.router.get('applicationController');
            ac.setProperties({roomCode: data.code, roomKey: data.key, roomLink: data.link, roomPort: data.port});
            // After a reconnect: members may have typed while the chair was away.
            ac.get('clients').forEach(function(c) {
                send_command('to_client', {client: c, content: {command: "resend"}});
            });
            break;
        case 'room_error':
            var key = '_room_error_' + data.message;
            alert(key.loc() != key ? key.loc() : '_room_error'.loc() + ' (' + data.message + ')');
            App.router.transitionTo('modeSetup');
            break;
        case 'status':
            App.router.get('connectingController').set('status', data.message);
            break;
        default:
            console.warn(data);
    }
}

var messageHandler = function(e) {
  handle_request(e.data);
};

function create_derranged_map(clients) {
    var m = {};
    var avail = clients.map(function(item) {return item;});
    var i = avail.length;
    while (--i > 0) {
        var j = Math.floor(Math.random() * i);
        var c = avail[i];
        avail[i] = avail[j];
        avail[j] = c;
    }
    clients.forEach(function(item, index) {
        m[item] = avail[index];
    });
    return m;
}

function find_pile(pileGroups, p) {
    var r;
    pileGroups.find(function (pileGroup) {
        return pileGroup.find(function (pile) {
            if (pile.get('name') == p.name && pile.get('note') == p.note) {
                r = pile;
                return true;
            }
            else {
                return false;
            }
        });
    });
    return r;
}

function import_data(text, pile) {
    const data = JSON.parse(text);
    function parseBallotKey (keyToParse) {
        return keyToParse.split(":");
    }

    for (var key of Object.keys(data.ballots_ab )) {
        if (key !== "_invalid" && key !== "empty") {
            const keys = parseBallotKey(key);
            const amount = parseInt(data.ballots_ab[key]);
            for(var i = 0; i < amount; i++) {
                const ballot = pile.lastIncompleteBallot();

                for (var x = 0; x < keys.length; x++) {
                    for (var y = 0; y < keys.length; y++) {
                        if (parseInt(keys[y]) === x + 1) {
                            ballot.addVoteAt(y);
                        }
                    }
                }
                pile.addBallot();
            }
        }
    }
}

function print_ballots(setup, title) {
    var ret = '<div style="-webkit-column-count: 2; -moz-column-count: 2; column-count: 2;">';
    for (var i = 0; i < setup.ballotCount; i++) {
        ret += '<div style="page-break-inside: avoid;"><h1>' + title + "</h1>";
        ret += stv.ballot_header();
        setup.candidates.forEach(function (candidate) {
            ret += '<div style="margin-left: 3em;"><span style="font-size: 300%; line-height: .85; vertical-align: middle;">❏</span><span class="cname">' + candidate.name + "</span></div>";
        });
        ret += '<br/><span style="width: 0; white-space: nowrap;">✂ ' +
        '- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ' +
        '- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ' +
        '- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</span><br/></div>';
    }
    return ret + '</div>';
}

window.addEventListener('message', messageHandler, false);
App.initialize();
setInterval(save_vote, 2000);
fetch('/chair').then(function(r) { App.router.get('applicationController').set('canChair', r.ok); });
var member = JSON.parse(localStorage.getItem(MEMBER_KEY) || 'null');
if (member && !params.get('name')) {
    App.router.get('applicationController').set('userName', member.name);
    if (params.get('join') && norm_code(params.get('join')) == norm_code(member.code))
        params.set('name', member.name);
}
if (params.get('join') && params.get('name'))
    App.router.send('start', {context: 'client'});

/* Keeping the chair's (or standalone) vote across closing the tab */

function fill(text, values) {
    return text.replace(/\{(\w+)\}/g, function(m, k) { return values[k]; });
}

function format_time(t) {
    return new Date(t).toLocaleString('cs-CZ', {day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'});
}

function saved_vote_desc() {
    var v = JSON.parse(localStorage.getItem(VOTE_KEY) || 'null');
    return v ? fill(('_Restore vote ' + v.mode).loc(), {name: v.setup.voteNo, date: format_time(v.time)}) : null;
}

function saved_member_desc() {
    var m = JSON.parse(localStorage.getItem(MEMBER_KEY) || 'null');
    return m ? fill('_Rejoin as member'.loc(), {code: m.code, name: m.name}) : null;
}

var last_saved = null;
function save_vote() {
    var ac = App.router.get('applicationController');
    var mode = ac.get('appMode');
    if ((mode != 'server' && mode != 'standalone') || !ac.get('appState')) return;
    var vsc = App.router.get('voteSetupController');
    var vrc = App.router.get('voteRunningController');
    var v = {
        mode: mode, state: ac.get('appState'), userName: ac.get('userName'),
        room: {code: ac.get('roomCode'), key: ac.get('roomKey')},
        clients: ac.get('clients').map(function(c) { return {sid: c.sid, name: c.name}; }),
        setup: STVDataSetup.fromGUI(vsc), shuffled: vsc.get('shuffled'),
        groups: vrc.get('pileGroups').map(function(g) {
            return g.map(function(pile) {
                var p = STVDataPile.fromGUI(pile);
                p.client = pile.client ? pile.client.sid : null;
                return p;
            });
        }),
        report: vrc.get('report'),
        mandates: vrc.get('mandates').map(function(m) { return m.getProperties('name', 'gender', 'score', 'first_score', 'is_null'); }),
        ballots_printed: vrc.get('ballots_printed'), protocol_printed: vrc.get('protocol_printed'),
    };
    var json = JSON.stringify(v);
    if (json != last_saved) {
        last_saved = json;
        v.time = Date.now();
        localStorage.setItem(VOTE_KEY, JSON.stringify(v));
    }
}

function restore_vote(v) {
    var ac = App.router.get('applicationController');
    var vrc = App.router.get('voteRunningController');
    setup_to_gui(v.setup, v.shuffled);

    var clients = {};
    ac.get('clients').clear();
    ac.get('clients').pushObjects(v.clients.map(function(c) { return clients[c.sid] = Client.create(c); }));
    vrc.get('pileGroups').clear();
    vrc.get('pileGroups').pushObjects(v.groups.map(function(g) {
        return PileGroup.create({content: g.map(function(p) {
            var pile = STVDataPile.toGUI(p);
            pile.set('client', clients[p.client] || null);
            pile.newBallotsCreator();
            return pile;
        })});
    }));
    vrc.setProperties({report: v.report, ballots_printed: v.ballots_printed, protocol_printed: v.protocol_printed});
    vrc.get('mandates').clear();
    vrc.get('mandates').pushObjects(v.mandates.map(function(m) { return Em.Object.create(m); }));
    ac.setProperties({userName: v.userName, appMode: v.mode, appState: v.state});
    var tc = App.router.get('typingController');
    tc.set('currentPileCaption', tc.get('pilesCaptions')[0]);

    if (v.mode == 'server') {
        ac.setProperties({joinCode: v.room.code});
        send_command('start_server', v.room);
    }
    App.router.transitionTo(v.state == 1 ? 'voteSetup' : 'voteRunning');
}

// Names the checkbox of a candidate's i-th position: "První pozice"…
function position_title(i, ordered) {
    if (i == ordered) return '_Other positions'.loc();
    var words = '_ordinals'.loc().split(',');
    return (i < words.length ? words[i] : (i + 1) + '.') + ' ' + '_position'.loc();
}

// Like the server: "Bříza-822" is "briza822".
function norm_code(c) {
    return c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s-]/g, '');
}

// Fills the setup form from a saved or imported election.
function setup_to_gui(s, shuffled) {
    var vsc = App.router.get('voteSetupController');
    vsc.setProperties({voteNo: s.voteNo, mandateCount: s.mandateCount, ballotCount: s.ballotCount,
        m_max: s.m_max, f_max: s.f_max, orderedCount: s.orderedCount, candidateCount: s.candidateCount, shuffled: shuffled});
    var genders = vsc.get('genders');
    vsc.set('candidates', Candidates.create({content: s.candidates.map(function(c, i) {
        var cand = Candidate.create({name: c.name, gender: genders.findProperty('code', c.gender) || genders[0], index: i});
        cand.get('acceptable_positions').pushObjects(c.acceptable_positions.map(function(a, i) {
            return Em.Object.create({accepted: a, title: position_title(i, s.orderedCount)});
        }));
        return cand;
    })}));
    vsc.set('gconstraints', GConstraints.create({content: s.gconstraints.map(STVDataGConstraint.toGUI).concat([GConstraint.create()])}));
}

// Loads an election from its JSON export or a test case: setup and ballots,
// with both piles typed the same, ready to be counted again.
function import_vote(text) {
    var t = JSON.parse(text), ordered = parseInt(t.ordered) || 0, ballots = [];
    for (var k in t.ballots_ab) {
        for (var i = 0; i < t.ballots_ab[k]; i++) {
            var entries = k[0] == '_' ? t.candidates.map(function() { return 0; }) : k.split(':').map(Number);
            ballots.push(new STVDataBallot(k == '_invalid', k == '_empty', entries, true, false, ballots.length));
        }
    }
    setup_to_gui({voteNo: t.name || 'Import', mandateCount: t.mandates, ballotCount: ballots.length,
        m_max: t.m_max || '', f_max: t.f_max || '', orderedCount: ordered || '', candidateCount: t.candidates.length,
        candidates: t.candidates.map(function(name, i) {
            var ap = (t.acceptable_positions || [])[i];
            return {name: name, gender: (t.genders || [])[i] || '',
                    acceptable_positions: ap && ap.length ? ap : ordered ? new Array(ordered + 1).fill(true) : []};
        }),
        gconstraints: t.gconstraints || []}, true);
    App.router.send('launch');
    App.router.get('voteRunningController').get('pileGroups').forEach(function(g) {
        g.forEach(function(pile) {
            pile.set('ballots', Ballots.create({content: ballots.map(STVDataBallot.toGUI)}));
            pile.newBallotsCreator();
            pile.set('pileClosed', true);
        });
    });
    App.router.transitionTo('voteRunning');
}
