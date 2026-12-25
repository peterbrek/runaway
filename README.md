# Runaway

Futós app a BH futópadhoz: megosztott GPX-útvonalakon futsz, a térképen látod, hol tartasz, és a gép emelkedője az útvonal magasságát követi.

## App

**Cím:** https://peterbrek.github.io/runaway/ (Bluefy böngészőben)

Kipróbálás futópad és pulzusmérő nélkül, bármelyik böngészőben: **https://peterbrek.github.io/runaway/demo/** (szimulált gép és pánt). A demó az első oldalon vár: a **Csatlakozás a futópadhoz** gombbal csatlakozol a szimulált géphez, mintha először nyitnád meg az appot. Ha a demó címéhez hozzáírod, hogy `&running`, a szimulált gép már megy, amikor az app csatlakozik. A **Demó beállítások** gombbal gyorsítható az idő (1–30×), feljebb vagy lejjebb tolható a szimulált pulzus, hogy látszódjon a zónatartás, és itt vannak a szimulált futópad sebesség- és emelkedőgombjai is (a valódi gépen ezt a gép gombjaival állítod). A demó futásai külön tárolódnak, nem kerülnek a táblázatba.

**Indításkor az app rögtön csatlakozik a futópadhoz.** Ha a Bluefy már ismeri a gépet, választó nélkül csatlakozik; ha a gép nincs bekapcsolva, pár másodpercenként újra próbálja. Először (vagy ha a böngésző nem emlékszik a gépre) a **Csatlakozás a futópadhoz** gombbal kell kiválasztani a `PAFERS_…` eszközt. Amíg nincs kapcsolat, az app csak ezt a képernyőt mutatja; ha futás előtt megszakad, ide tér vissza, és újracsatlakozás után ott folytatod, ahol tartottál.

**Ha a futópad már megy, amikor csatlakozik** (a gépen indítottad a futást), az app rögtön a futás képernyőre ugrik, bemelegítés nélkül, a gép sebességével. Az app ettől a pillanattól méri a távot és az időt. Közben magától csatlakozik az ismert pulzusmérőhöz is, és ha legutóbb zónatartással futottál, amint megjön a pulzus, bekapcsolja a zónatartást a legutóbbi beállításokkal. Ha a gép legfeljebb a tempós séta sebességével megy, szabad sétának veszi, különben szabad futásnak; ha a sétát a gépen futásra gyorsítod, átvált szabad futásra.

Utána lépésről lépésre:

1. **Program:** Szabad séta vagy Szabad futás. Az útvonal futása egyelőre nem választható (hamarosan).
2. **Zónatartás:** az app magától csatlakozik a pulzusmérőhöz (az egyszer már használt pántodhoz koppintás nélkül). Ha sikerült, három szint közül választasz: **Könnyű**, **Közepes** vagy **Erős**, és a koppintással rögtön indul a futópad. Az **Indulás zónatartás nélkül** gomb mindig működik, akkor is, ha a pulzusmérő nem csatlakozott vagy még csatlakozik; ha van pulzusadat, futás közben látszik.

Minden program bemelegítéssel kezdődik (nem ugorható át), és a **Végeztem · levezetés** gomb után levezetéssel ér véget, a végén megáll a gép.

**Beállítások** (fogaskerék fent): a futótempó és a legnagyobb sebesség, a sétatempó és a tempós séta sebessége, max. pulzus, a bemelegítés és a levezetés hossza és sebessége (külön futáshoz és sétához). Ezeket egyszer állítod be.

Futás után az app a programválasztóra áll vissza.

