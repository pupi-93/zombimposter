# ZOMBIMPOSTER – Prototyp v0.1

Top-down Koop-Zombie-Shooter mit Online-Lobby. Map: **Ash District** – ein dunkles Stadtviertel nach der Apokalypse
(Hauptstraße, Querstraßen, Häuserblöcke mit Gassen, Park, Supermarkt-Parkplatz).

**Runde:** 5:00 Countdown bis zur Horde. Jede Minute eine neue Welle – mehr, schnellere, zähere Zombies, die
zunehmend gezielt auf euch zukommen.

| Zombie | ab | Verhalten |
|---|---|---|
| Walker | Welle 1 | humpelt, jagt dich, wenn er dich sieht |
| Kriecher | Welle 1 | liegt wie eine Leiche da, sieht schlecht – packt zu, wenn du zu nah kommst |
| Spucker | Welle 2 | Kehle leuchtet grün auf → spuckt Säure aus der Distanz (seitlich ausweichen!) |
| Schreier | Welle 2 | kreischt, sobald er dich sieht: alle Zombies im Umkreis kommen gerannt (schneller), er selbst hält Abstand |
| Renner | Welle 3 | schnell, wenig Leben |
| Brecher | Welle 4 | riesig, zäh, Bodenstampfer |
| Platzer | Welle 4 | bläht sich neben dir auf und platzt – aus der Distanz abgeschossen reißt er seine Nachbarn mit (Kettenreaktion) | Bei 0:00 kommt **die Horde**: alle
Gefallenen kommen ein letztes Mal zurück, danach kein Respawn – wer zuletzt fällt, beendet die Runde (Ergebnis-Screen).

## Flucht-Modus (Standard)

Drei Teile, ein Ziel: raus hier.

| Teil | Was passiert |
|---|---|
| **1 · Stadt** 🌇 Golden Hour | Ein kaputter Pickup steht auf der Hauptstraße. **Batterie** (Polizei), **Reifen** (Supermarkt) und **Benzinkanister** (Tankstelle) liegen in den Gebäuden – drüberlaufen nimmt sie auf (macht langsamer), am Truck **E halten** baut sie ein. Läuft der Truck: **E** = einsteigen. Wer zuerst einsteigt, **fährt** (linker Stick / WASD lenkt, Stick nach hinten = rückwärts) und kann nicht schießen. Beifahrerfenster + 4 Plätze auf der Ladefläche: nur zielen und schießen. Ausfahrt im Osten. Die Horde um 5:00 kommt trotzdem. |
| **2 · Landstraße** 🌆 Blue Hour | Neue Karte, Stadt → Land: erst Vorortstraße mit Einfamilienhäusern und durchgestrichenem Ortsschild, dann Felder, Weidezäune, Höfe mit Scheune, Silo und Heuballen, am Ende dichter Wald. Zombie-Rudel auf der Fahrbahn (überfahren gibt Kills, **Brecher stoppen den Truck**), Wracks zum Ausweichen, **Straßensperren** (Fässer wegschießen oder durchrammen), Renner jagen hinterher. Der Truck hat HP – bei 0 bleibt er liegen: **E halten** repariert (auch von der Ladefläche), die anderen halten die Zombies fern. Wer stirbt, steigt beim Respawn wieder auf. |
| **3 · Landeplatz** 🌙 Nacht | Umzäuntes Gelände mit Helipad. **60 s Aufbau**: Bauplätze mit **E halten** (Sandsäcke hinter den Toren, 4 Flutlichter, 2 Selbstschussanlagen – deren Kills zählen für den, der sie gebaut hat), Tore schließen/verbarrikadieren. Dann **letzte Welle** (2:30), danach landet der Heli: **alle, die noch stehen, aufs Helipad = gerettet.** |

