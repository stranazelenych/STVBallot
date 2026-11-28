STVBallot
=========

STV ballot application for election committees, running in any current web
browser. The `stvballot` program serves the app and relays messages between
the chair's and the members' browsers.

Build it with Go 1.22 or newer: `go build -o stvballot`, or `make dist` for
Linux, Windows and macOS binaries in `dist/`.

Tests
-----

`make test` counts the elections in `test/*.json` and compares the results
with the expected ones. It needs Node.js or gjs; `node test.js case.json >
protocol.html` in `test/` also writes the protocol of one case.

Local network
-------------

Starting `stvballot` opens the app in the browser; it quits after 24 hours
unused. The chair chooses *Předseda komise* and gets an election code and a
link. Members either open the link in any browser, or start `stvballot`
themselves, choose *Člen komise* and type the code: the program finds the
chair's computer on the network. The chair's computer must accept connections
on port 42424 (`-port` changes it).

Server
------

`stvballot -hosted` listens on 127.0.0.1:42424 for a web server in front of
it, here nginx:

    location / {
        proxy_pass http://127.0.0.1:42424;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }

and a systemd service to keep it running:

    [Service]
    ExecStart=/usr/local/bin/stvballot -hosted
    DynamicUser=yes
    Restart=on-failure

    [Install]
    WantedBy=multi-user.target

Or in a container behind any reverse proxy that passes `Host`,
`X-Forwarded-Proto` and `X-Real-IP` or `X-Forwarded-For`, and does not buffer
responses (the app uses Server-Sent Events):

    docker build -t stvballot .
    docker run -d --restart unless-stopped -p 127.0.0.1:42424:42424 stvballot

Anyone can start an election there, under a code that is not in use. The
chair's browser keeps the election: after closing the tab it can be resumed
from the first screen, and after a server restart the chair and the members
reconnect by themselves.
