# Runaway

Futós app a BH futópadhoz: megosztott GPX-útvonalakon futsz, a térképen látod, hol tartasz, és a gép emelkedője az útvonal magasságát követi.

## App

**Cím:** https://peterbrek.github.io/runaway/ (Bluefy böngészőben)

Kipróbálás futópad nélkül: https://peterbrek.github.io/runaway/?demo (szimulált gép; `&x=20` gyorsítja az időt).

1. **Csatlakozás** → válaszd a `PAFERS_…` eszközt. Legközelebb a **Gyors újracsatlakozás** gomb választó nélkül csatlakozik.
2. Útvonal: a beépített **Mintaútvonal** vagy **Másik GPX megnyitása** (pl. Stravából letöltött fájl).
3. Emelkedő-követés: Ki / 50 % / 100 %.
4. **Indulás**, majd a Start gomb elindítja a futópadot. A szünet a gépet is megállítja; befejezéshez tartsd lenyomva.

Felépítés: `js/treadmill.js` (Pafers Bluetooth-protokoll), `js/route.js` (GPX beolvasás, 10 m-es mintavétel, meredekség), `js/app.js` (képernyők, térkép, emelkedő-vezérlés), `routes/` (mintaútvonalak), `vendor/leaflet/`.

A mintaútvonal (Normafa – Erzsébet-kilátó) kézzel rajzolt: a térképen közelítő, a magasság valós nagyságrendű (477–527 m).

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