| **4 · Das Nest** 🔥 Finale | Nach Film (und Abstimmung) wird der Heli abgeschossen: **Notlandung mitten im Nest**. Alle stehen wieder auf (volle HP, +1 Leben). **32 s RAUSCH**: Horden strömen durch 4 Tore, **doppelte XP**, Waffenkisten regnen vom Himmel, rote Fässer zum Kettensprengen. Dann erwacht **DIE MUTTER** (Endboss, HP skaliert mit Spielerzahl, Schwierigkeit und Level): Bodenstampfer (roter Kreis = raus da!), Säurefächer, Sturmangriff (rote Spur – in eine Wand gelockt ist sie **betäubt, doppelter Schaden**), ruft Brut. Bei 66 % und 33 % brüllt sie: schneller, mehr Säure. Tot → alles stirbt mit ihr → **LEGENDE!** |

**Imposter im Nest:** Der Imposter wird zum **Verräter** und kämpft offen für die Mutter – blasser Mutant mit roter Aura, Zombies greifen ihn nicht an. Feuer = **Krallen**, E/Q = **Horde rufen** (14 s). Kein Bodenliegen: bei 0 HP ist er weg und kommt nach 10 s am Nest zurück. Wurde er bei der Abstimmung **gefasst**, startet er mit weniger HP (300 statt 500). Er gewinnt, wenn alle Überlebenden fallen.

Wer **allein** spielt, hat es in der Stadt (Teil 1) **10 % leichter**: weniger Zombies, seltenere Spawns, weniger Schaden, etwas weniger Verfolger.

Die Tageszeit wandert mit: Golden Hour in der Stadt (warmes, tiefes Sonnenlicht, kaum Taschenlampen nötig, Vögel), Blue Hour auf der Landstraße (kühles Indigo, Laternen an, Grillen, Scheinwerfer), Nacht an der Base (Flutlichter zählen).

**Balancing:** Referenz ist **Solo** (von Hand getestet, fühlt sich richtig an). Jeder weitere Spieler bringt **+75 % Zombies und Spawnrate** (Landstraßen-Rudel ebenso), und der gemeinsame XP-Topf füllt sich im Solo-Tempo – zu zweit ist es also nicht halb so schwer. Stellschraube: `C.CROWD` in `public/sim.js`.

Ausschalten unter **⚙ Optionen → Flucht-Modus**: dann klassisch „Überleben bis zur Horde“.

## Die Stadt

Jede Runde wird eine **neue Stadt** aus einem Zufalls-Seed gebaut. Straßen verschieben sich, Park, Supermarkt und
Tankstelle wandern, und alle Spieler bekommen denselben Plan, weil nur der Seed übertragen wird.

- **Begehbare Gebäude**: Supermarkt (Regalgänge), Polizeiwache (Zellen), Apotheke, Wohnhäuser, Tankstellen-Shop.
  Das Dach blendet aus, sobald du drin bist. Von außen sieht man nicht, was drinnen lauert.
- **Türen & Barrikaden**: `E` tippen öffnet oder schließt, `E` halten verbarrikadiert. Zombies hämmern Türen ein,
  bei Barrikaden dauert es deutlich länger, Brecher sind am schnellsten. Zombies finden den Weg durch Türen.
- **Autoalarm**: Ein Schuss in ein Auto oder eine Explosion daneben löst den Alarm aus, und Zombies aus weitem Umkreis kommen.
- **Fässer & Tankstelle**: Rote Fässer explodieren in Kettenreaktion, Zapfsäulen richtig groß und brennen danach weiter.
- **Generatoren**: Manche Viertel haben Stromausfall. Generator per `E` an, dann gehen die Laternen an, aber der Motorlärm lockt Zombies.
- **Apotheke**: Ein Medizinschrank heilt (+60), der Vorrat ist pro Runde begrenzt.
- **Wetter**: klar, Regen (dämpft Schüsse), Nebel (Zombies sehen schlechter, du auch) oder Gewitter mit Blitzen.
- **Hubschrauber**: Er überfliegt ab und zu die Stadt. Sein Suchscheinwerfer zieht Zombies hinter sich her.
- **Eingänge**: Jede Tür hat ein Vordach in den Farben des Gebäudes (Supermarkt rot, Apotheke grün, Polizei blau, Tankstelle blau-gelb) und eine Fußmatte – offene Türen sind als dunkle Öffnung erkennbar.
- **Verwilderung**: Gras in Rissen und Bordsteinkanten, Moos und Büsche auf Gehwegen und Brachflächen, Moos und Efeu auf Dächern – die Natur holt sich die Stadt zurück.
- **Atmosphäre**: Wände werfen Schatten in den Taschenlampen-Kegel, brennende Wracks qualmen.

