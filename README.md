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

## Dhigasho toos ah (SMS Agent)

```
Macmiil ──(1) codsi $20 EVC──▶ App
Macmiil ──(2) *712*lambarkaaga*20# ──▶ SIM-ka agent-ka
Taleefanka agent-ka ──(3) SMS "Waxaad $20 ka heshay 61…" ──▶ /api/sms/incoming
Server ──(4) la mid dhig (lambar + lacag) → ansixi → app-ka ✓
```

1. Gal **Admin → Hababka lacagta** oo geli lambarkaaga EVC / Zaad / Sahal.
   *SMS keywords* (tusaale `EVCPlus,192`) iyo *USSD* (`*712*{number}*{amount}#`)
   horay ayaa loo buuxiyay. Hubi inay la mid yihiin kuwa shirkaddaada.
2. Taleefan Android ah oo SIM-yadaas ku jiraan, ku rakib app **SMS forwarder**
   ah (wuxuu u gudbiyaa SMS kasta URL). Gal **Admin → SMS Agent** oo koobiyee:
   - URL: `https://domain-kaaga/api/sms/incoming?key=FURAHA`
   - Method `POST`, body JSON: `{"from": "%from%", "text": "%text%"}`
     (magacyada `sender`/`message`/`body` sidoo kale waa la aqbalaa)
3. Ku tijaabi foomka "Tijaabi SMS" ee admin-ka.

Sida loo xiro SMS-ka iyo codsiga:
- Habka waxaa lagu gartaa diraha/erayada SMS-ka; lacagta = `$` ugu horreeya;
  lambarka = lambarka ugu horreeya ee 6x/7x/9x (`061…`, `25261…`); TID = qoraalka `Tix:`/`TID:`.
  EVC Plus SMS-keeda TID ma laha, sidaas darteed aqoonsiga waxaa laga sameeyaa `Tar:` (waqtiga) + lambarka diraha.
- SMS-ka waxaa lala xiriiriyaa codsi *sugaya* oo isku hab, isku lambar iyo isku
  lacag ah (muddada `sms_match_window_minutes`). Haddii lacagtu ka duwan tahay
  laakiin lambarkaas codsi kaliya leeyahay, waxaa lagu shubayaa lacagta dhab
  ahaan la helay.
- Haddii SMS-ku codsiga ka horreeyo, codsiga ayaa isla markiiba la dhammeeyaa.
- SMS labanlaab ah ama TID horay loo isticmaalay → lama shubayo mar labaad.
- SMS lacag bixis ah ("u dirtay") waa la iska dhaafaa.
- SMS aan la xirin waxay ka muuqdaan admin-ka → **Ku xir** (gacan).

La bixidda weli gacanta ayaa lagu ansixiyaa (lacag dirid toos ah waxay u
baahan tahay API ganacsi).

Admin-ku wuxuu kaloo maamuli karaa: isticmaalayaasha (xanib/fur, password,
hagaajinta haraaga), hababka lacagta (lambarkaaga, khidmad, min/max, fur/xir,
midab, logo), ogeysiisyada guud, iyo dejinta (WhatsApp, magaca app-ka, dhibcaha).

## Tijaabo

```bash
npm test
```

## Xusuusin muhiim ah

- Dhigashada mobile money waxaa xaqiijiya SMS Agent-ka; dhigashada akoonada
  sharadka iyo dhammaan la bixidda weli gacanta ayaa lagu ansixiyaa.
- Furaha agent-ka (`agent_key`) qof kale ha arkin — qof haysta wuxuu been
  abuuri karaa SMS. Isticmaal HTTPS. Haddii server-ku proxy ka dambeeyo, deji
  `TRUST_PROXY=1`.
- Logo-yada shirkadaha lama raacin. Ku dar kaliya kuwa aad oggolaansho u haysato.
- Hubi shuruucda dalkaaga ee la xiriirta adeegyada lacagta iyo sharadka kahor
  intaadan si rasmi ah u furin.
