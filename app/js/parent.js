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
var member_es = null;
var member_id = null;
var member_name = null;

function post(query, data) {
    fetch('/send?' + query, {method: 'POST', body: JSON.stringify(data)})
        .then(function(r) { if (!r.ok) console.error(query, r.status); });
}

function start_server(requesting_window) {
    var es = new EventSource('/events?role=chair');
    es.onmessage = function(e) {
        var m = JSON.parse(e.data);
        m.msg.sid = m.sid;
        requesting_window.postMessage({command: 'client_request', message: m.msg}, '*');
    };
}

function join_server(requesting_window, data) {
    member_name = data.name;
    if (member_es) {
        if (member_id !== null)
            post('from=' + member_id, {command: "hand_shake", name: member_name});
        return;
    }
    var es = member_es = new EventSource('/events');
    // A new id after a reconnect: the chair replaces a member of the same name.
    es.addEventListener('id', function(e) {
        member_id = e.data;
        post('from=' + member_id, {command: "hand_shake", name: member_name});
    });
    es.onmessage = function(e) {
        requesting_window.postMessage({command: 'server_request', message: JSON.parse(e.data)}, '*');
    };
}

function display_data(config) {
    window.download_config = config;
    window.open('download.html');
}

var messageHandler = function(e) {
    switch (e.data.command) {
        case 'start_server':
            start_server(e.source);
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
        case 'search_servers':
            break;
        default:
            console.warn(e.data);
    }
};
window.addEventListener('message', messageHandler, false);
