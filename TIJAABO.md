# Sida loo tijaabiyo (EVC Plus kaliya)

Waxaad u baahan tahay:

- **Taleefan A (agent)**: Android, waxaa ku jira SIM-ka EVC ee lacagta lagu helayo. Server-ka iyo SMS forwarder-ka ayaa ku shaqeynaya.
- **Taleefan B (macmiil)**: taleefan kale oo EVC leh, si aad uga dirto lacag yar ($0.10).

Kombiyuutar looma baahna.

---

## Tallaabada 1: Server-ka ku shid Taleefan A (Termux)

1. Ka soo deji **Termux** F-Droid (https://f-droid.org/packages/com.termux/). Nooca Play Store-ka waa duug.
2. Fur Termux oo qor amarradan midba mar:

```sh
pkg update -y && pkg install -y nodejs git
git clone https://github.com/wariyenadaara-bot/exchange-admin-dashboard
cd exchange-admin-dashboard
git checkout claude/maxaad-ku-aragty-github-ntphrg
npm install
termux-wake-lock
ADMIN_PHONE=111111 ADMIN_PASSWORD=admin12345 npm start
```

3. Waa inaad aragtaa:
```
App:   http://localhost:3000
Admin: http://localhost:3000/admin
```
Termux-ka ha xirin. Kaliya u gudub app kale.

Marka dambe, si aad dib ugu shiddo:
`cd exchange-admin-dashboard && git pull && npm start`

---

## Tallaabada 2: Deji admin-ka (browser-ka Taleefan A)

1. Fur **http://localhost:3000/admin**, kadibna ku gal lambarka `111111` iyo password-ka `admin12345`.
2. Tag **Hababka lacagta**, kadib **EVC PLUS**, kadib **Wax ka beddel**:
   - **Lambarkayaga**: geli lambarka EVC ee Taleefan A (tusaale `615000000`).
   - Kaydi.
3. Tag **SMS Agent** oo koobiyee **"Ama URL buuxa"** (`http://localhost:3000/api/sms/incoming?key=…`).

### Tijaabo 2a: iyadoo aan lacag la dirin
Isla bogga **SMS Agent**, foomka "Tijaabi SMS", riix **Dir**. Waa inaad aragtaa *Sugaya · Codsi u dhigma lama helin*, sababtoo ah weli codsi ma jiro. Taasi waa sax.

---

## Tallaabada 3: Ku rakib SMS forwarder Taleefan A

Ka soo deji app SMS forwarder ah, tusaale **"SMS to URL Forwarder"** (F-Droid / Play Store), kadib:

| Goobta | Qiimaha |
|---|---|
| URL | URL-ka aad ka koobiyeysay admin-ka (`http://localhost:3000/api/sms/incoming?key=…`) |
| Method | `POST` |
| Body / JSON template | `{"from":"%from%","text":"%text%"}` |
| Sender filter (ikhtiyaari) | `192` ama `EVCPLUS` |

Oggolow **SMS permission**. Sidoo kale ka saar app-ka "battery optimization" si Android-ku u joojin.

---

## Tallaabada 4: Tijaabada dhabta ah ($0.10)

1. Taleefan A browser-ka ku fur **http://localhost:3000**, kadib **Is diiwaangeli** (macmiil tijaabo ah).
2. Riix **Dhigasho**, kadib **EVC PLUS**:
   - Lacagta: `0.1`
   - Lambarka EVC: **lambarka Taleefan B** (kan lacagta ka diraya)
   - Riix **Gudbi codsiga**. Waxaa soo baxaya bogga "Waxaan sugeynaa lacagtaada…".
3. **Taleefan B** ka dir **$0.10** lambarka Taleefan A (`*712*lambarka*0.1#`).
4. Sug ilaa 10 ilbiriqsi. Taleefan A waxaa u imanaya SMS-ka EVC, forwarder-ka ayaa u gudbinaya server-ka, app-kuna wuxuu muujinayaa **"✓ Lacagta waa la helay!"**, haraaga **$0.10** ah.
5. Admin, kadib **SMS Agent**: SMS-ka waa inuu muujiyaa **"La xiray ✓"**.

### Haddii aanu shaqeyn
| Waxa aad aragto (Admin → SMS Agent) | Sababta |
|---|---|
| SMS-na ma muuqdo, xaaladduna waa "Weli ma xirmin" | Forwarder-ka URL-kiisa/furahiisa ama permission-ka hubi |
| *Habka lacagta lama garan* | Ii soo dir magaca diraha SMS-ka |
| *Codsi u dhigma lama helin* | Lambarka codsiga ku qoran iyo kan lacagta diray isku mid ma aha, ama lacagtu way ka duwan tahay. Riix **Ku xir** |
| *Lacagta / lambarka lama akhrin karin* | Ii soo dir SMS-ka (lambarka qari) |

---

## Tijaabada la bixidda
1. Macmiilka app-kiisa: **La Bixid**, kadib **EVC PLUS**, `0.1`. Lacagtu waxay u gudbaysaa **Xaniban**.
2. Admin, kadib **Codsiyada**: u dir lacagta gacanta (`*712*…#`), kadib riix **Ansixi**.
3. Ama riix **Diid**, lacagtu waxay ku noqonaysaa haraaga.

---

## Marka tijaabadu guuleysato
Si macaamiil kale (taleefanno kale) ay u isticmaalaan, server-ku wuxuu u baahan yahay **cinwaan internet ah (domain + HTTPS)**. Taleefan A wuxuu ahaanayaa agent kaliya, forwarder-kiisuna wuxuu u diraa domain-kaas. Tan waan kaa caawin doonaa marka xigta.
