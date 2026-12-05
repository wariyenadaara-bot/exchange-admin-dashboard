# Exchange Wallet + Admin Dashboard

App boorso (wallet) ah oo isticmaalayaashu ku dhigtaan ama kala baxaan lacag
iyagoo isticmaalaya **EVC Plus, Sahal, Zaad** iyo akoonada sharadka
(1xBet, Melbet, Betwinner, Linebet, WinWin, BetAndYou), iyo **admin dashboard**
lagu ansixiyo codsiyada.

## Bilow

```bash
npm install
ADMIN_PHONE=252610000000 ADMIN_PASSWORD=beddel-tan npm start
```

- App-ka isticmaalaha: http://localhost:3000
- Admin: http://localhost:3000/admin

Haddii aadan dejin `ADMIN_PASSWORD`, password random ah ayaa la sameynayaa oo
console-ka lagu qorayaa marka ugu horreysa. Xogta waxay ku kaydsantahay
`data/app.db` (SQLite, waxaa loo baahan yahay Node 22.5+).

## Sida ay u shaqeyso

| Tallaabo | Waxa dhaca |
|---|---|
| **Dhigasho** | Isticmaaluhu wuxuu lacagta u diraa lambarkaaga (EVC/Zaad…) ama wuxuu geliyaa withdraw code-ka akoonka sharadka, kadibna wuxuu gudbiyaa ID-ga macaamilka. Codsigu wuxuu noqdaa *sugaya*. Marka admin-ku ansixiyo, lacagta (khidmadda laga jaray) ayaa haraagiisa lagu shubaa. |
| **La bixid** | Lacagta waxaa loo wareejiyaa **Xaniban** inta admin-ku go'aan ka gaarayo. *Ansixi* = admin-ku lacagta ayuu u diray; *Diid* = lacagta waa loo celiyaa. |
| **Dhibco** | $1 kasta oo la dhammeeyo = dhibco (la beddeli karo). Dhibcaha waxaa loo beddeli karaa lacag. |
| **Promocode** | Qof walba wuxuu leeyahay code. Qofka isticmaala marka uu sameeyo dhigashadiisa koowaad, qofkii casuumay wuxuu helayaa dhibco. |

Admin-ku wuxuu kaloo maamuli karaa: isticmaalayaasha (xanib/fur, password,
hagaajinta haraaga), hababka lacagta (lambarkaaga, khidmad, min/max, fur/xir,
midab, logo), ogeysiisyada guud, iyo dejinta (WhatsApp, magaca app-ka, dhibcaha).

## Tijaabo

```bash
npm test
```

## Xusuusin muhiim ah

- Lacagta weli si toos ah (API) uguma xirna EVC/Zaad ama boggaga sharadka;
  admin-ka ayaa gacanta ku hubiya oo ansixiya. Isku xirka tooska ah wuxuu u
  baahan yahay akoon ganacsi (tusaale WaafiPay merchant API) iyo akoon agent.
- Logo-yada shirkadaha lama raacin. Ku dar kaliya kuwa aad oggolaansho u haysato.
- Hubi shuruucda dalkaaga ee la xiriirta adeegyada lacagta iyo sharadka kahor
  intaadan si rasmi ah u furin.
