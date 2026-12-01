## Předseda volební komise: nastavení a průběh volby

### Zahájení

Předseda vyplní své jméno a stiskne *Předseda komise*. Kód volby se vytvoří
sám (např. `lipa472`). Vlevo nahoře se objeví kód volby a odkaz pro členy
komise, které jim předseda pošle nebo přečte. Tlačítkem *Zpět na úvodní obrazovku*
(nebo Zpět v prohlížeči) se předseda vrátí na úvodní obrazovku; volba zůstane
uložená a připojení členové komise počkají. Pokračovat v ní nebo ji smazat lze
na úvodní obrazovce.

V místní síti musí předseda aplikaci otevřít programem `stvballot` na svém
počítači.

Rozpracovaná volba se ukládá v prohlížeči předsedy. Pokud předseda okno
omylem zavře, otevře aplikaci znovu ve stejném prohlížeči a na úvodní obrazovce
zvolí *Pokračovat v rozdělané volbě*; členové komise zůstávají připojeni.
Uložených voleb může být více, zůstávají v prohlížeči, dokud je předseda nesmaže.
Na jednom počítači však lze najednou řídit jen jednu volbu komise.
Po výpadku serveru se předseda i členové připojí znovu sami.
Volbu řídí vždy jen jedna záložka; pokud je otevřená v jiné záložce nebo okně,
nejdřív ji tam zavřete.

### Nastavení volby

- *Připojení*: Zde se průběžně ukazují členové komise, kterým se podařilo úspěšně připojit. Červeným tlačítkem vedle jejich jména je možné je v této fázi odpojit.

- *Označení volby*: Libovolný text, který se bude objevovat v protokolu. Např. *Volba členů ÚRK*

- *Počet kandidátů*: Číslo vyjadřující počet lidí, kteří do orgánu nebo na kandidátku v této volbě kandidují. Musí být vyplněno.

- *Počet mandátů*: Velikost orgánu nebo kandidátky. Tedy kolik lidí má být v ideálním případě zvoleno. Musí být vyplněno.

- *Počet hlasovacích lístků*: Počet oprávněných volitelů. Toto číslo je potřeba při případném tisku volebních lístků. Toto číslo nemá na výsledek volby vliv, ale pomáhá odhadovat, jaká část lístků už je členy komise zpracována. Musí být vyplněno

- *Mužů maximálně*: Globální omezení počtu mužů v orgánu nebo na kandidátce. Pokud při výpočtu je obsazen uvedený počet míst muži, z obsazování dalších míst jsou vyřazeni. Pokud není žádné omezení na celkový počet mužů, může zůstat pole prázdné.

- *Žen maximálně*: Totéž jako předchozí pole pro muže

- *Pozic s pořadím*: Pokud je nevyplněno, je volba spočítána jednodušším způsobem bez ohledu na pořadí (ale pokud jsou aktivní genderová omezení, toto neplatí, protože pořadí je nutné znát kvůli nim). Pokud je vyplněno, číslo udává, u kolika mandátů záleží na jejich pořadí. Nemusí být vyplněno, pak je to totéž jako nula.

   Příklad 1: u volby na kandidátní listinu bude *Pozic s pořadím* stejné číslo jako *Počet mandátů*, protože v celé délce kandidátky záleží na pořadí

   Příklad 2: u volby PSZ bude *Pozic s pořadím* 2 a *Počet mandátů* 5, protože na pořadí záleží jen pro stanovení 2. a 3. místopředsedy SZ, další 3 mandáty jsou rovnocenné

