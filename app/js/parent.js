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
// Talks to the stvballot server (main.go): messages arrive as Server-Sent
// Events and are sent with POST /send.
var room_q = null; // identifies the election, and the chair by its key
var chair_es = null;
var member_es = null;
var member_id = null;
var member_name = null;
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

// Starts the election, or with data.key takes it back after the page or the
// server was restarted. Reconnects whenever the server forgets it.
function start_server(requesting_window, data) {
    var q = 'code=' + encodeURIComponent(data.code || '') + (data.key ? '&key=' + data.key : '');
    fetch('/room?' + q, {method: 'POST'}).then(function(r) {
        if (!r.ok)
            return requesting_window.postMessage({command: 'room_error', message: r.status}, '*');
        return r.json().then(function(room) {
            room_q = 'room=' + encodeURIComponent(room.code) + '&key=' + room.key;
            if (chair_es) chair_es.close();
            var es = chair_es = new EventSource('/events?' + room_q);
            es.onmessage = function(e) {
                var m = JSON.parse(e.data);
                m.msg.sid = m.sid;
                requesting_window.postMessage({command: 'client_request', message: m.msg}, '*');
            };
            es.onerror = function() {
                if (es.readyState == EventSource.CLOSED)
                    setTimeout(function() { start_server(requesting_window, room); }, 3000);
            };
            requesting_window.postMessage({command: 'room', code: room.code, key: room.key, link: room.link, port: room.port}, '*');
        });
    }, function() {
        setTimeout(function() { start_server(requesting_window, data); }, 3000);
    });
}

// Joins the election here, or finds it on the local network and goes there.
// Retries until the chair appears.
function join_server(requesting_window, data) {
    var code = data.code, attempt = ++join_try;
    member_name = data.name;
    function status(s) {
        requesting_window.postMessage({command: 'status', message: s}, '*');
    }
    function retry() {
        setTimeout(function() { if (attempt == join_try) join_server(requesting_window, data); }, 5000);
    }
    if (member_es) {
        if (member_id !== null)
            post('from=' + member_id, {command: "hand_shake", name: member_name});
        return;
    }
    status('searching');
    fetch('/room?code=' + encodeURIComponent(code)).then(function(r) {
        if (r.ok) {
            connect(requesting_window, data);
        } else if (r.status == 429) {
            status('too_many');
            retry();
        } else {
            fetch('/find?code=' + encodeURIComponent(code)).then(function(r) {
                if (!r.ok) {
                    status('not_found');
                    return retry();
                }
                r.json().then(function(f) {
                    window.location = f.url + '&name=' + encodeURIComponent(member_name);
                });
            });
        }
    }).catch(retry);
}

function connect(requesting_window, data) {
    room_q = 'room=' + encodeURIComponent(data.code);
    var es = member_es = new EventSource('/events?' + room_q);
    // A new id after a reconnect: the app sends its piles and the hand shake,
    // and the chair replaces the member of the same name.
    es.addEventListener('id', function(e) {
        member_id = e.data;
        requesting_window.postMessage({command: 'server_request', message: {command: 'connected'}}, '*');
    });
    es.onmessage = function(e) {
        requesting_window.postMessage({command: 'server_request', message: JSON.parse(e.data)}, '*');
    };
    es.onerror = function() {
        if (es.readyState == EventSource.CLOSED) { // the server forgot the election, wait for the chair
            member_es = member_id = null;
            setTimeout(function() { join_server(requesting_window, data); }, 5000);
        }
    };
}

function display_data(config) {
    window.download_config = config;
    window.open('download.html');
}

var messageHandler = function(e) {
    switch (e.data.command) {
        case 'start_server':
            start_server(e.source, e.data.data);
            break;
        case 'connect_to_host':
            join_server(e.source, e.data.data);
            break;
        case 'to_client':
            post('to=' + e.data.data.client.sid, e.data.data.content);
            break;
        case 'to_server':
            post('from=' + member_id, e.data.data);
            break;
        case 'download_data':
            display_data(e.data.data);
            break;
        default:
            console.warn(e.data);
    }
};
window.addEventListener('message', messageHandler, false);
