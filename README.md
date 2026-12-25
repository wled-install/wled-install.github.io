# wled-install.github.io (Neubau, lokal)

WLED-Installer: Firmware im Browser über USB flashen (ESP Web Tools). Grundlage: `wled-tools-template` (siehe dortige README), Anforderungen in `docs/anforderungen/10-install.md`, Firmware-Paket in `docs/05-firmware-paket.md` im Arbeitsbereich.

## Daten

| Datei                                            | Inhalt                                                                        | Pflege                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------- |
| `data/catalog.json`                              | Linien, Boards, Releases, Firmwares, Empfehlungen, Texte DE/EN (ohne Nightly) | von Hand (Schema `src/core/catalog.ts`)     |
| `data/nightly.json`, `nightly/*.ini`             | Nightly-Builds: Repo, Branch, Envs mit Board und Beschriftung, Override-Envs  | von Hand (Schema `src/core/nightly.ts`)     |
| `data/firmware-index.json`                       | technische Daten aller Pakete und die abgeleiteten Nightly-Einträge           | `npm run build-index`                       |
| `data/legacy-map.json`, `data/removed-urls.json` | einmalige Migration des alten Bestands                                        | nicht mehr ändern                           |
| `.firmware-out/`                                 | Firmware-Pakete (Binärdateien, **nicht in Git**)                              | Skripte unten; in Produktion Release-Assets |

## Befehle

Gemeinsame Befehle wie in der Vorlage (`check`, `test`, `build`, `e2e`, `e2e:base`, `lhci`, `sync-shared`), dazu:

```
npm run package-firmware -- <wled-ordner> <env…>    # Paket aus eigenem PlatformIO-Build
npm run describe-firmware -- --part 0x…=<datei> …  # Paket für alte Binaries, die nicht neu gebaut werden
npm run build-index -- --fw <paket-ordner>          # Katalog + Nightly-Konfiguration + Pakete → data/firmware-index.json
npm run upload-firmware -- <release-id> <paket…>    # prüfen und als Release-Assets hochladen (--deploy, --prune, --to-dir)
npm run fetch-firmware -- --out <ordner>            # Release-Assets laden, prüfen, entpacken (Deploy; --from-dir)
npm run nightly-build -- <build-id>                 # Nightly bauen und paketieren (--plan, --dry-run)
npm run nightly-build -- --release <wächter> --tag <tag>  # Release aus dem Tag bauen (INS-80)
npm run release-watch -- --plan                     # neue Releases der Quellen finden (--upload, --mark)
npm run release-watch -- --reset <wächter> <tag>    # Fehlversuche löschen (nach 3 gibt der Wächter eine Env auf)
npm run check-site-size -- dist                     # Pages-Grenze 1 GB
npm run stub-firmware                                # Platzhalter statt Firmware für die CI (FIRMWARE_DIR=.firmware-out/stub)
npm run migrate-legacy                               # einmalig: alter Bestand → Pakete (mit Paritätstest)
python scripts/import-board-images.py               # Produktbilder → src/assets/boards/*.webp
```

`npm run dev` und `npm run preview` liefern die Pakete aus `.firmware-out/legacy` (oder `FIRMWARE_DIR`) unter `/fw/` aus. Mit `COPY_FIRMWARE=1 npm run build` landen sie in `dist/fw/`.

## Firmware veröffentlichen

Firmware liegt nicht in Git, sondern als ZIP pro Paket in GitHub-Releases (Tag = Release-ID aus `catalog.json`, Nightly `<build>-nightly`). Der Workflow **Deploy** lädt sie, prüft sie und baut die Seite; **Nightly** baut jede Nacht alle Envs aus `data/nightly.json` und ersetzt die Assets. Details: `docs/05-firmware-paket.md` im Arbeitsbereich.

Lokal gebaute ABC!-Firmware austauschen:

```
npm run package-firmware -- <wled-ordner> <env> --zip zips    # 1. paketieren
npm run upload-firmware -- wled-16.0.1-stable zips --deploy   # 2. prüfen, hochladen, Deploy starten
```

ABC!-Firmware für ein neues stabiles Release bauen (Envs und Quelltext-Änderungen liegen unter `nightly/`):

```
git clone --depth 1 --branch v16.1.0 https://github.com/wled/WLED.git <wled-ordner>
cd <wled-ordner>
git apply <install-repo>/nightly/patches/abc-ui.patch         # Oberfläche: keine Hintergrundbilder von fremden Seiten, kein Upgrade-Bericht, Update-Link auf wled-install
git apply <install-repo>/nightly/patches/dmx-gpio32.patch     # nur für die DMX-Variante der V43, in einem eigenen Ordner
copy <install-repo>\nightly\wled-release-abc.ini platformio_override.ini
pio run -e esp32dev_ABCV43_qio                                # danach paketieren wie oben
```

Passt ein Patch nicht mehr, bricht `git apply` ab; dann den Patch an die neue Version anpassen. Reihenfolge beim Veröffentlichen: Katalogeintrag und Pakete gehören zusammen. Erst hochladen, dann sofort den PR mit dem Katalogeintrag mergen; dazwischen schlägt ein Deploy fehl (die Seite bleibt unverändert).

Ausweichweg ohne gh CLI für Schritt 2: im Browser Release öffnen → „Edit“ → ZIPs hineinziehen → Actions → Deploy → „Run workflow“. Neue Versionen oder Varianten brauchen vorher einen Eintrag in `data/catalog.json`.

## Alte Adressen

Alte Manifest- (`/manifest_dir/…`) und Download-Pfade (`/bin_dir/…`) werden nicht übernommen (Entscheidung Inhaber 2026-11-26). Nur `oldmethod.html` leitet auf die Startseite um. Das Feld `legacy` im Katalog dokumentiert lediglich die Herkunft migrierter Einträge.
