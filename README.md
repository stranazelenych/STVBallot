STVBallot
==========

STV ballot LAN application, running in any current web browser.

The chair runs the `stvballot` server, which serves the app and relays
messages between the browsers:

1. Build it with Go 1.22 or newer: `go build -o stvballot` (or `make dist` for
   Linux, Windows and macOS binaries in `dist/`).
1. The chair starts `stvballot` (`-port` changes the default 42424) and opens
   the printed `localhost` address.
1. Committee members open the printed `Members:` address in their browsers.

The chair's page must be opened on the computer running the server.
