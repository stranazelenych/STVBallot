// Command stvballot serves the STV Ballot app and relays messages between
// the chair's browser and the members' browsers.
//
// Locally it runs one election and members on the same network can find it
// by its code. With -hosted it runs behind a web server such as nginx and
// holds any number of elections.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	mrand "math/rand/v2"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
)

//go:embed app
var embedded embed.FS

// An election, found by its code.
type room struct {
	key       string // the chair's secret
	chair     chan []byte
	members   map[string]chan []byte
	chairs    int           // open chair streams
	kick      chan struct{} // closes the current chair stream for a newer one
	idleSince time.Time     // since when chairs == 0
	done      chan struct{}
	queued    int // bytes waiting in its channels
}

// Limits against filling the server's memory.
const (
	maxRooms   = 20        // hosted elections at once
	maxCreates = 5         // new elections per IP and minute
	maxMembers = 50        // member streams per election
	maxMessage = 256 << 10 // 500 ballots of 30 candidates are 116 kB
	maxQueued  = 8 << 20   // per election
)

// put queues msg unless the election has too much waiting; h.mu is held.
func (rm *room) put(ch chan []byte, msg []byte) bool {
	if rm.queued+len(msg) > maxQueued {
		return false
	}
	select {
	case ch <- msg:
		rm.queued += len(msg)
		return true
	default:
		return false
	}
}

type hub struct {
	mu       sync.Mutex
	hosted   bool
	port     int
	rooms    map[string]*room
	fails    map[string]int // unknown codes asked for per IP, this minute
	lastUsed time.Time
}

func randHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func isLocal(r *http.Request) bool {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// isSelf: from this computer, through one of its network addresses.
func isSelf(r *http.Request) bool {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.Equal(net.ParseIP(host)) {
			return true
		}
	}
	return false
}

// clientIP trusts the proxy's headers when hosted: the server is then only
// reachable through it. IPv6 counts per /64, which one client usually has.
func (h *hub) clientIP(r *http.Request) string {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if ip := r.Header.Get("X-Real-IP"); h.hosted && ip != "" {
		host = ip
	} else if ips := r.Header.Get("X-Forwarded-For"); h.hosted && ips != "" {
		host = strings.TrimSpace(strings.Split(ips, ",")[0])
	}
	if ip := net.ParseIP(host); ip != nil && ip.To4() == nil {
		return ip.Mask(net.CIDRMask(64, 128)).String()
	}
	return host
}

var plain = strings.NewReplacer("á", "a", "č", "c", "ď", "d", "é", "e", "ě", "e", "í", "i",
	"ň", "n", "ó", "o", "ř", "r", "š", "s", "ť", "t", "ú", "u", "ů", "u", "ý", "y", "ž", "z")

// normCode turns "Bříza-822" or "briza 822" into "briza822".
func normCode(s string) (string, bool) {
	s = plain.Replace(strings.Join(strings.FieldsFunc(strings.ToLower(s), func(c rune) bool {
		return unicode.IsSpace(c) || c == '-'
	}), ""))
	for _, c := range s {
		if !unicode.IsLetter(c) && !unicode.IsDigit(c) {
			return "", false
		}
	}
	return s, len(s) >= 2 && len(s) <= 40
}

var words = strings.Fields(`lipa dub buk jasan javor bříza smrk jedle olše vrba
	topol habr líska jeřáb trnka šípek mák len chmel jetel vlčí rys sova
	čáp kos drozd sýkora datel liška jezevec`)

func (h *hub) newCode() string {
	for range 10 {
		c := plain.Replace(fmt.Sprintf("%s%d", words[mrand.IntN(len(words))], 100+mrand.IntN(900)))
		if h.rooms[c] == nil {
			return c
		}
	}
	return ""
}

// room returns the election with the given code or answers 404. Hosted,
// guessing codes is limited per IP.
func (h *hub) room(w http.ResponseWriter, r *http.Request, code string) *room {
	code, _ = normCode(code)
	h.mu.Lock()
	defer h.mu.Unlock()
	ip := h.clientIP(r)
	if h.hosted && h.fails[ip] >= 30 {
		http.Error(w, "příliš mnoho pokusů, počkejte minutu", http.StatusTooManyRequests)
		return nil
	}
	rm := h.rooms[code]
	if rm == nil {
		h.fails[ip]++
		http.Error(w, "volba s tímto kódem neexistuje", http.StatusNotFound)
	}
	return rm
}

// link is the address members open to join.
func (h *hub) link(r *http.Request, code string) string {
	base := "http://localhost:" + fmt.Sprint(h.port)
	if h.hosted {
		scheme := r.Header.Get("X-Forwarded-Proto")
		if scheme == "" {
			scheme = "http"
		}
		base = scheme + "://" + r.Host
	} else if nets := lanNets(); len(nets) > 0 {
		base = fmt.Sprintf("http://%s:%d", nets[0].IP, h.port)
	}
	return base + "/?join=" + url.QueryEscape(code)
}

