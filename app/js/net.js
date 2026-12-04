// Talks to the stvballot server (main.go): messages arrive as Server-Sent
// Events and are sent with POST /send. The app sets the net.on callbacks.
var net = (function() {
    var on = {}; // room, roomError, client, server, status
    var room_q = null; // identifies the election, and the chair by its key
    var chair_es = null, member_es = null, member_id = null, member_name = null;
    var join_try = 0;
    var sending = Promise.resolve();

    // Sends in order: a member's pile updates must not overtake each other.
    function post(query, data) {
        var q = room_q;
        sending = sending.then(function() {
            return fetch('/send?' + q + '&' + query, {method: 'POST', body: JSON.stringify(data)})
                .then(function(r) { if (!r.ok) console.error(query, r.status); }, console.error);
        });
    }

    // Starts the election, or with data.key takes it back after the page or
    // the server was restarted, unless another tab chairs it. Reconnects
    // whenever the server forgets it.
    function start(data) {
        var q = 'code=' + encodeURIComponent(data.code || '') + (data.key ? '&key=' + data.key : '');
        fetch('/room?' + q, {method: 'POST'}).then(function(r) {
            if (r.status == 423) return r.text().then(function(t) { on.replaced(t.indexOf('jinou') == 0); });
            if (!r.ok) return on.roomError(r.status);
            return r.json().then(function(room) {
                room_q = 'room=' + encodeURIComponent(room.code) + '&key=' + room.key;
                if (chair_es) chair_es.close();
                var es = chair_es = new EventSource('/events?' + room_q);
                es.onmessage = function(e) {
                    var m = JSON.parse(e.data);
                    m.msg.sid = m.sid;
                    on.client(m.msg);
                };
                es.addEventListener('replaced', function() {
                    stop();
                    on.replaced();
                });
                es.onerror = function() {
                    if (es.readyState == EventSource.CLOSED && es == chair_es)
                        setTimeout(function() { start(room); }, 3000);
                };
                on.room(room);
            });
        }, function() {
            setTimeout(function() { start(data); }, 3000);
        });
    }

    // Joins the election here, or finds it on the local network and goes
    // there. Retries until the chair appears.
    function join(data) {
        var code = data.code, attempt = ++join_try;
        member_name = data.name;
        function retry() {
            setTimeout(function() { if (attempt == join_try) join(data); }, 5000);
        }
        if (member_es) {
            if (member_id !== null) post('from=' + member_id, {command: "hand_shake", name: member_name, token: data.token});
            return;
        }
        on.status('searching');
        fetch('/room?code=' + encodeURIComponent(code)).then(function(r) {
            if (r.ok) {
                connect(data);
            } else if (r.status == 429) {
                on.status('too_many');
                retry();
            } else {
                fetch('/find?code=' + encodeURIComponent(code)).then(function(r) {
                    if (!r.ok) {
                        on.status('not_found');
                        return retry();
                    }
                    r.json().then(function(f) {
                        window.location = f.url + '&name=' + encodeURIComponent(member_name);
                    });
                });
            }
        }).catch(retry);
    }

    function connect(data) {
        room_q = 'room=' + encodeURIComponent(data.code);
        var es = member_es = new EventSource('/events?' + room_q);
        // A new id after a reconnect: the app sends its piles and the hand
        // shake, and the chair replaces the member of the same name.
        es.addEventListener('id', function(e) {
            member_id = e.data;
            on.server({command: 'connected'});
        });
        es.onmessage = function(e) { on.server(JSON.parse(e.data)); };
        es.onerror = function() {
            if (es.readyState == EventSource.CLOSED) { // the server forgot the election, wait for the chair
                member_es = member_id = null;
                setTimeout(function() { join(data); }, 5000);
            } else {
                on.status('reconnecting');
            }
        };
    }

    // Leaves the election: no more reconnecting.
    function stop() {
        var es = member_es;
        join_try++;
        if (chair_es) chair_es.close();
        // A phone's closed stream can take minutes to notice, so say it.
        if (member_id !== null) post('from=' + member_id, {command: 'left'});
        sending.then(function() { if (es) es.close(); });
        chair_es = member_es = member_id = null;
    }

    return {
        on: on,
        start: start,
        stop: stop,
        join: join,
        toClient: function(sid, msg) { post('to=' + sid, msg); },
        toServer: function(msg) { post('from=' + member_id, msg); },
    };
})();