**A futások a Google-táblázatba kerülnek.** A telefon csak addig tartja meg a futást, amíg fel nem töltötte (pl. ha épp nincs net, később újra próbálja). Az összekötés: a Zónatartás oldal alján az **Összekötés**, oda kell beilleszteni a táblázat hozzáférési linkjét (vagy megnyitni a linket a Bluefyban). A beállítás lépései: [Google Drive és táblázat](#google-drive-és-táblázat). Ugyanott látszik, hogy össze van-e kötve.

**Pulzusmérő:** bármilyen szabványos Bluetooth-os mellkaspánt (pl. Polar H7, H10). A Zónatartás lépésben a **Csatlakozás a pulzusmérőhöz** gombbal választod ki, legközelebb a nevével kínálja. Futás közben a pulzus a sebesség és az emelkedő mellett látszik, a zóna színével. A demóban egy szimulált pánt van (`&hr=15` megemeli a pulzusát).

**Zónatartás** (Könnyű / Közepes / Erős). Ha a pulzus kb. 15 másodpercig a zónán kívül van, az app állít egyet, és fél percet vár. Hogy mit állít, a programtól függ:

| Program | Főleg (öt állításból négy, 80 %) | Ritkábban (minden ötödik, 20 %) | Határ |
|---|---|---|---|
| Szabad futás | sebesség, 0,5 km/h-s lépések | emelkedő, 1 %-os lépések | a beállított legnagyobb sebesség (alapból a gép maximuma, 16 km/h), lefelé 5 km/h |
| Szabad séta | emelkedő, 1 %-os lépések, 12 %-ig | sebesség, 0,5 km/h-s lépések | a tempós séta sebessége (alapból 6,5 km/h) fölé soha, lefelé 3,5 km/h |
| Útvonal futása (később) | csak a sebesség | – | az emelkedőt az útvonal adja |

Ha az egyik már nem mehet tovább (pl. sétánál 12 % az emelkedő), a másikat állítja. Ha messze a zóna alatt vagy, az emelkedőt 2 %-kal emeli; a maximális zónában hamarabb és nagyobbat lép vissza. Ha négy egymás utáni nehezítésre sem emelkedik a pulzus, nem nehezít tovább, és szól, hogy nézd meg a pántot (rosszul álló vagy száraz pánt hibásan alacsony pulzust mérhet).

A zónák a max. pulzusból számolódnak (nagyon könnyű 50–60 %, könnyű 60–70 %, közepes 70–80 %, erős 80–90 %, maximális 90–100 %). Ha a gépen kézzel állítasz sebességet vagy emelkedőt, onnan folytatja. A zónasávra koppintva a zónatartás szünetel. Ha a pánt jele kiesik, a sebesség marad.

**Bemelegítés és levezetés:** a bemelegítés 3/5/10 perc, utána az app a futó- vagy sétatempóra vált, és indul az edzés. A levezetés 3/5 perc lassú sebességgel, emelkedő nélkül, aztán megállítja a gépet. Szabad sétánál és futásnál mindkettő beleszámít a távba, az időbe és a szintbe; az edzés a levezetés végén kerül a táblázatba. Az átlagpulzus és a zónában töltött idő csak a fő részre vonatkozik. Útvonal futásánál egyik sem számít bele, hogy az útvonal ideje összehasonlítható maradjon.

**Futás közbeni képernyő (szabad séta és futás):** felül a sebesség, az emelkedő és (ha van adat) a pulzus, alatta a zónatartás blokkja, alatta a megtett táv és az idő, legalul a tempó (az edzés átlaga) és a megmászott szint, mind külön dobozban. Amikor az app állít valamit, az a doboz színes keretet kap, és a zónatartás blokkja kiírja, mit és miért; különben azt mutatja, mennyi időt voltál a zónában. Bemelegítés alatt az idő helyén a visszaszámlálás megy. Az útvonal futásának képernyője más (térképpel), az később készül el.

**Levezetés és edzés vége (szabad séta és futás):** a levezetés ugyanúgy néz ki, mint a bemelegítés: az idő helyén visszaszámlálás, a végén megáll a gép. Utána ugyanez a képernyő marad, a zónatartás helyén a pulzus összesítőjével (átlag, max, idő zónánként), alatta a teljes táv és idő. A **Tovább** gomb viszi a jutalom képernyőre: az új jelvények egyenként, nagyban, pörögve robbannak be, utána váltakoznak. Ha nincs új jelvény, egy **Mai érem** jön abból, amiben az edzés erős volt (Zónamester, Hegymenet, Kitartó, Jó hét, vagy egyszerűen Megcsináltad); ez csak aznapra szól, a gyűjteménybe nem kerül. Alatta az új egyéni csúcsok és a részidők.

**Szünet:** ha megállítod a gépet (az appban vagy a gépen), és újraindítod, az app visszaáll a szünet előtti sebességre és emelkedőre. Szünet közben a képernyő kiírja, mire áll majd vissza, a **Végeztem** gomb pedig levezetés nélkül zárja le az edzést. Folytatás után 90 másodpercig a zónatartás nem nehezít, hogy a pulzus utolérje a terhelést (könnyíteni közben is tud).

**Ha a gépen állítod le, és nem nyomod meg a Végeztem gombot:** az edzés nem vész el. Az app menet közben félpercenként és megálláskor eltesz egy mentést (100 méter fölött), és a következő megnyitáskor befejezett edzésként kerül a táblázatba.

**Szint útvonal nélkül:** szabad futásnál és sétánál a megmászott métert a gép emelkedőjéből és a megtett távból számolja, ez is beleszámít a jelvényekbe. A naplóban „Szabad futás”, illetve „Szabad séta” néven szerepelnek.

**Csúcs-szellem:** ha az útvonalon (ugyanazon az emelkedő-beállításon) van már célba ért futásod, a térkép bal felső sarka mutatja, hány másodperccel jársz a legjobb időd előtt (zöld) vagy mögött (narancs), és egy zöld karika jelzi a térképen, hol tartana a csúcsfutásod.

**Célba értél képernyő (útvonalnál):** az idő, és hogy pályacsúcs lett-e (az eddigi legjobbadhoz képest, ugyanazon az emelkedő-beállításon), első teljesítés vagy hányadik legjobb időd. Alatta táv, tempó, szint, legjobb km, a tempó szerint színezett útvonal, pulzus (átlag, max, idő zónánként, hányszor állított a zónatartás), az új jelvények, az új egyéni csúcsok és a kilométerenkénti részidők.

**Jelvények** (a kezdőképernyő alján): 25 jelvény négy csoportban. **Táv** (összesen 10–2 500 km), **Szint** (250–5 000 m és az Everest, a gép emelkedője szerint megmászott méter), **Útvonalak** (első útvonal, pályacsúcs, 5 pályacsúcs, 10 km-es útvonal végig, 5 és 10 különböző útvonal), **Csúcsok és sorozatok** (5 km, 10 km és félmaraton egyben, 3 és 8 hét egymás után legalább egy futással, 12 futás egy hónapban). Itt vannak az egyéni csúcsok (leggyorsabb 1, 5 és 10 km, leghosszabb futás, legtöbb szint) és az útvonal-csúcsok is. Mindent a futásnaplóból számol, külön nem tárol semmit.

Felépítés: `js/treadmill.js` (Pafers Bluetooth-protokoll), `js/hr.js` (Bluetooth-os pulzuspánt, zónák), `js/route.js` (GPX beolvasás, 10 m-es mintavétel, meredekség), `js/cloud.js` (kapcsolat a Google-táblázattal), `js/badges.js` (jelvények, egyéni és útvonal-csúcsok), `js/reward.js` (jutalom képernyő: animáció, mai érem), `js/app.js` (képernyők, térkép, emelkedő-vezérlés, útvonalválasztó), `apps-script/Code.gs` (a táblázat szkriptje), `vendor/leaflet/`, `vendor/maplibre/`.

Térkép: vektoros OpenStreetMap-csempék a tiles.versatiles.org-ról (nem kell hozzá kulcs), MapLibre rajzolja, ezért retina kijelzőn is éles. A stílus a `terkep-stilus/sotet.json` (sötét, fekete-fehér, magyar nevek), a `tools/terkep-stilus.mjs` generálja. Ha a telefon nem tud WebGL-t, vagy a stílus nem töltődik be, az app az OpenStreetMap saját képcsempéire vált (próbához: `?raster`).


## Frissítés

Az app mindig a legújabb változattal fut:
- **Induláskor** először megnézi, van-e újabb változat fent. Ha van, azzal töltődik be, és csak utána csatlakozik a futópadhoz.
- **Háttérből visszatérve:** ha a Bluefy legalább egy percig a háttérben volt, és közben új változat került fel, újratölt.
- **Futás közben soha:** futás, levezetés vagy az eredmény képernyő alatt nem tölt újra, hanem megvárja, amíg visszajössz a kezdőlapra.
- A Hibakeresés első sora mutatja, melyik változat fut.

Ehhez a `version.json` tartalmazza a legutóbbi kiadás azonosítóját. **Feltöltés előtt mindig futtasd: `node tools/kiadas.mjs`.** Ez új azonosítót ír a `version.json`-ba és az `index.html`-be, és minden saját JS-fájl hivatkozását erre állítja, így a böngésző biztosan az új fájlokat tölti le.

## Google Drive és táblázat

Az útvonalak egy Drive-mappából jönnek, a futások egy Google-táblázatba kerülnek. Ehhez egyszer be kell állítani egy kis Google-szkriptet, ugyanúgy, mint a Fonalnál.

### 1. Táblázat és szkript

1. Hozz létre egy üres Google-táblázatot (pl. `sheets.new`), és nevezd el „Runaway”-nek.
2. **Bővítmények › Apps Script** (Extensions › Apps Script).
3. A `Code.gs` tartalmát cseréld le erre: [apps-script/Code.gs](apps-script/Code.gs) (a **Raw** gombbal könnyű kijelölni), és ments.
4. A felső függvényválasztóban legyen kiválasztva a `setup`, és nyomd meg a **Futtatás** gombot.
   - A Google engedélyt kér a táblázathoz és a Drive-hoz. Mivel ez a saját szkripted, megjelenik az „ellenőrizetlen alkalmazás” figyelmeztetés: **Speciális › Ugrás a(z) … oldalra**, majd **Engedélyezés**.
   - Létrejön a **Futások** és az **Útvonalak** lap, a hozzáférési kulcs, és a Drive-od gyökerében a **Runaway útvonalak** mappa.
5. **Telepítés › Új telepítés** (Deploy › New deployment), típusnak válaszd a **Webalkalmazást**.
   - **Végrehajtás mint:** Én (Execute as: Me)
   - **Hozzáférés:** Bárki (Who has access: Anyone)
   - **Telepítés** után másold ki a `…/exec` végű címet.

A „Bárki” csak azt jelenti, hogy a Google nem kér belépést. Kulcs nélkül a szkript nem ad ki adatot.

### 2. Link a telefonra

1. Töltsd újra a táblázatot. Megjelenik a **Runaway** menü.
2. **Runaway › Címek beállítása:** először a webalkalmazás `/exec` címe, utána az app címe (üresen hagyva `https://peterbrek.github.io/runaway/`).
3. Megjelenik a link. Küldd át magadnak (pl. Jegyzetekbe), másold ki, és illeszd be a **Bluefy** címsorába. Az app megjegyzi, utána a sima címen is a táblázatodat használja.
   - Másik út: az appban **Útvonalak**, és a linket a „Kösd össze a Google Drive-val” mezőbe illeszted.

Aki ismeri a linket, látja az útvonalaidat, és futást írhat a naplóba. Ha rossz kezekbe kerül: **Runaway › Új hozzáférési kulcs**, és az új linket nyisd meg a Bluefyban.

### 3. Útvonalak a mappába

- A GPX-fájlokat a **Runaway útvonalak** mappába tedd. iPhone-on: Google Drive app › a mappa › **+** › **Feltöltés** (a Fájlok appból, pl. a Stravából letöltött fájlt).
- Az appban **Útvonalak** › frissítés gomb. Az első beolvasás minden fájlt átnéz, ez fél percig is eltarthat; utána csak az új vagy módosult fájlokat olvassa.
- Az útvonal neve a GPX-ből jön, ha nincs benne, a fájlnévből. Az **Útvonalak** lap **Név** oszlopában átírhatod.
- A választott útvonal a telefonon is megmarad (az utolsó ötöt tárolja), így térerő nélkül is elindul.
- Másik mappát a **Runaway › Másik útvonalmappa választása** menüben adhatsz meg.

### A táblázat

A fejlécek szövegét ne írd át, mert a szkript ezek alapján olvas. Az oszlopok sorrendje szabadon változtatható.

**Futások** (soronként egy futás, az app írja):

| Oszlop | Tartalom |
|---|---|
| ID | Rejtett, a futás azonosítója. Ezzel szűri ki, ha ugyanazt a futást kétszer küldené. |
| Dátum | A futás kezdete. |
| Útvonal, Útvonal ID | Az útvonal neve; az azonosító rejtett. |
| Emelkedő | Ki, 50 % vagy 100 %. A csúcsok csak azonos beállításon belül számítanak. |
| Táv (km), Idő, Tempó (/km), Szint (m) | A futás adatai. A szint a gép emelkedője szerint megmászott méter. |
| Célba ért | igen, ha végigfutottad az útvonalat; szabad futás vagy szabad séta, ha útvonal nélkül mentél. |
| Útvonal hossza (km) | A teljes útvonal. |
| Részidők (mp/km) | Kilométerenkénti idők másodpercben. |
| Átlagpulzus, Max pulzus | Pulzuspánttal futva. |
| Pulzuszónák (mp) | Z1–Z5-ben töltött másodpercek. |
| Zónatartás | Melyik zónában tartott, és hányszor lassított, gyorsított. |
| Idő (mp), Tempócsíkok | Rejtett: pontos idő és 50 méterenkénti tempó a térkép színezéséhez. |

**Útvonalak** (a szkript tölti ki a mappa GPX-eiből): ID, Név, Fájl, Táv (km), Szint (m), Magasság, Forrás (pl. Strava), Módosítva, Feltöltve, és rejtve az alakzat és a magasságprofil a kártyákhoz.

### Ha később új `Code.gs`-t kapsz

A pulzusadatokhoz a 2-es verziójú `Code.gs` kell. A régi szkripttel is megy minden, csak a pulzus nem kerül a táblázatba (a telefonon megmarad).

Csere az Apps Scriptben, mentés, majd **Telepítés › Telepítések kezelése**, a ceruza ikon, a verziónál **Új verzió**, és **Telepítés**. Így a cím és a link nem változik.

### Ha nem működik

- **„A webalkalmazás nem adatot küldött”:** a telepítésnél a Hozzáférés nem „Bárki”, vagy még a régi kód fut. Nézd meg a beállítást, és csinálj **Új verziót**.
- **„Nincs hozzáférés”:** a kulcs megváltozott. Nyisd meg az új linket (**Runaway › Hozzáférési link**).
- **„Ehhez frissíteni kell a Code.gs-t”:** az app újabb, mint a szkript. Cseréld le a `Code.gs`-t, majd **Új verzió**.
- **„A szkript nem táblázathoz tartozik”:** a szkriptet nem a táblázatból hoztad létre. Nyisd meg a táblázatot, és onnan a **Bővítmények › Apps Script** menüvel készítsd el újra.
- **Egy útvonal kártyáján „Hiba”:** a fájl nem olvasható GPX-ként. Javítsd vagy töröld a mappából.
- **A futás „később tölti fel”:** nem volt kapcsolat a táblázattal. Az app a következő megnyitáskor vagy az Útvonalak frissítésekor újra próbálja; addig a telefonon marad.

## Bluetooth-teszt

Mielőtt az app fejlesztése elindul, a `teszt/` mappában lévő oldal ellenőrzi, hogy a telefon tud-e csatlakozni a futópadhoz.

**Cím:** https://peterbrek.github.io/runaway/teszt/

Csak a **Bluefy** böngészőben működik, mert az iPhone-os Safari nem támogatja a Web Bluetooth-t.

1. Az nRF Connect és a gép saját appja legyen bezárva.
2. **Csatlakozás a futópadhoz**, majd válaszd a `PAFERS_…` eszközt.
3. Indíts lassú sétát, és vesd össze a sebességet és az emelkedőt a gép kijelzőjével.
4. Próbáld ki az 1 %, 2 %, 0 % gombot (biztonsági kulcs legyen rajtad). A teszt a sebességhez nem nyúl.
5. Öt percig ne nyúlj a telefonhoz: ébren marad a képernyő?
6. Zárold le a telefont fél percre, oldd fel: újracsatlakozik?
7. **Napló másolása**, és a szöveget küldd el Claude-nak.

A Pafers protokoll leírása a nyílt forráskódú [qdomyos-zwift](https://github.com/cagnulein/qdomyos-zwift/tree/master/src/devices/paferstreadmill) projektből származik.