func lanNets() []*net.IPNet {
	var nets []*net.IPNet
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
			nets = append(nets, n)
		}
	}
	return nets
}

// evict drops the election whose chair left first; h.mu is held. Its chair
// creates it again with its key on coming back.
func (h *hub) evict() bool {
	code := ""
	for c, rm := range h.rooms {
		if rm.chairs == 0 && (code == "" || rm.idleSince.Before(h.rooms[code].idleSince)) {
			code = c
		}
	}
	if code != "" {
		close(h.rooms[code].done)
		delete(h.rooms, code)
	}
	return code != ""
}

// create starts an election: POST /room?code=<wanted code, may be empty>.
// With its key, the chair takes the election back, e.g. after a restart.
func (h *hub) create(w http.ResponseWriter, r *http.Request) {
	if !h.hosted && !isLocal(r) {
		http.Error(w, "předseda musí aplikaci spustit na počítači, kde běží program", http.StatusForbidden)
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if ip := "new " + h.clientIP(r); h.hosted {
		if h.fails[ip]++; h.fails[ip] > maxCreates {
			http.Error(w, "příliš mnoho voleb, zkuste to později", http.StatusTooManyRequests)
			return
		}
	}
	code, ok := h.newCode(), true
	if c := r.URL.Query().Get("code"); c != "" {
		code, ok = normCode(c)
	}
	if !ok || code == "" {
		http.Error(w, "kód smí obsahovat jen písmena a číslice", http.StatusBadRequest)
		return
	}
	key := r.URL.Query().Get("key")
	// Yield to a chair connected in another tab: locally to any, as starting
	// an election ends the others.
	for c, o := range h.rooms {
		same := c == code && subtle.ConstantTimeCompare([]byte(key), []byte(o.key)) == 1
		if o.chairs > 0 && key != "" && same {
			http.Error(w, "volbu řídí jiná záložka", http.StatusLocked)
			return
		}
		if o.chairs > 0 && !h.hosted {
			http.Error(w, "jinou volbu řídí jiná záložka", http.StatusLocked)
			return
		}
	}
	if rm := h.rooms[code]; rm != nil && key != "" && subtle.ConstantTimeCompare([]byte(key), []byte(rm.key)) == 1 {
		h.roomJSON(w, r, code, rm)
		return
	}
	if len(key) < 16 || len(key) > 64 {
		key = randHex(16)
	}
	if !h.hosted {
		for c, rm := range h.rooms {
			close(rm.done)
			delete(h.rooms, c)
		}
	} else if h.rooms[code] != nil {
		http.Error(w, "tento kód už je použitý", http.StatusConflict)
		return
	} else if len(h.rooms) >= maxRooms && !h.evict() {
		http.Error(w, "příliš mnoho voleb, zkuste to později", http.StatusTooManyRequests)
		return
	}
	rm := &room{key: key, chair: make(chan []byte, 1024),
		members: map[string]chan []byte{}, idleSince: time.Now(), done: make(chan struct{})}
	h.rooms[code] = rm
	h.roomJSON(w, r, code, rm)
}

// roomJSON tells the chair its election; locally also the port to open.
func (h *hub) roomJSON(w http.ResponseWriter, r *http.Request, code string, rm *room) {
	port := ""
	if !h.hosted {
		port = fmt.Sprint(h.port)
	}
	json.NewEncoder(w).Encode(map[string]string{"code": code, "key": rm.key, "link": h.link(r, code), "port": port})
}

// exists answers GET /room?code=: 200 if the election exists.
func (h *hub) exists(w http.ResponseWriter, r *http.Request) {
	h.room(w, r, r.URL.Query().Get("code"))
}

// find looks for the election on the local network: GET /find?code=.
func (h *hub) find(w http.ResponseWriter, r *http.Request) {
	code := r.URL.Query().Get("code")
	found := make(chan string, 1)
	go func() {
		h.scan("/room?code="+url.QueryEscape(code), func(base string, resp *http.Response) {
			if resp.StatusCode == http.StatusOK {
				select {
				case found <- base:
				default:
				}
			}
		})
		close(found)
	}()
	base, ok := <-found
	if !ok {
		http.Error(w, "nenalezeno", http.StatusNotFound)
		return
	}
	json.NewEncoder(w).Encode(map[string]string{"url": base + "/?join=" + url.QueryEscape(code)})
}

// codes lists the elections here whose chair is connected: GET /codes.
// With ?scan, from this computer only, also those on the local network.
func (h *hub) codes(w http.ResponseWriter, r *http.Request) {
	codes := []string{}
	h.mu.Lock()
	for c, rm := range h.rooms {
		if rm.chairs > 0 {
			codes = append(codes, c)
		}
	}
	h.mu.Unlock()
	if isLocal(r) && r.URL.Query().Has("scan") {
		var mu sync.Mutex
		h.scan("/codes", func(base string, resp *http.Response) {
			var cs []string
			if json.NewDecoder(resp.Body).Decode(&cs) == nil {
				mu.Lock()
				codes = append(codes, cs...)
				mu.Unlock()
			}
		})
	}
	slices.Sort(codes)
	json.NewEncoder(w).Encode(slices.Compact(codes))
}

// scan asks every address on the local networks for path, in parallel.
func (h *hub) scan(path string, f func(base string, resp *http.Response)) {
	client := http.Client{Timeout: time.Second}
	var wg sync.WaitGroup
	for _, n := range lanNets() {
		ip := n.IP.To4()
		for i := 1; i < 255; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				base := fmt.Sprintf("http://%d.%d.%d.%d:%d", ip[0], ip[1], ip[2], i, h.port)
				if resp, err := client.Get(base + path); err == nil {
					f(base, resp)
					resp.Body.Close()
				}
			}()
		}
	}
	wg.Wait()
}