## Schwierigkeit

Unter **⚙ Optionen** (Solo) bzw. im Raum (Host entscheidet für alle):

| Stufe | Zombies | Spawn-Takt | Tempo / Schaden | Spezial-Zombies | Leben (max) | Ausbluten |
|---|---|---|---|---|---|---|
| Leicht | 55 % | 1,7× langsamer | deutlich weniger | 50 % | 5 (7) | 35 s |
| Mittel | 78 % | 1,3× langsamer | etwas weniger | 75 % | 4 (6) | 26 s |
| Schwer | 100 % | normal | voll | 100 % | 3 (5) | 20 s |

Alles lässt sich unter **⚙ Optionen** einzeln abschalten. Im Raum entscheidet der Host für alle.
Gebäudeschatten und **Glow** (kräftigere Farben, blaugrüne Schatten, Leuchten um Lichter, schwebende Glut) sind Grafik-Optionen pro Gerät.

## Titelbild & Menü

- **Intro** (`public/title.js`): Pixel-Panorama über eine verlassene, zugewachsene Kleinstadt kurz vor Sonnenuntergang – Wolken, Krähen, Rauch, schlurfende Zombies. Beliebige Taste / Tippen → Hauptmenü.
- **Hauptmenü:** zwei Kacheln **SOLO** und **ONLINE**, darunter Name und ⚙ Optionen.
- **Solo:** Spiel starten oder Optionen. **Online:** Name, Live-Raumliste, Raum erstellen, per Code beitreten, Optionen.
- Optionen kehren dorthin zurück, wo man sie geöffnet hat; Esc geht eine Ebene zurück. Nach einem Spiel landet man wieder im Solo- bzw. Online-Menü.

## Starten

```bash
npm install
npm start          # http://localhost:3000
npm test           # Headless-Tests der Simulation
npm run test:touch # Touch-Test auf emulierten Handys (braucht playwright + chromium), Screenshots → test/screens/
```

Im gleichen WLAN mitspielen: `http://<deine-LAN-IP>:3000` auf dem Handy öffnen.

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet die Simulation und veröffentlicht `public/` bei jedem Push.
Einmalig aktivieren: **Settings → Pages → Source: GitHub Actions**.

Auf Pages läuft Online-Spiel **ohne eigenen Server per Peer-to-Peer**: Wer „Raum erstellen“ tippt, ist Host –
sein Browser rechnet das Spiel (gleiche `lobby.js`/`sim.js` wie der Server), die anderen verbinden sich per
WebRTC (PeerJS, öffentlicher Vermittlungs- und Relay-Dienst). Einschränkungen: Host muss das Spiel im
Vordergrund offen lassen, keine öffentliche Raumliste (Code/Link teilen).
Lokal testen: `?peer=127.0.0.1:9000` (eigener PeerJS-Server) bzw. `?p2p` erzwingt P2P.

Mit dediziertem Server (stabiler, Raumliste):

## Server auf Cloudflare Workers (kostenlos, ohne Kreditkarte) – empfohlen

Der Worker (`worker/index.js`) hält Lobby und alle Räume in **einem Durable Object** und nutzt dieselbe
Logik wie der Node-Server (`server/hub.js` → `public/lobby.js` → `public/sim.js`).

**Variante A – direkt im Dashboard (kein Token nötig):**
1. https://dash.cloudflare.com → Konto anlegen (normale E-Mail, keine Karte)
2. **Workers & Pages → Create → Import a repository** → GitHub verbinden → Repo `zombimposter`
3. Branch `claude/ecstatic-dirac-kmzhct`, Build command leer, Deploy command `npx wrangler deploy` → Deploy
4. URL kopieren (`https://zombimposter.<name>.workers.dev`) und in `public/config.js` als `window.ZI_SERVER` eintragen.

