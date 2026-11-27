## Příprava pro práci v komisi

Tato kapitola se týká jen práce v místní síti; při práci přes server stačí připojení k internetu.

### Zapojení počítačů do sítě

Pro zapojení je třeba mít síťové ethernetové kabely a router. Všechny počítače
se zapojují do zdířek routeru označených jako **`LAN`**. Zdířka routeru s
označením **`WAN`** (obvykle jen jediná a barevně odlišená) zůstává nezapojena.
Počítač předsedy komise je zapojen stejně jako počítače ostatních členů.

Router musí být zapojen v elektrické síti.

V případě, že počet počítačů převyšuje počet zdířek `LAN`, je možné síť
rozšířit o *switch*. Jeho libovolný výstup se propojí s libovolnou zdířkou
`LAN` na routeru a počítače se pak připojí k dalším zdířkám switche.

### Nastavení sítě

Počítač předsedy komise musí přijímat spojení na portu **42424**. Pokud tomu
brání *firewall*, je třeba spojení povolit:

- Windows se při prvním spuštění programu `stvballot` zeptá, zda mu povolit
  přístup k síti; je třeba to povolit, u sítě označené jako veřejná i pro
  veřejné sítě.
- macOS má firewall obvykle vypnutý.
- Na Linuxu je firewall obvykle vypnutý, na Fedoře ho povolí příkaz
  `sudo firewall-cmd --add-port=42424/tcp`.

Všechny počítače musí být ve stejné síti. Pokud router nedovolí, aby se
počítače navzájem viděly (bývá to u sítí pro hosty), pomůže hotspot z telefonu.

Počítače členů komise žádné nastavení nepotřebují.

Pro práci v místní síti není potřeba přístup k Internetu. Je vhodné před
připojením k routeru na počítačích vypnout bezdrátové sítě, aby nedocházelo
k problémům způsobeným pokusy o komunikaci přes bezdrátovou síť.

### Kód volby

Členové komise se k předsedovi připojují pomocí kódu volby nebo odkazu, které
předseda uvidí po zahájení v levém panelu aplikace. IP adresu předsedy není
třeba zjišťovat.