func chairMsg(present bool) []byte {
	return fmt.Appendf(nil, `{"command":"chair","present":%t}`, present)
}

// tellMembers says whether the chair is connected; h.mu is held.
func (rm *room) tellMembers(present bool) {
	for _, ch := range rm.members {
		rm.put(ch, chairMsg(present))
	}
}

// events streams messages to the chair (?key=) or to a member, whose first
// event is its id.
func (h *hub) events(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	rm := h.room(w, r, q.Get("room"))
	if rm == nil {
		return
	}
	var ch chan []byte
	var kick chan struct{}
	id := ""
	h.mu.Lock()
	if k := q.Get("key"); k != "" {
		if subtle.ConstantTimeCompare([]byte(k), []byte(rm.key)) != 1 {
			h.mu.Unlock()
			http.Error(w, "přístup odepřen", http.StatusForbidden)
			return
		}
		ch = rm.chair
		if rm.chairs++; rm.chairs == 1 {
			rm.tellMembers(true)
		}
		// One chair at a time, or two tabs would split the members' messages.
		if rm.kick != nil {
			close(rm.kick)
		}
		kick = make(chan struct{})
		rm.kick = kick
		defer func() {
			h.mu.Lock()
			if rm.chairs--; rm.chairs == 0 {
				rm.idleSince = time.Now()
				rm.tellMembers(false)
			}
			if rm.kick == kick {
				rm.kick = nil
			}
			h.mu.Unlock()
		}()
	} else {
		if len(rm.members) >= maxMembers {
			h.mu.Unlock()
			http.Error(w, "příliš mnoho členů", http.StatusTooManyRequests)
			return
		}
		id, ch = randHex(8), make(chan []byte, 1024)
		rm.members[id] = ch
		rm.put(ch, chairMsg(rm.chairs > 0))
		defer func() {
			h.mu.Lock()
			delete(rm.members, id)
			for len(ch) > 0 {
				rm.queued -= len(<-ch)
			}
			// Tell the chair, so a member who left before the start disappears.
			rm.put(rm.chair, fmt.Appendf(nil, `{"sid":%q,"msg":{"command":"left"}}`, id))
			h.mu.Unlock()
		}()
	}
	h.mu.Unlock()

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	if id != "" {
		fmt.Fprintf(w, "event: id\ndata: %s\n\n", id)
	}
	w.(http.Flusher).Flush()
	ping := time.NewTicker(30 * time.Second)
	defer ping.Stop()
	for {
		select {
		case msg := <-ch:
			h.mu.Lock()
			rm.queued -= len(msg)
			h.mu.Unlock()
			fmt.Fprintf(w, "data: %s\n\n", msg)
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
		case <-kick:
			fmt.Fprint(w, "event: replaced\ndata: 1\n\n")
			w.(http.Flusher).Flush()
			return
		case <-rm.done:
			return
		case <-r.Context().Done():
			return
		}
		w.(http.Flusher).Flush()
	}
}

// send relays a JSON message: from member ?from=<id> to the chair, or from
// the chair (?key=) to member ?to=<id>.
func (h *hub) send(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxMessage))
	var msg bytes.Buffer
	if err != nil || json.Compact(&msg, body) != nil {
		http.Error(w, "neplatný JSON", http.StatusBadRequest)
		return
	}
	q := r.URL.Query()
	rm := h.room(w, r, q.Get("room"))
	if rm == nil {
		return
	}
	var ch chan []byte
	var out []byte
	h.mu.Lock()
	if to := q.Get("to"); to != "" {
		if subtle.ConstantTimeCompare([]byte(q.Get("key")), []byte(rm.key)) != 1 {
			h.mu.Unlock()
			http.Error(w, "přístup odepřen", http.StatusForbidden)
			return
		}
		ch, out = rm.members[to], msg.Bytes()
	} else if from := q.Get("from"); rm.members[from] != nil {
		ch, out = rm.chair, fmt.Appendf(nil, `{"sid":%q,"msg":%s}`, from, msg.Bytes())
	}
	ok := ch != nil && rm.put(ch, out)
	h.mu.Unlock()
	if ch == nil {
		http.Error(w, "příjemce není připojen", http.StatusNotFound)
	} else if !ok {
		http.Error(w, "příjemce nepřijímá zprávy", http.StatusServiceUnavailable)
	}
}