**Variante B – per GitHub Actions:** Repository-Secrets `CLOUDFLARE_API_TOKEN` (Vorlage „Edit Cloudflare Workers“)
und `CLOUDFLARE_ACCOUNT_ID` anlegen – `.github/workflows/cloudflare.yml` deployt dann bei jedem Push.

Lokal: `npx wrangler dev` → `http://localhost:8080/?server=ws://localhost:8787` (Seite aus `public/` serven).
Test ohne Commit: `https://pupi-93.github.io/zombimposter/?server=https://zombimposter.<name>.workers.dev`

Free-Plan-Grenzen: eingehende WebSocket-Nachrichten zählen 20:1 als Requests (100k/Tag) – reicht für viele
Spielstunden am Tag. Ist der Server nicht erreichbar, schaltet das Spiel automatisch auf P2P um.

## Server auf Koyeb (kostenlos, Login mit GitHub)

Create Service → Web Service → GitHub → Repo `pupi-93/zombimposter`, Branch `claude/ecstatic-dirac-kmzhct`
→ Builder **Buildpack** (nutzt `Procfile` / `npm start`) → Port **8000** (HTTP, Pfad `/`)
→ Env `PORT=8000` → Instance **Free** → Deploy. Health check: `/healthz`.

## Server auf Render (kostenlos)

1. https://dashboard.render.com → mit GitHub anmelden
2. **New → Blueprint** → Repo `zombimposter` wählen → **Apply** (liest `render.yaml`)
3. Die Service-URL (z. B. `https://zombimposter.onrender.com`) in `public/config.js` als
   `window.ZI_SERVER` eintragen und pushen → die GitHub Page spielt online.

Test ohne Commit: `https://pupi-93.github.io/zombimposter/?server=https://<dein-service>.onrender.com`

Free-Plan: Der Server schläft nach ~15 Min ohne Spieler ein, der erste Aufruf braucht dann bis zu 1 Minute
(Menü zeigt „Server wacht auf…“). `GET /healthz` liefert Status.

## Steuerung

| | Touch (Handy) | Desktop |
|---|---|---|
| Laufen | linker Stick (erscheint dort, wo du hintippst) | WASD / Pfeiltasten |
| Zielen | rechter Stick | Maus |
| Schießen | rechten Stick **über den gestrichelten Ring** ziehen | Linksklick / Leertaste |
| Nachladen | automatisch, oder `R`-Button | `R` |
| Benutzen (Tür, Generator, Medizin) | `E`-Button (leuchtet, wenn etwas in Reichweite ist) | `E` (tippen / halten) |

## Was drin ist

