# Favicons (G-38, Entwurf C, gewählt am 2026-11-28)

Ein SVG je Seite: blaues Feld in der Akzentfarbe, Werkzeug-Symbol, darunter vier bunte LEDs
(wie der bunte Titel). `tools.svg` („W“) nur für die Vorlage selbst. `wiring.svg` (Stecker, 2026-11-29) erscheint nur in der Werkzeug-Navigation (G-40); die Seite Verkabelung selbst ist nicht in diesem Projekt.

Einbinden in `index.html` bzw. im Root-Layout:
`<link rel="icon" type="image/svg+xml" href="/src/shared/favicons/<seite>.svg" />`
(Vite übernimmt die Datei mit Hash in den Build.)
