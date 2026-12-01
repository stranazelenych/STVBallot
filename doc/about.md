## O aplikaci

STVBallot má tři základní způsoby užití:

1. *Člen komise*: V tomto módu se v aplikaci pouze přepisují hlasovací lístky, pro jeho fungování je nutná aktivní a přes síť dosažitelná aplikace běžící v módu *Předseda komise*
1. *Předseda komise*: V tomto módu se nastavují jména kandidátů, vlastnosti volby, pomocí instancí běžících v módu *Člen komise* se načítají hlasovací lístky a provede finální výpočet výsledků volby
1. *Jednoduchá volba bez komise*: Zjednodušený mód, ve kterém nedochází k síťové komunikaci. V aplikaci lze všechno jak nastavit, tak zadat lístky a spustit finální výpočet. Nabízí se jen na počítači, kde program běží, ne na zařízeních připojených přes síť.

Volbu uloženou tlačítkem *Exportovat do JSONu* lze v *Jednoduché volbě bez komise* načíst tlačítkem *Načíst volbu ze souboru JSON* a znovu spočítat.

Pro zájemce jsou ke stažení <a href="https://github.com/losomo/STVBallot" target="_blank">zdrojové kódy aplikace</a>

Kontakt na autora: <a href="mailto:vaclav.novak@zeleni.cz" target="_blank">vaclav.novak@zeleni.cz</a>