- **Lobby**: Raum erstellen (4-Buchstaben-Code), Raumliste live, per Code oder Einladungslink (`?r=CODE`, Teilen-Sheet am Handy) beitreten, Bereit-Status, Host startet. Drop-in während laufender Runde. Bis 6 Spieler.
- **Netcode**: autoritativer Server mit 30 Hz, Client-Prediction + Reconciliation für die eigene Figur (keine Eingabeverzögerung), Interpolation für alle anderen.
- **Zombie-KI**: wandern idle herum → entdecken dich (Sichtlinie im Dunkeln ~300 px, Taschenlampe auf sie gerichtet ~470 px, ganz nah immer) → jagen dich → suchen deine letzte bekannte Position, wenn sie dich verlieren. Schüsse locken sie an. Gebäude blockieren Sicht, Autos nicht.
- **Animationen**: Lauf-/Idle-Zyklen mit Zucken, Angriff (Ausholen → Zuschlagen), Taumeln bei Treffern, Todessturz mit Wegrutschen → Leiche bleibt liegen, Gibs, Spucker-/Platzer-/Schreier-Telegraphs; Survivor mit Rückstoß, Nachladen, Treffer-Flash, Todessturz, Respawn-Ring.
- **Pixel Art**: Szene wird in Low-Res (1 Pixel = 2 Welteinheiten) gerendert und ganzzahlig hochskaliert. Figuren sind prozedurale Pixel-Sprites (`public/sprites.js`) mit 16 Blickrichtungen, Laufanimation und automatischer Outline; Licht in harten Stufen.
- **Atmosphäre**: Lightmap mit Taschenlampen-Kegeln, flackernden/kaputten Laternen, brennenden Fässern; rot glühende Augen = „du wurdest entdeckt“; Blut & Leichen bleiben liegen; synthetisierte Sounds (keine Assets); Haptik am Handy.
- **Leben & Wiederbeleben**: jeder hat 3 Leben (max. 5). Bei 0 HP liegst du am Boden und blutest 20 s aus – ein Kumpel holt dich mit **E halten** (3 s) zurück, ohne dass ein Leben weg ist. Steht keiner mehr, bluten alle aus. Extra-Leben (❤) liegen in der Stadt; Runde vorbei, wenn alle keine Leben mehr haben.
- **Apotheke als Camping-Spot**: der Medizinschrank füllt alle 30 s eine Dosis nach, alle 90 s liegt dort ein Extra-Leben.
- **Level-up-Karten**: Kills geben Erfahrung in einen gemeinsamen Team-Topf. Pro Level 3 echte Karten zur Wahl (antippen oder 1–3) – Pixel-Icon, Seltenheits-Rahmen (Gewöhnlich grau, Selten blau, Episch lila mit Glanz), werden ausgeteilt und fliegen beim Wählen weg. Upgrades: Abzug, Sprinter, Zäh, Wucht, Trommel, Flinke Hände, Adrenalin, Schnell lernen, Sanitäter, **Durchschlag** (Kugeln treffen +1 Zombie), **Kettenreaktion** (15 % Chance: Kill explodiert), **Vampir** (Kill heilt 2 HP), **Glück** (+8 % Krit).
- **Fluchtstraße**: Die Zombie-Gruppen auf dem Highway kommen zu ~75 % aus dem Straßenrand und stürmen seitlich auf den Truck – die Mitfahrer müssen schießen. Jeder überfahrene Zombie kostet mehr Tempo.
- **Imposter-Modus** (standardmäßig aus; der Host schaltet ihn im Raum vor dem Start mit **🕵 Imposter: AN/AUS** um, nur online ab 3 Spielern): ein zufälliger Spieler ist heimlich der Imposter. Beim Level-up bekommt er zusätzlich **3 rote Sabotage-Karten** (Tasten 4–6): Verseucht, Hetzjagd, Blutrausch, Horde (stapelbar bis 3) sowie Autoalarm, Stromausfall, Kriecher (sofort, nahe eines Überlebenden). Die anderen merken es nur indirekt: „Etwas stimmt nicht…“ 5–20 s später. Die automatische Wahl nimmt nie Sabotage; das Kartenangebot geht nur an den jeweiligen Spieler.
- **Spielende (Flucht)**: Beim Landeanflug schwenkt die Kamera zum Heli. Stehen alle auf dem Pad, steigen sie ein, der Heli hebt ab und fliegt davon. Danach läuft ein **Outro-Kurzfilm** in Pixel Art (`public/outro.js`, ~24 s, überspringbar): Kabine mit den Überlebenden, Heli vor dem Mond, Nahaufnahme im Rotlicht – in Imposter-Runden mit Zombie-Augen. Anschließend **stimmen alle ab, wer der Imposter war** (30 s, keine Stimme für sich selbst). Hat allein der Imposter die meisten Stimmen: **GEFASST!**, sonst **ENTKOMMEN!** In verlorenen Imposter-Runden wird direkt abgestimmt.
- **Waffenkarten (rot, 40 % Chance bei freiem Slot)**: Minigun, Schrotflinte, Flammenwerfer (Brennende stecken andere an), Railgun (durchschlägt alles in einer Linie), Tesla (Kettenblitz auf 7 Zombies). Die Karte wandert in den **Waffen-Slot** neben der XP-Leiste – **Q** bzw. der rote Button zündet sie für **30 s**: kein Nachladen, alles mäht. Die Strategie: mit der (bewusst zähen) Pistole kiten und Zombies zu einem großen Haufen stapeln, dann zünden und abernten. Große Combos zahlen bis zu **×3 XP** (Anzeige unter dem Combo-Zähler, neue Ansagen bis APOKALYPSE!/UNSTERBLICH!). Level-ups während die Waffe läuft werden gesammelt und danach als Karten-Serie ausgeteilt – keine Pause mitten in der Ernte.
- **Belohnungs-Feedback**: Combo-Zähler (Kills innerhalb 2,6 s stapeln, +10 % XP pro Stufe bis +200 %), Ansagen (DOPPEL! → MASSAKER! → LEGENDE!), Kill-Töne steigen mit der Combo in der Tonhöhe, kritische Treffer (12 %, doppelter Schaden, „KRIT!“), XP-Funken fliegen in die XP-Leiste, schwebende +XP-Zahlen, Hit-Stop bei großen Momenten, Level-up-Fanfare. Ergebnis-Screen mit persönlichen Rekorden (Kills, Combo, Zeit, Level) pro Gerät.
- **Solo testen** funktioniert komplett offline im Browser (gleiche Simulation wie der Server).

