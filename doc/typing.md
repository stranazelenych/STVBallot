## Člen volební komise: zadávání hlasovacích lístků

### Připojení člena komise

Člen komise se připojí jedním z těchto způsobů:

1. Otevře v prohlížeči odkaz od předsedy, vyplní své jméno a stiskne *Připojit*.
1. Otevře aplikaci (na serveru její adresu), vyplní jméno, stiskne *Člen komise* a zadá kód volby od předsedy.
1. V místní síti si spustí program `stvballot`, vyplní jméno, stiskne *Člen komise* a zadá kód volby. Program sám najde počítač předsedy.

Na diakritice, velkých písmenech, mezerách ani pomlčkách v kódu nezáleží. Pokud předseda volbu ještě
nezahájil, objeví se *Volba zatím nebyla nalezena, zkouším to znovu…*
a aplikace se připojí, jakmile to půjde. Bez serveru, tj. v místní síti, nabídne aplikace
spuštěné volby v seznamu *Nalezené volby*, takže kód nemusíte opisovat. Tlačítkem
*Zpět na úvodní obrazovku* (nebo tlačítkem Zpět v prohlížeči) se vrátíte na
úvodní obrazovku, která pak nabídne pokračovat v této volbě.

Po úspěšném připojení okno zšedne a objeví se nápis *Čekám na zadání*. Jakmile předseda komise stiskne *Zahájit sčítání*, měl by se aktivovat vyplňovací formulář.

Před zahájením volby lze změnit jméno tlačítkem *Změnit jméno* nebo z volby
odejít tlačítkem *Odejít z volby* (nebo tlačítkem Zpět v prohlížeči), aplikace se nejdřív zeptá. Úvodní obrazovka pak nabídne se do volby vrátit, i pod jiným jménem; vraťte se ale dřív, než předseda zahájí sčítání. Během
sčítání tlačítko Zpět v prohlížeči nic nedělá.

### Ovládací prvky kolem vyplňování

Je třeba věnovat pozornost vyklápěcímu seznamu vlevo nahoře. Ten má dvě položky.

1. Svoji hromádku, označenou jménem člena komise a písmenem hromádky (*Alice — A*).
1. Kontrolní hromádku, označenou *Kontrola:*, jménem člena komise, jehož hromádku kontroluje, a písmenem jeho hromádky. Přiděluje ji aplikace při zahájení volby.

**Na začátku je třeba vybrat hlavní hromádku**. Po jejím vyplnění si musí člen komise říct členu komise uvedenému v kontrolní hromádce, aby mu předal svoji hromádku lístků ke kontrole. Komu bude svoji hromádku předávat, člen komise v aplikaci nevidí, musí počkat, až ho také někdo vyzve k předání.

Lístky zadávejte v tom pořadí, v jakém leží, kontrolní hromádku ve stejném pořadí jako její vlastník: aplikace porovnává hromádky hlas po hlasu. Hlasy jsou číslovány písmenem hromádky a pořadím (A1, A2, …), stejně jako je může komise napsat na papírové lístky. Pokud se hromádky liší, předseda je znovu otevře a lišící se hlasy se ukážou červeně. Když v hromádce uprostřed chybí nebo přebývá lístek, otevřete tlačítkem *Odebrat nebo přidat hlas uprostřed…* okno, zadejte číslo hlasu (stačí 7 i A7; předvyplněné je číslo zvýrazněného lístku) a hlas odeberte, nebo za něj přidejte prázdný, který se pak vyplňuje klikáním na jména.

Tlačítko *Začít znovu* smaže všechny lístky z aktuální hromádky. Normálně by nemělo být potřeba.

Tlačítko *+* přidá prázdný lístek, tlačítko *−* smaže poslední lístek, např. když omylem začnete nový. U neplatného nebo prázdného hlasu se pořadí kandidátů zašedí a nelze ho vyplnit; zaškrtnout lze jen jedno z obou políček.

