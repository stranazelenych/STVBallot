package main

import (
	"bytes"
	"context"
	"fmt"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// firewall tells whether the chair's firewall lets members in: status is ""
// when it does or cannot block, "blocked" when it does block and "maybe" when
// it is on but its rules cannot be read; fix is the command that opens it.
func firewall(port int) (status, fix string) {
	exe, _ := os.Executable()
	run := func(name string, args ...string) (string, error) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, name, args...)
		hideWindow(cmd)
		out, err := cmd.Output()
		return strings.TrimSpace(string(out)), err
	}
	switch runtime.GOOS {
	case "linux":
		// Reading open ports needs the root password, finding the zone does not.
		if _, err := run("systemctl", "is-active", "firewalld"); err == nil {
			zone := ""
			if z, err := run("firewall-cmd", "--get-zone-of-interface="+lanInterface()); err == nil {
				zone = " --zone=" + z
			}
			return "maybe", fmt.Sprintf("sudo firewall-cmd%s --add-port=%d/tcp", zone, port)
		}
		if conf, err := os.ReadFile("/etc/ufw/ufw.conf"); err == nil && bytes.Contains(conf, []byte("ENABLED=yes")) {
			return "maybe", fmt.Sprintf("sudo ufw allow %d/tcp", port)
		}
	case "windows":
		// Rules for this program that apply to the current kind of network.
		out, err := run("powershell", "-NoProfile", "-NonInteractive", "-Command", `
$on = Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object Enabled
if (-not $on) { 'off'; exit }
$cat = (Get-NetConnectionProfile | Select-Object -First 1).NetworkCategory -replace 'Authenticated', ''
$rules = Get-NetFirewallApplicationFilter -PolicyStore ActiveStore -Program '`+strings.ReplaceAll(exe, "'", "''")+`' |
	Get-NetFirewallRule | Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and
	("$($_.Profile)" -eq 'Any' -or "$($_.Profile)" -match $cat) }
if ($rules | Where-Object Action -eq 'Block') { 'blocked' } elseif ($rules) { 'ok' } else { 'none' }`)
		if err == nil && (out == "blocked" || out == "none") {
			return "blocked", fmt.Sprintf(`netsh advfirewall firewall add rule name="STV Ballot" dir=in action=allow program="%s" enable=yes`, exe)
		}
	case "darwin":
		fw := "/usr/libexec/ApplicationFirewall/socketfilterfw"
		if state, _ := run(fw, "--getglobalstate"); !strings.Contains(state, "enabled") {
			return "", ""
		}
		fix = fmt.Sprintf("sudo %[1]s --add '%[2]s' && sudo %[1]s --unblockapp '%[2]s'", fw, exe)
		if all, _ := run(fw, "--getblockall"); strings.Contains(strings.ToLower(all), "enabled") {
			return "blocked", fmt.Sprintf("sudo %s --setblockall off && %s", fw, fix)
		}
		switch app, _ := run(fw, "--getappblocked", exe); {
		case strings.Contains(app, "permitted"):
			return "", ""
		case strings.Contains(app, "not part"): // macOS may still ask
			return "maybe", fix
		}
		return "blocked", fix
	}
	return "", ""
}

// lanInterface is the name of the interface with the address in members' links.
func lanInterface() string {
	nets := lanNets()
	ifaces, _ := net.Interfaces()
	for _, i := range ifaces {
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok && len(nets) > 0 && n.IP.Equal(nets[0].IP) {
				return i.Name
			}
		}
	}
	return ""
}