## Spielstatistik

Jede Runde schreibt eine anonyme Zusammenfassung (keine Namen) – egal ob Server, P2P-Host oder Solo:
Kills/Schaden/Schüsse pro Waffe und Quelle, Karten angeboten/gewählt/automatisch, jeder Down mit Ursache,
Waffenzustand (läuft / 0–15 s / 15–60 s danach / im Slot / keine), Level, Zombies in der Nähe, Abstand zum Kumpel,
Spielzeit je Waffenzustand/Welle/Level (für faire Down-*Raten*), HP-Verlauf in 15-s-Schritten, Ereigniszähler.

| Wo | Speicher |
|---|---|
| Cloudflare-Server | SQLite im Durable Object, `GET/POST /stats` |
| Node-Server | `data/stats.jsonl`, `GET/POST /stats` |
| Solo / P2P-Host | `localStorage` + POST an den Server aus `config.js` |

Auswertung: **`stats.html`** (z. B. `https://pupi-93.github.io/zombimposter/stats.html`) – Filter nach Zeitraum,
Modus, Solo/Team; Ampel „zu leicht / hart“, Waffen-Kills, Karten-Pick-Rate & Erfolg, Todesursachen, Verlauf, Rundenliste, JSON-Export.
Code: `public/stats.js` (Sammler), Quellen-Tags in `sim.js` (`damageZombie`/`hurtPlayer`).

## Architektur

```
server.js          Node: HTTP (statische Dateien) + WebSocket → server/hub.js
server/hub.js      Lobby-Hub (Raumliste, Protokoll) – Node UND Cloudflare
worker/index.js    Cloudflare Worker + Durable Object → server/hub.js
public/lobby.js    Raum-Logik (Lobby + Game-Loop) – Server UND Browser-Host (P2P)
public/sim.js      geteilte Simulation (Map, Kollision, KI, Waffen) – Server UND Browser
public/sprites.js  prozedurale Pixel-Sprites (Survivor, Zombie, Leiche)
public/client.js   UI, Twin-Stick-Input, Prediction, Canvas-Renderer, Audio
public/index.html  Screens: Menü → Raum → Spiel
test/sim.test.js   Smoke-Tests der Simulation
```

## Nächste Schritte (Ideen)

- Imposter-Mechanik: ein Spieler ist heimlich infiziert
- Wellen/Ziel (Funkgerät reparieren, Ausgang erreichen), Munition als Loot
- Schatten der Gebäude für die Taschenlampe, Sprites statt Vektorformen
- Deployment (Render/Fly.io), Reconnect in laufende Runde