Na klávesnici přidá lístek „+“ nebo „,“ a smaže poslední lístek „−“ nebo „.“. Mezerník v políčku kandidáta mu dá další pořadí v daném lístku. Mezi políčky se lze pohybovat šipkami nebo tabulátorem. Lístek, ve kterém je kurzor, se zvýrazní a klikání na jména kandidátů vyplňuje ten; po „+“ nebo „−“ se zvýrazní poslední lístek.

Tlačítko *Exportovat lístky* uloží lístky hromádky v pořadí zadání do souboru JSON, tlačítko *Importovat lístky* je zase načte. Hodí se, když předseda vrátí volbu do nastavení: tím se zadané lístky smažou, ale po novém zahájení je lze načíst zpět.

Tlačítko *Uzavřít tuto hromádku* označí danou hromádku jako kompletně zadanou. Po jeho stisknutí není možné dělat úpravy hromádky. Opětovně úpravy povolit může předseda.

Tlačítko *Export protokolu* umožňuje uložit vyplněnou hromádku jako HTML soubor pro kontrolu nebo jako doklad, co daný člen komise vyplnil.

V případě, že kontrolní hromádka se neshoduje s hlavní, jsou problematické lístky označeny tučným číslem lístku (pod sloupcem).

### Zadání lístků

V oblasti zadání lístků jsou vlevo tlačítka se jmény kandidátů a pod nimi tlačítko + pro přidávání nových lístků. Každému hlasovacímu lístku odpovídá jeden sloupec. Sloupce jsou nahoře číslovány pro lepší zpětnou kontrolu. Pokud je detekována neshoda na některém lístku. Jeho číslo se objevuje tučně.

Hlasovací lístek lze zadat dvěma základními způsoby:

1. myší: kliknutím na jméno, které má preferenci 1, pak na jméno, které má preferenci 2, atd. Tímto způsobem se do posledního sloupce vyplňují po řadě daná čísla. Pro vyplnění dalšího lístku je možné buď kliknout na tlačítko +, nebo pokud nejpreferovanější kandidát z dalšího lístku byl uveden i na právě vyplněném, je možné prostým kliknutím na jeho jméno začít vyplňovat nový lístek.
1. klávesnicí: Je možné přímo zadávat čísla do jednotlivých buněk.

Nad sloupcem je kontrolní nápis *ok*, který se změní v případě, že lístek není zadán korektně (t.j. nejde o souvislou řadu přirozených čísel začínající jedničkou). Pokud je chyba v samotném hlasovacím lístku, je nutné ho označit jako *Neplatný*. V takovém případě není třeba u takového lístku čísla vyplňovat, protože se na ně stejně nebere ohled.

Prázdné lístky je vždy nutné označit jako *Prázdný*, nestačí nechat čísla nevyplněná.

### Řešení problémů

Při problémech s připojením v místní síti je dobré zjistit, zda spojení s počítačem předsedy nebrání firewall.

Pokud se po nějakém problému nedaří členu komise připojit, může pomoci znovu načíst stránku (F5).

Pokud během vyplňování dojde k přerušení spojení, například někdo omylem překousne kabel, zavře okno aplikace nebo vytáhne router ze zásuvky, je možné se znovu k předsedovi připojit a pokračovat v rozdělané práci, při připojování je však třeba zadat *naprosto shodné* jméno člena komise jako při prvním přihlášení. Ve stejném prohlížeči si aplikace jméno pamatuje a po otevření odkazu se připojí sama. Když se odpojí předseda komise, aplikace to oznámí. Zadané lístky se mu pošlou, až se vrátí, do té doby záložku nezavírejte.

Pokud dojde k výpadku routeru, může se změnit adresa předsedy a jeho odkaz přestane fungovat. Pak stačí zadat kód volby ve spuštěném programu `stvballot`, nebo si od předsedy vzít nový odkaz.

Pokud u některého člena komise přetrvávají problémy s připojením (stalo se nám, že se přeneslo vždycky jen prvních 12 lístků a další ne), je možné se nouzově připojit pod stejným jménem z jiného stroje nebo dokonce ze stroje jiného člena komise. Aplikaci je možné otevřít ve více záložkách prohlížeče a tak je možné na jednom stroji zpracovávat i víc hromádek.
