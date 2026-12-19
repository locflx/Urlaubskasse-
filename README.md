# Urlaubskasse

Eine App von POW Studios. App, um Urlaubskosten unter Freunden fair aufzuteilen. Android als installierbare App (APK), iPhone als Web-App zum Home-Bildschirm.

## Was sie kann (Version 0.7)

- Start nur mit Namen, ohne E-Mail und Passwort (anonymes Konto im Hintergrund); verlorene Namen lassen sich in der Gruppe wieder freigeben
- Reisen anlegen, Freunde per Einladungscode dazuholen (auch Leute ohne App lassen sich eintragen und später zuordnen)
- Ausgaben in Sekunden eintragen, auch in Fremdwährung (Tageskurs der EZB wird automatisch geholt, lässt sich überschreiben)
- Flexibel aufteilen: gleich (Leute rausnehmen, Anteile erhöhen, z. B. Paar zählt doppelt) oder mit einzelnen Beträgen pro Person, Rest wie Trinkgeld mit einem Tipp verteilen
- Abrechnung mit direkten Schulden zwischen je zwei Leuten (keine Verrechnung über Dritte), „Deine Rechnung“ zuerst, pro Person wer wem was schuldet; „Erledigt“ trägt den Ausgleich ein
- Auf einen Namen tippen: jeder einzelne Posten zwischen dir und dieser Person, und wie sich ihr Kontostand zusammensetzt
- Live-Aktualisierung, wenn jemand anderes etwas einträgt
- Belege: Foto vom Kassenzettel direkt vom Handy anhängen (wird verkleinert, nur für die Reise sichtbar)
- Währungsrechner, funktioniert mit den zuletzt geladenen Kursen auch offline

Geplant: Finanzbereich (Watchlist mit Aktienkursen, Investmentideen), privat für jeden.

## Aufbau

- `www/` die App (HTML, CSS, JavaScript ohne Build-Schritt)
- `supabase/schema.sql` Datenbank, Zugriffsregeln und Funktionen; einmal im Supabase SQL Editor ausführen
- `android/` Capacitor-Projekt für die Android-App
- `.github/workflows/build.yml` baut bei jedem Push die APK (Download unter Releases → „latest“) und veröffentlicht `www/` auf GitHub Pages

## Lokal ansehen

```
npx serve www
```