- *Na **A**. až **B**. pozici je nejvyšší možný počet mužů **M** a žen **Ž***: Omezení pohlaví dle [čl. 10 stanov](https://wiki.zeleneforum.cz/predpisy/stanovy#%C4%8Dl%C3%A1nek-10-podpora-zastoupen%C3%AD-%C5%BEen){target="_blank"} na pozicích **A** až **B**. Po vyplnění řádku se objeví další, smazaný řádek zmizí. Rozmezí určená jednotlivými řádky se mohou překrývat a platí všechna zároveň. Omezení platí jen pro pozice s pořadím, takže **B** nesmí být větší než *Pozic s pořadím*. Když dané pohlaví může obsadit všechny pozice v daném rozmezí, zadejte pro něj hodnotu rovnou počtu pozic v daném rozmezí (pokud na prvních dvou místech mohou být dvě ženy, maximální počet žen je 2).

   Příklad: Kandidátní listina o 9 lidech podle čl. 10 odst. 4 stanov (v první dvojici alespoň jedna žena, v první pětici alespoň dvě ženy, celkem každé pohlaví alespoň ⅓; požadavek alespoň ⅓ žen v první třetině, tj. na prvních třech místech, už splňuje první řádek):

   <table class="griddy">
   <tr><th> A </th><th> B </th><th> M </th><th> Ž </th></tr>
   <tr><td> 1 </td><td> 2 </td><td> 1 </td><td> 2 </td></tr>
   <tr><td> 1 </td><td> 5 </td><td> 3 </td><td> 5 </td></tr>
   <tr><td> 1 </td><td> 9 </td><td> 6 </td><td> 6 </td></tr>
   </table>

- *Seznam kandidátů*: Pole se jmény a pohlavími kandidátů. Pohlaví se zobrazí, jen když platí nějaké omezení podle pohlaví (*Mužů maximálně*, *Žen maximálně* nebo omezení pohlaví na pozicích s pořadím); pak musí být vyplněno u všech kandidátů. Jména jsou na počátku nahrazena písmeny, je třeba, aby všechna jména byla vyplněna a žádné se neopakovalo. Pokud je vyplněno *Pozic s pořadím*, vpravo od pohlaví se objeví ještě zaškrtávací políčka, kterými lze indikovat, že daný kandidát na některou pozici nekandiduje. Zaškrtávacích políček je *Pozic s pořadím* + 1, zleva doprava odpovídají pozicím od nejvyšší po nejnižší a poslední políčko indikuje, zda daný kandidát kandiduje na zbývající místa, kde na pořadí už nezáleží. Na počátku jsou všechna políčka zaškrtnutá, t.j. všichni kandidáti mají zájem kandidovat na všechna místa.

- *Zamíchat kandidáty*: Pořadí kandidátů musí být vylosováno. Pokud ho komise nevylosovala fyzicky, vylosuje ho stisk tohoto tlačítka (jen jednou).

- *Zahájit sčítání*: Tlačítko pro zahájení zpracování lístků. Pokud je tlačítko zelené, lze zahájit zpracování. Pokud je šedé, ve vyplněném nastavení je nějaký problém. Například:
    - Označení volby je prázdné
    - Počet kandidátů, Počet mandátů, Počet hlasovacích lístků, Mužů maximálně, Žen maximálně nebo Pozic s pořadím není kladné celé číslo
    - Pozic s pořadím je větší číslo než Počet mandátů
    - V omezení pohlaví je některé číslo nevyplněno, A > B nebo B > Pozic s pořadím
    - Jména některých kandidátů se shodují
    - Nejsou připojeni alespoň dva členové komise
    - Jsou vyplněna pohlaví, i když na nich nezáleží, nebo na pohlaví záleží, ale nejsou všechna vyplněna

## !Tlačítko Zahájit sčítání stiskněte až v okamžiku, kdy jsou všichni členové komise připojeni!

Kdo se připojí až po zahájení, má v seznamu členů poznámku *(bez hromádky)*. Aby
mohl zadávat, vraťte volbu tlačítkem *Zpět k nastavení volby* a zahajte ji znovu;
dosud zadané lístky se tím ztratí.

### Průběh volby

Tlačítko *Vytisknout hlasovací lístky* v nastavení volby otevře okno tisku s předvyplněnými lístky; v něm je lze také uložit jako PDF. Lze ho použít, až mají všichni kandidáti vyplněná jména, a tiskněte až po zamíchání nebo vylosování kandidátů. Na stránku A4 se při pěti kandidátech vejde osm lístků na výšku nebo šest na šířku. Dole na každém lístku je prázdné políčko pro komisi: po otevření urny do něj lze napsat písmeno hromádky a číslo hlasu, pod kterým se lístek zadá (např. A7), aby šel při neshodě hromádek snadno najít. Hromádky mají písmena podle pořadí členů komise, aplikace je ukazuje za jménem (*Alice — A*). Lístky musí být při rozdání voličům prázdné a stejné, proto se políčko vyplňuje až po otevření urny.

Dále se ukazuje tabulka "hromádek" a pokroku v jejich sčítání. Každá řádka tabulky odpovídá jednomu
členu komise. Sloupce ukazují pokrok ve vyplnění hlavní a kontrolní hromádky. Indikátor za nimi ukazuje status hromádky:

- šedá: hromádky se teprve zadávají a zatím se neliší
- červená: hromádky se liší
- zelená: hromádky mají stejný počet hlasů a shodný obsah

Hromádky se porovnávají průběžně, jak je členové komise zadávají; nic se neuzavírá ani neotvírá. Jakmile oba členové komise daný hlas zadali a pokračují dalším, objeví se pod řádkem hromádky, které hlasy se liší (např. *Liší se hlasy A2, A7.*), a členové komise je vidí červeně. Pokud jeden chybějící lístek posune všechny další, aplikace podle toho, kolikrát se který hlas v hromádkách vyskytuje, napíše, kolik lístků je ve skutečnosti potřeba upravit, ubrat či přidat. Šedě se tam ukazuje, kdo je napřed (např. *Alice má navíc A5–A17, které Bob zatím nemá.*). Totéž vidí i oba členové komise nad svou hromádkou.

Tlačítko *Uzavřít sčítání* spustí výpočet výsledku volby a zobrazí výsledky. Lze ho stisknout, až u všech hromádek svítí zelená; komise se předtím domluví, že jsou všechny lístky zadané. Shodné hromádky nemusí znamenat, že je vše v pořádku, protože obě mohou mít stejnou chybu. Sčítání nelze uzavřít ani s prázdnou hromádkou. Pokud k ní nejsou žádné lístky, vraťte se k nastavení volby a člena komise odeberte: lístky ostatních zůstanou, pokud odebraný člen nic nezadal, a kontrolu hromádky, kterou měl kontrolovat, převezme ten, kdo kontroloval jeho. Proto sčítání nelze uzavřít také tehdy, dokud má některý lístek chybu v pořadí preferencí (je to překlep, nebo je lístek podle pokynů neplatný a je třeba ho tak označit) nebo je uprostřed hromádky lístek bez vyplnění (označte ho jako prázdný, nebo ho odeberte). Pokud se počet zadaných lístků liší od počtu v nastavení, aplikace při prvním stisknutí upozorní a sčítání se uzavře až dalším stisknutím a potvrzením. Pokud se pak ukáže chyba, tlačítko *Zpět ke sčítání* na stránce s výsledky výsledek zahodí; členové komise hromádky opraví a sčítání se pak znovu uzavře.

### Zpráva o výpočtu

Zpráva o výpočtu popisuje zadání volby, odevzdané hlasy (sbalené, rozbalí se kliknutím), průběh sčítání a na konci zvolené kandidáty. Při volbě s pořadím nebo s genderovými omezeními se sčítá po cyklech, v každém se obsazuje jedno místo; každý cyklus ukazuje graf toku hlasů a pod ním sbalený textový průběh výpočtu. Sbalené části se rozbalují a sbalují kliknutím na jejich nadpis nebo na svislou čáru vedle nich.

- *Obnovit*: spočítá zprávu znovu.
- *Exportovat protokol do PDF*: otevře okno tisku se zprávou o výpočtu, se všemi částmi rozbalenými; jako tiskárnu zvolte „Uložit jako PDF“ (ve Windows „Microsoft Print to PDF“).
- *Exportovat do OpenSTV*: umožňuje uložit hlasovací lístky ve formátu vhodném pro zpracování OpenSTV. Jelikož OpenSTV nemá všechny funkce aplikace STVBallot, tento export je ztrátový, nepřenáší se genderová omezení a nic okolo pozic s pořadím.
- *Exportovat do JSONu*: umožňuje vyplněné lístky uložit pro možnou kontrolu výpočtu: v *Jednoduché volbě bez komise* ho lze načíst tlačítkem *Načíst volbu ze souboru JSON* a volbu znovu spočítat. Tento soubor by měl být součástí dat archivovaných volební komisí z každé volby
- *Exportovat JSON do PDF*: totéž jako PDF k zápisu; text z něj lze zkopírovat do prázdného souboru s příponou .json a ten pak načíst.
- *Přejít k nové volbě*: Umožňuje s připojenými členy komise provést další volbu, všechna nastavení se zachovávají, pouze Označení volby se pro rozlišení zvýší. Aby toto tlačítko nebylo zmáčknuto omylem, aktivuje se až po použití tlačítka *Exportovat protokol do PDF*.