// tidy drops hosted elections whose chair left 24 hours ago and, locally,
// quits when no chair is connected and nothing has been used for 24 hours.
// A local election stays until then.
func (h *hub) tidy() {
	for range time.Tick(time.Minute) {
		h.mu.Lock()
		clear(h.fails)
		chairs := 0
		for c, rm := range h.rooms {
			chairs += rm.chairs
			if h.hosted && rm.chairs == 0 && time.Since(rm.idleSince) > 24*time.Hour {
				close(rm.done)
				delete(h.rooms, c)
			}
		}
		if !h.hosted && chairs == 0 && time.Since(h.lastUsed) > 24*time.Hour {
			os.Exit(0)
		}
		h.mu.Unlock()
	}
}

func openBrowser(u string) {
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	case "darwin":
		exec.Command("open", u).Start()
	default:
		exec.Command("xdg-open", u).Start()
	}
}

func main() {
	port := flag.Int("port", 14242, "TCP port to listen on")
	hosted := flag.Bool("hosted", false, "run on a server behind a web server, listening on localhost only")
	addr := flag.String("addr", "", "address to listen on, e.g. :8080 in a container")
	open := flag.Bool("open", true, "open the browser (local mode)")
	flag.Parse()

	h := &hub{hosted: *hosted, port: *port, rooms: map[string]*room{}, fails: map[string]int{}, lastUsed: time.Now()}
	mux := http.NewServeMux()
	app, _ := fs.Sub(embedded, "app")
	// Embedded files carry no date, so make browsers revalidate after an upgrade.
	files := http.FileServerFS(app)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Content-Security-Policy", "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		files.ServeHTTP(w, r)
	})
	mux.HandleFunc("POST /room", h.create)
	mux.HandleFunc("GET /room", h.exists)
	mux.HandleFunc("GET /chair", func(w http.ResponseWriter, r *http.Request) {
		if !h.hosted && isSelf(r) && !isLocal(r) {
			http.Error(w, "otevřete aplikaci přes localhost", http.StatusMisdirectedRequest)
		} else if !h.hosted && !isLocal(r) {
			http.Error(w, "předseda musí aplikaci spustit na počítači, kde běží program", http.StatusForbidden)
		}
	})
	mux.HandleFunc("GET /events", h.events)
	mux.HandleFunc("POST /send", h.send)
	if !*hosted {
		mux.HandleFunc("GET /codes", h.codes)
		mux.HandleFunc("GET /find", func(w http.ResponseWriter, r *http.Request) {
			if isLocal(r) {
				h.find(w, r)
			} else {
				http.NotFound(w, r)
			}
		})
	}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Against DNS rebinding: locally only addresses, no names but localhost.
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		if !h.hosted && host != "localhost" && net.ParseIP(host) == nil {
			http.Error(w, "neznámá adresa", http.StatusMisdirectedRequest)
			return
		}
		h.mu.Lock()
		h.lastUsed = time.Now()
		h.mu.Unlock()
		mux.ServeHTTP(w, r)
	})

	if *addr == "" {
		*addr = fmt.Sprintf(":%d", *port)
		if *hosted {
			*addr = fmt.Sprintf("127.0.0.1:%d", *port)
		}
	}
	ln, err := net.Listen("tcp", *addr)
	local := fmt.Sprintf("http://localhost:%d/", *port)
	if err != nil && !*hosted && *open {
		if resp, e := http.Get(local + "index.html"); e == nil && resp.StatusCode == http.StatusOK {
			openBrowser(local) // already running
			return
		}
	}
	if err != nil {
		log.Fatal(err)
	}
	if *hosted {
		fmt.Printf("Poslouchám na %s pro webový server před programem\n", *addr)
	} else {
		fmt.Printf("Otevřete %s (program se ukončí po 24 hodinách nepoužívání)\n", local)
		if *open {
			openBrowser(local)
		}
	}
	go h.tidy()
	// No write timeout: the event streams stay open.
	// Other web pages must not start or steer elections through the browser.
	srv := &http.Server{Handler: http.NewCrossOriginProtection().Handler(handler), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}
	log.Fatal(srv.Serve(ln))
}
