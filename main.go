// Command stvballot serves the STV Ballot app and relays messages between
// the chair's browser and the members' browsers on the local network.
package main

import (
	"bytes"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"strconv"
	"sync"
)

//go:embed app
var embedded embed.FS

type hub struct {
	mu      sync.Mutex
	chair   chan []byte // queues messages until the chair's page connects
	members map[int]chan []byte
	nextID  int
}

func isLocal(r *http.Request) bool {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// events streams messages to the chair (?role=chair, localhost only) or to a
// member, whose first event is its id.
func (h *hub) events(w http.ResponseWriter, r *http.Request) {
	chair := r.URL.Query().Get("role") == "chair"
	if chair && !isLocal(r) {
		http.Error(w, "the chair must run on the server's computer", http.StatusForbidden)
		return
	}
	ch, id := h.chair, 0
	if !chair {
		ch = make(chan []byte, 1024)
		h.mu.Lock()
		h.nextID++
		id = h.nextID
		h.members[id] = ch
		h.mu.Unlock()
		defer func() {
			h.mu.Lock()
			delete(h.members, id)
			h.mu.Unlock()
		}()
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	if !chair {
		fmt.Fprintf(w, "event: id\ndata: %d\n\n", id)
	}
	w.(http.Flusher).Flush()
	for {
		select {
		case msg := <-ch:
			fmt.Fprintf(w, "data: %s\n\n", msg)
			w.(http.Flusher).Flush()
		case <-r.Context().Done():
			return
		}
	}
}

// send relays a JSON message: from member ?from=<id> to the chair, or from
// the chair to member ?to=<id>.
func (h *hub) send(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 16<<20))
	var msg bytes.Buffer
	if err != nil || json.Compact(&msg, body) != nil {
		http.Error(w, "invalid JSON", http.StatusBadRequest)
		return
	}
	q := r.URL.Query()
	var ch chan []byte
	var out []byte
	h.mu.Lock()
	if to := q.Get("to"); to != "" {
		if !isLocal(r) {
			h.mu.Unlock()
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		id, _ := strconv.Atoi(to)
		ch, out = h.members[id], msg.Bytes()
	} else {
		id, _ := strconv.Atoi(q.Get("from"))
		ch, out = h.chair, fmt.Appendf(nil, `{"sid":%d,"msg":%s}`, id, msg.Bytes())
	}
	h.mu.Unlock()
	if ch == nil {
		http.Error(w, "recipient not connected", http.StatusNotFound)
		return
	}
	select {
	case ch <- out:
	default:
		http.Error(w, "recipient not reading", http.StatusServiceUnavailable)
	}
}

func main() {
	port := flag.Int("port", 42424, "TCP port to listen on")
	flag.Parse()

	h := &hub{chair: make(chan []byte, 1024), members: map[int]chan []byte{}}
	app, _ := fs.Sub(embedded, "app")
	http.Handle("/", http.FileServerFS(app))
	http.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/parent.html", http.StatusFound)
	})
	http.HandleFunc("GET /events", h.events)
	http.HandleFunc("POST /send", h.send)

	fmt.Printf("Chair:   http://localhost:%d/\n", *port)
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if ipn, ok := a.(*net.IPNet); ok && ipn.IP.To4() != nil && !ipn.IP.IsLoopback() {
			fmt.Printf("Members: http://%s:%d/\n", ipn.IP, *port)
		}
	}
	log.Fatal(http.ListenAndServe(fmt.Sprintf(":%d", *port), nil))
}
