# Splittermond für Foundry VTT

Dieses Foundry VTT - System implementiert das deutsche Rollenspiel-System [Splittermond](https://splittermond.de/) des [Uhrwerk Verlags](https://www.uhrwerk-verlag.de/). Dieses Fanprojekt implementiert einzelne Regeln, kann jedoch nicht Regeltexte und ein Gesamtkompendium bereitstellen.

_Dieses System befindet sich noch in Entwicklung. Änderungen können jederzeit vorgenommen werden, die eine Abwärtskompatibilität beeinträchtigen._

**Installations-URL:** [https://bitbucket.org/rpgframework-cloud/splittermond-fvtt/raw/main/system.json](https://bitbucket.org/rpgframework-cloud/splittermond-fvtt/raw/main/system.json)

![Screenshot](screenshots/character-sheet-general.png)

## Features

### Genesis Import

Jeder Charakter aus dem Charaktererstellungstool Gensis lässt sich als JSON-Datei importieren.

![Screenshot](screenshots/genesis-import.gif)

### Automatische Berechnung von Werten

Alle abgeleiten Werte sowie die Fertigkeitswerte werden aus den Attributen und Fertigkeitspunkten automatisch berechnet.

![Screenshot](screenshots/character-sheet-skills.png)

### Proben

Es können alle Fertigkeitsproben per Klick auf die Fertigkeit, den Zauber oder den Angriff durchgeführt werden.

![Screenshot](screenshots/standard-check.gif)

### Verwaltung von Zauber

Zauber können per Drag-and-Drop auf das Charakterblatt gezogen werden. Diese Werden nach Magieschule geordnet angezeigt.

![Screenshot](screenshots/character-sheet-spells.png)

Per Klick auf den Zaubernamen wird eine entsprechende Probe ausgeführt. Zusätzlich können die Zauberkosten durch Klick auf die Kosten abgerechnet werden. Dabei können die kanalisierten Fokuspunkte nach Zauber getrennt verwaltet werden.

![Screenshot](screenshots/spell-check.gif)

### Ausrüstung

Alle Ausrüstungsgegenstände können getrennt nach ihrem Typ organisiert werden. Dabei lassen sich Waffen, Rüstungen und Schilde zusätzlich als "ausgerüstet" markiert werden.

![Screenshot](screenshots/character-sheet-inventory.png)

### Kampfaktionen

Abhängig von den ausgerüsteten Waffen wird unter dem Tab "Kampf" die entsprechenden Angriffsoptionen aufgelistet.

![Screenshot](screenshots/character-sheet-attack.png)

Durch anklicken des Waffennamens kann eine Probe ausgelöst werden. Ist in Foundry VTT ein Ziel ausgewählt, wird dessen Verteidigung automatisch als Schwierigkeit eingetragen.

![Screenshot](screenshots/weapon-check.gif)

Durch einen Klick auf den Schaden kann ein Schadenswurf erzeugt werden. Dabei werden auch die Merkmale der Waffe berücksichtigt.

Bei Waffen, NSC-Angriffen und Zaubern lässt sich **Schadensreduktion ignorieren** in den Eigenschaften aktivieren.
Für Haupt- und Zweitangriff einer Waffe gilt die Einstellung jeweils getrennt. Sie erfasst den gesamten Treffer einschließlich
Zusatzschaden und ignoriert auch die durch Stabil geschützte Schadensreduktion. Resistenzen, Verwundbarkeiten, Immunitäten
und Abzüge für Streiftreffer gelten weiterhin. Bei deaktivierter Option gilt wie bisher die Durchdringung.

Unter "Aktive Abwehr" werden alle _Aktive Abwehr_-Möglichkeiten der aktuellen Waffe sowie weitere Fertigkeiten aufgelistet.

![Screenshot](screenshots/character-sheet-defense.png)

Bei einem Wurf auf die Aktive Abwehr wird das Waffenmerkmal _Defensiv_ hinsichtlich der Erhöhung der Verteidigung berücksichtigt.

### Modifikatoren

Alle Gegenstände als auch Meisterschaften, Stärken, Zustände und Zaubereffekte können Werte innerhalb des Sheets modifizieren.

![Screenshot](screenshots/modifier.gif)

Eine Liste möglicher Modifikatoren wird noch bereitgestellt.

### Patzertabellen

Kampf- und Zauberpatzertabellen sind implementiert. Per Drag-n-Drop können die Erwürfelten Zustände auf das Charakterblatt gezogen werden. Mali durch Zustände wie z.B. _Erschöpft_ werden im Charakterbogen berücksichtigt.

![Screenshot](screenshots/character-sheet-status.png)

### Fertigkeitswurf fordern

Der Spielleiter kann mittels Makro einen Fertigkeitswurf fordern. Dafür aktiviert er das Makro und wählt die Fertigkeit und Schwierigkeit. Es wird eine Chatnachricht erstellt auf die die Spieler klicken können um einen Fertigkeitswurf auszuführen

![Screenshot](screenshots/request-skill-check.gif)

Damit diese Funktion genutzt werden kann, müssen die Macros `requestSkillCheck` und `skillCheck` aus dem Makro-Kompendium importiert werden. Zusätzlich muss den Spielern die Berechtigung zur Nutzung des `skillCheck`-Makros freigegeben werden (Eintrag "Permissions" im Kontext-Menü des Makro-Directory).

### Tickleiste

Der in Foundry eingebaute "Combat Tracker" lässt sich nun als Tickleiste verwenden. Die Spieler können auf ihre Waffengeschwindigkeit, Zauberdauer etc. klicken um ihre Ticks zu erhöhen. Außerdem kann ein Spieler auf das "Abwarten/Bereithalten"-Feld gesetzt werden.

![Screenshot](screenshots/combat-tracker.gif)

### Weltzeit

Bei der Spielerliste wird die gemeinsame Weltzeit als `Tag 2, 03:15 Uhr` angezeigt. Nach 365 Tagen erscheint
zusätzlich das Jahr, beispielsweise `Jahr 1, Tag 4, 14:50 Uhr`. Tage beginnen bei 0. Eine vorhandene Weltzeit
wird beim Systemstart nicht zurückgesetzt; reale Zeit zwischen Spielsitzungen wird nicht hinzugezählt.

Die Spielleitung kann direkt um 1 Minute, 5 Minuten, 30 Minuten oder 6 Stunden vorstellen. Das Kalendermenü
bietet dieselben und weitere Zeitschritte bis 30 Tage, jeweils vorwärts und rückwärts, sowie die Eingabe eines
Zeitpunktes. Die Menübuttons ändern zunächst nur diese Eingabe. Erst **Zeit festlegen** übernimmt den Zeitpunkt
in die Weltzeit und schließt das Menü. Schließen ohne Bestätigung verwirft die Datumseingabe.
Die zusätzlichen Zeitschritte sind zunächst eingeklappt. Jahr, Tag, Stunde, Minute und Sekunde stehen in einer
Zeile und lassen sich über die Pfeilbuttons, das Mausrad über der Zahl oder die Hoch-/Runter-Pfeiltasten im
Eingabefeld anpassen. Überträge zur nächsten beziehungsweise vorherigen Einheit erfolgen automatisch;
Sekunden werden in halben Schritten geändert.
Die Schnellbuttons bei der Spielerliste ändern die Weltzeit sofort und aktualisieren dabei auch ein geöffnetes
Menü. Automatische Tick-Updates erhalten eine gerade bearbeitete Datumseingabe. Zeitänderungen beeinflussen
laufende Wirkzeiten; zurückgestellte Zeit stellt gelöschte Effekte nicht wieder her.

- **Weltzeit ausblenden** versteckt die Anzeige für alle. Der Menübutton bleibt für die Spielleitung erreichbar.
- **Zeitfortschritt nicht erfassen** blendet die Schnellbuttons aus und setzt die Tick-Übernahme aus. Uhrzeit und
  Menübutton bleiben sichtbar; beim Fortsetzen erscheinen die Schnellbuttons wieder. Der Zeitpunkt kann
  im Menü weiterhin bearbeitet, mit Zeitschritten angepasst und festgelegt werden. Beim Fortsetzen werden keine
  ausgelassenen Ticks nachgeholt.
- **Zeitablauf durch Ticks** übernimmt den tatsächlichen Kampffortschritt mit 120 Ticks pro Minute.
  Rückwärtskorrekturen stellen auch die Weltzeit zurück. Ausblenden allein hält die Zeit nicht an.

Die Uhr nutzt Foundrys Weltzeit. Andere Module können sie auch bei ausgesetzter Splittermond-Zeiterfassung verändern.
Parallele Kämpfe werden nicht zeitlich koordiniert.
Manuelle Änderungen der Weltzeit verschieben keine Kampfteilnehmer auf der Tickleiste.

Der Zeitvertrag für zeitabhängige Funktionen ist `foundryApi.time.worldTime` in Sekunden, einschließlich halber
Sekunden: Ein Tick entspricht 0,5 Sekunden. Die API liest Foundrys gespeicherten Wert `core.time` und verwendet
ihn auch als Ausgangspunkt relativer Änderungen. Dadurch bleiben halbe Sekunden nach Serverabgleich und Neuladen
erhalten, obwohl Foundrys synchronisierter Laufzeitwert `game.time.worldTime` sie abschneiden kann.
Verbraucher beobachten den nativen `updateWorldTime`-Hook und vergleichen absolute Zeitpunkte aus unserer API.
Der native Hook-Parameter `delta` darf nicht als genaue verstrichene Zeit aufsummiert werden: Nach einem
Serverabgleich kann er vom tatsächlich gespeicherten Unterschied abweichen. Auch Rückwärtskorrekturen sind
zu berücksichtigen. Anzeige, Zeitschritte und Kampffortschritt verwenden dieselbe Uhr; es gibt keinen zusätzlichen
gespeicherten Resttick und keine zweite, nur für Effekte laufende Zeit. Ein Zeitpunkt lässt sich auch vor den
Nullpunkt zurückstellen. Direkte Zeitaufrufe anderer Module werden durch diesen Adapter nicht korrigiert.
Manuelle Zeitänderungen und Kampfaktionen werden auf demselben Client gemeinsam nacheinander verarbeitet,
damit überlappende Speichervorgänge keinen Zeitfortschritt überschreiben.
Werden derselben Figur kurz hintereinander Ticks hinzugefügt, zählen beide Aktionen ab der jeweils
aktuellen Initiative.

Zeitlich begrenzte Systemeffekte beginnen beim Anwenden auf einen Akteur. Das gilt auch für Effekte,
die ein Item überträgt. Ein ausdrücklich gesetzter Start bleibt erhalten. Im Effektbogen lässt sich die
Dauer in Schritten von einer halben Sekunde eingeben. Da Foundry Start und Dauer in
Sekunden auf ganze Zahlen rundet, speichert der Effekt nötige Sekundenbruchteile in seinen Systemflags.
Tickdauern laufen auch außerhalb des Kampfes nach der Weltzeit. Bei `roundEnd` wirkt der Effekt noch auf
dem Zieltick und endet mit dem nächsten erfassten Tick. Zeitdauern in Sekunden oder längeren Zeiteinheiten
enden beim Erreichen des Ablaufzeitpunkts.

Beim Zurückstellen der Uhr oder der gemeinsamen Initiative können noch vorhandene Effekte wieder wirksam
werden. Deaktivierungen und andere Gründe für eine Unterdrückung bleiben bestehen. Die Zeitkorrektur
macht keine vergangenen Spielaktionen rückgängig. Bei älteren Effekten ohne gespeicherten Start lässt
sich der ursprüngliche Beginn nicht ermitteln. Diese Effekte müssen neu angewendet oder mit einem
Startzeitpunkt versehen werden.

Die Tickleiste zeigt den Ablauf zeitlich begrenzter aktiver Effekte an, sobald der genaue Tick in ihren
Anzeigebereich fällt. Das gilt auch für selbst erstellte Effekte und für Effekte, die ein Item überträgt.
Beim Ablauf erscheint eine Meldung im Chat. Der Effekt und sein Item bleiben auf dem Bogen.
Beim Zurückstellen der Zeit kann der Marker wieder erscheinen. Solange die Ablaufmeldung im Chat
vorhanden ist, erzeugt derselbe Ablauf keine zweite Meldung. Wird ein abgelaufener Effekt verlängert,
erscheint zum neuen Ablaufzeitpunkt wieder eine Meldung.

Jeder **Zustand** kann unter **Kampf-Ereignis** eine Auslösezeit in Ticks, eine Anzahl der Auslösungen
und ein Makro erhalten. Das funktioniert auch ohne aktiven Effekt. Das Intervall muss mindestens
1 Tick betragen. Für einen Zustand ohne Intervall bleibt das Feld leer. Ein Intervall von 4 Ticks
mit 3 Auslösungen löst nach 2, 4 und 6 Sekunden Weltzeit aus. Bei der Anzahl bedeutet `-1` unbegrenzt,
`0` deaktiviert die Auslösungen und ein leeres Feld erlaubt bis zu 90 Auslösungen.
Ohne **Beschreibung nach Auslösung anzeigen** bleiben Schaden und Makro aktiv.
Außerhalb eines Kampfes steht dem Makro der Akteur zur
Verfügung, ein Kampf-Token kann fehlen. Ein ausdrücklich gesetzter erster Tick zählt außerhalb des
Kampfes ab der Anwendung. Ein älterer Zustand ohne gespeicherten Zeitbezug beginnt beim ersten Laden
mit aktiver Spielleitung, sofern kein Kampftermin oder Effektstart vorliegt.

Bei mehreren zeitlich begrenzten Effekten eines Zustands endet jeder Bonus für sich. Ohne eigenen
Starttermin zählt beim Anwenden der früheste Beginn der anwendbaren übertragenen Effekte. Der Rhythmus
bleibt erhalten, wenn ein Bonus hinzukommt, deaktiviert oder wieder aktiviert wird. Das späteste Ende der
anwendbaren Effekte begrenzt die Ereignisfolge. Intervall und Anzahl der Wiederholungen legt der Zustand fest.
Ist **Beschreibung nach Auslösung anzeigen** aktiviert, erscheint „Status Effekt beenden“ auf der letzten
Zustandskarte. Endet die Wirkungsdauer mit dieser Auslösung, entfällt die zusätzliche Ablaufkarte.
Endet sie später, erscheint die Schaltfläche erst auf der Ablaufkarte.
Eine reine Schadenskarte bietet diese Schaltfläche nicht.
Bei **Angsterfüllt** erscheint nach
einer Stunde eine Chatkarte zum Beenden des Zustands, auch außerhalb eines Kampfes.

Die Kompendiumseinträge **Angsterfüllt (Furcht)**, **Benommen**, **Geblendet** und **Rasend** melden sich
einmal nach 60 Ticks (30 Sekunden). Auf diesem Tick wirken sie noch. **Blutend** meldet sich viermal,
**Brennend** sechsmal im Abstand von jeweils 15 Ticks (7,5 Sekunden).
Die Meldungen erscheinen auch außerhalb eines Kampfes, sobald die Weltzeit den jeweiligen Zeitpunkt erreicht.
Ein Kampfwechsel setzt die Restzeit nicht zurück. Große Zeitschritte lösen alle fälligen Ereignisse in
zeitlicher Reihenfolge aus. Ändert ein Makro die Wiederholungen oder die Dauer eines Effekts, gilt das
für die folgenden Termine, auch bei anderen Figuren. Der nächste Zeitschritt wartet mit der Planung,
bis das Makro fertig ist.

Unter **Eigenschaften → Schaden** lässt sich der Schaden je Intervall eintragen. Das Feld akzeptiert
Zahlen, Würfel und Gesundheitsstufen, auch zusammen, etwa `3`, `1W6+2` oder `1GS+1W6`.
`1GS` und `1HL` entsprechen den aktuellen Lebenspunkten einer vollen Gesundheitsstufe.
Die Zustandsstufe ist eine ganze Zahl ab 0. Stufe 0 deaktiviert den Zustand.
**Schaden pro Zustandsstufe** skaliert jeden Summanden. Auf Stufe 2 wird aus `1W6+2` also `2W6+4`.
Schadenstyp, Schadensart und Merkmale wie `Durchdringung 2` funktionieren wie bei Waffen.
**Schadensreduktion ignorieren** umgeht auch geschützte SR. Resistenzen, Verwundbarkeiten und
Immunitäten gelten weiterhin. Bei leerem Schadensfeld bleibt es beim bisherigen Kampf-Ereignis.

Die Schadenskarte würfelt beim Auslösen. Erst die Spielleitung oder eine Person mit Besitzerrechten
wendet den Schaden auf die betroffene Figur an. Die aktuelle Zielauswahl spielt dabei keine Rolle.
Bei unbegrenzten Wiederholungen fasst ein Zeitsprung mehrere fällige Intervalle mit festem Schaden
oder Gesundheitsstufen auf einer Karte zusammen. Die Schaltflächen wenden wahlweise ein Intervall
oder die gesamte angezeigte Anzahl an. Wie bei Waffen bleiben die Schaltflächen wiederverwendbar.
Würfelwürfe und Makros werden einzeln ausgeführt.

**Blutend** verursacht 3 Punkte Blutungsschaden und **Brennend** 1W6 Feuerschaden pro Zustandsstufe.
**Sterbend 1**, **Sterbend 2** und **Sterbend 3** kosten jeweils eine Gesundheitsstufe pro Tag,
Stunde beziehungsweise 15 Ticks, bis der Zustand entfernt wird. Für eine andere Frequenz den
passenden Eintrag verwenden oder die Auslösezeit anpassen. Blutend und Sterbend ignorieren die SR.

Die erste aktive Spielleitung übernimmt die Chatmeldungen und gegebenenfalls hinterlegte Makros.
Die Tickleiste zeigt Termine nur für sichtbare Kampfteilnehmer. Bei Bruchteilen eines Ticks erscheint
jeder Termin auf dem nächsten ganzen Tick. Der Zeitpunkt der Auslösung bleibt unverändert.
Öffentliche Chatkarten gibt es für sichtbare Kampfteilnehmer in der aktiven Szene oder einem szenenübergreifenden
Kampf und außerhalb des Kampfes für sichtbare Tokens der aktiven Szene. In allen anderen Fällen erhalten
nur die Spielleitung und Personen mit Besitzerrechten am Akteur die Karte.
Erbt ein unverbundenes Token einen Effekt vom Basisakteur, erscheint die gemeinsame Ablaufmeldung bevorzugt
über ein sichtbares Token. Bei verknüpften Tokens in mehreren Kämpfen hat der aktive laufende Kampf Vorrang.
Auch wenn die Chatmeldung fehlschlägt, wird das zugehörige Makro einmal ausgeführt.
Der Zustand oder sein Effekt merkt sich die Nummer der letzten Auslösung. Beim Zurückstellen der Zeit bleibt sie erhalten,
damit derselbe Termin beim erneuten Vorstellen nicht noch einmal ausgelöst wird.
Abgelaufene Effekte bleiben bis zum Entfernen auf dem Bogen.
Bereits auf Akteure kopierte ältere Einträge behalten ihre bisherige Konfiguration.

### NSC Bogen

Der NSC-Bogen bietet für Nicht-Spieler-Charaktere die Möglichkeit _abgeleitete Werte_ sowie eine Auswahl an Fertigkeiten einzutragen.

![Screenshot](screenshots/npc-sheet-general.png)
Gegnermerkmale wie _Schwächlich_ haben aufgrund der einstellbaren Modifikatoren Auswirkungen auf die Anzahl der Wundstufen.

## Entwicklung

Das Projekt baut mittels `vite` eine ES6-Webanwendung. Die Anwendung wird in den Ordner `dist` gebaut. Um Änderungen automatisch auf seinem Server zu haben, muss der Order `dist` in Foundry VTT als System-Ordner hinzugefügt werden.
Bash:

```bash
ln -s /path/to/splittermond-fvtt/dist /path/to/foundryvtt/Data/systems/splittermond
```

PowerShell:

```powershell
New-Item -ItemType SymbolicLink -Path "C:\path\to\foundryvtt\Data\systems\splittermond" -Value "C:\path\to\splittermond-fvtt\dist"
```

Es sollte darauf geachtet werden, dass das Projekt nicht gebaut werden kann, wenn der dist ordner als Splittermond-Systemordner in Foundry VTT eingetragen ist,
da der Server die Kompendium-Dateteien offen hält, sodass sie vom Build-Prozess nicht überschrieben werden können.

Zur Entwicklung empfiehlt es sich deshalb, das Projekt mit `npm run dev` zu starten. Die Anwendung wird dann unter `localhost:30001` bereitgestellt,
und zwar als Proxy zum eigentlichen Foundry server, von dem erwartet wird, dass er unter `localhost:30000` läuft. Der dev Server lädt
automatisch neu, wenn Änderungen gespeichert werden, sodass man immer auf einem aktuellen Stand ist.

### Standards

Das Projekt benutzt `Typescript` und `prettier` um einen einheitlichen Code-Stil zu gewährleisten. Es wird in GitHub
sichergestellt, dass nur korrekt typisierter, formatierter und getesteter Code in den Hauptzweig gemerged werden kann.
Es empfiehlt sich die IDE anzuweisen die entsprechenden Konfigurationen zu benutzen.

### Tests

Es gibt im Repo zwei Arten von Tests: "Unit-Tests" und "Integration-Tests".

#### Unit-Tests

Unit-Tests kommen ohne FoundryVTT Programm aus und können lokal, und in Github ausgeführt werden. Sie sollten eingesetzt
werden um einzelne Programmbestandteile (eine Funktion, eine Klasse) automatisiert zu überprüfen.

Sie verlassen sich dabei auf eine umfangreiche Liste an Mocks, die verwendeten Foundry-Klassen und Funktionen durch
minimale Definitionen ersetzen. Meistens sollten Mocks lokal mit dem `sinon` Framework erstellt werden. Es gibt aber
auch eine Reihe globaler Mocks für die Tests:

- `foundryMocks.mjs`: Definiert Klassen und einige Methoden der Foundry API die
- `RollMock.ts`: Eine Klasse zum Ersetzen der Foundry `Roll` Klasse und ihrer Terme. Kann mit einfachen Würfelwürfen der
  Sorte `1W6 +3` arbeiten.
- `settingsMock.ts`: Erlaubt das Arbeiten mit Nutzerkonfigurationen in Tests.

#### Integration Tests

Integration Tests konzentrieren sich auf das Testen der Foundry API (so sie von uns benutzt wird), sowie tests die viele
Foundry Komponenten, insbesondere GUI Komponenten, involvieren. Sie sind so gebaut, dass in einer frischen Splittermond
Welt funktionieren.

Zum Ausführen muss in einer laufenden Foundry VTT Instanz das Modul [`@ethaks/fvtt-quench`](https://github.com/Ethaks/FVTT-Quench)
installiert und aktiviert sein. Danach gibt es in der rechten Seitenleiste einen neuen Button "QUENCH", mit
dem sich ein Menü öffnet, in dem die Tests ausgeführt werden können.

### Architektur

#### Isolation

Um das Testen mit Unit-Tests als auch die Detektion von Änderungen an der Foundry API zu erleichtern, dürfen Aufrufe von
Foundry ausschließlich im `api` Modul erfolgen. Dabei sollen keine Vorkehrungen oder Typisierungen erfolgen, die Klassen
in anderen Modulen des Splittermondsystems benutzen. Zum Beispiel sollte ein Aufruf zum Finden eines Items so definiert
sein.

```ts
// api Package
function getItem(name: string): foundry.documents.Item {
    return game.items.getName(name);
}
```

Des Weiteren sollte die Funktion, oder zumindest die Existenz der so gekapselten Funktion mittels eines
Integration-Tests überprüft werden.

### Modularisierung

Das System sollte in einzelne Module gegliedert sein, die jeweils eine klar umrissene Aufgabe erfüllen. Insbesondere
vermieden werden sollte die Registrierung oder Konfiguration von Komponenten an zentralen Stellen, die dann alle Module
kennen muss. Stattdessen sollten Module sich selbst registrieren, wenn sie geladen werden.

### Kontinuierliche Integration

Das Projekt benutzt Github Actions um bei jedem Pull-Request die Unit-Tests auszuführen. Änderungen die die Tests
brechen, dürfen nicht in den Hauptzweig gemerged werden. Integrationstests werden aktuell noch nicht automatisch
ausgeführt. Und sollten bei jedem Pull-Request manuell ausgeführt werden.

### Typisierung

Das Projekt setzt auf strikte Typisierung mittels Typescript. `Any` Typen sind zu vermeiden. Wenn Foundry Objekte
benutzt
werden wird eine Kopie der Foundry Typdefinition (kann man in
der [Foundry API Dokumentation](https://foundryvtt.com/api/) nachschlagen) im api Ordner erstellt. Auf Foundry Objekte
sollte nur im API Ordner zugegriffen werden.
Die Entscheidung für eigene Typdefinitionen ist historisch bedingt; Sie wurde getroffen als die Foundry Typdefinitionen
der 'League-of-Foundry-Developers' nicht auf Stand waren. Dies war auf Grund eines Bugs in Typescript der Fall.
Mittlerweile wird
an dem Typsystem wieder entwickelt. Allerdings gilt, dass die Typen auch weiterhin falsch sein werden, wenn man sie am
dringensten braucht, nämlich bei Release einer neuen Version. Dennoch kann angedacht werden zukünftig die Foundry
Typdefinitionen zu benutzen, eventuell durch Verwenden von Aliasen in unserem System.

### Modifikatoren

Für das Design der Modifikatoren wurden folgende Prinzipien zu Grunde gelegt:

- Nutzer sollten informiert werden, wenn es einen Modifikatorenpfad nicht gibt
- Nutzer sollten informiert werden, wenn Attribute ungültig sind oder einen falschen Wertebereich haben
- Nutzer sollen möglichst die Begriffe verwenden können, die ihnen aus dem Umgang mit Splittermond bereits geläufig sind.
- Modifikatorverarbeitung sollte dort passieren, wo sie gelesen werden.

Vor diesem Hintergrund wurde der Parser gebaut. Er beruht auf der Idee, die meisten Informationen für einen Modifikator über "Attribute" mitzugeben. Das heißt, ein Modifikator besteht aus einem ID-Teil (z.B. skills), der im Wesentlichen den Groben Aufgabenbereich des Modifikators angibt und nicht übersetzt wird (Legacy Ausnahmen ausgenommen), und Attributen (Schlüssel=Ausprägung), von denen eines der Wert sein muss. Die Attributsausprägungen können übersetzt sein und Leerzeichen enthalten. Werte können Zahlen, (Fokus-)kosten und Referenzen auf Eigenschaften eines Charakters sein.

Diese vom Modifikatormodul global vorberitenten Objekte werden an sogenannte Handler übergeben. Diese Handler stellen die Trennschicht zwischen dem Modifikatormodul und den konsumierenden Modulen her. Das Modifkatormodul übernimmt dabei globale Aufgaben, wie die Auswahl des richtigen Handlers, die Bereitstellung des richtigen Pfades, globale Validierungen und Fehlerberichterstattung.
In den konsumierenden Modulen können dann mit Modulspezifischem Wissen Dinge wie korrekte Zugehörigkeit zu einem Wertesatz überprüft werden.

Zum Zeitpunkt der Niederschrift waren die meisten Modifikatioren schon auf dieses System umgezogen, aber insbesondere Modifikatoren
für spezialisierte Angriffe und Modifikatoren für NPC Angriffe sind noch nicht auf das neue System übertragen. Aus diesem Grund gibt
es auch noch keine Fehlermeldung für die Eingabe einer nicht existierenden ID.

### Chat Nachrichten für Proben

Seit V13 Nutzen Chat Nachrichten für Proben individuelle Datenmodelle in denen der jeweilige Zustand der Nutzerinteraktion gespeichert wird. In V12 wurde dies noch über Flags und manuelle Reinstanziierung bei Änderung gelöst. Ebenfalls noch aus V12 stammt die Annahme, dass nur der SL die Chatnachrichten editieren kann. (Ich glaube, das hat sich nicht geändert). Deshalb existiert, entkoppelt von der eigentlichen Chatnachricht ein System um eine Änderung auf der Karte mittels eines Websockets an den SL zu schicken und dann von ihm die Änderung vornehmen zu lassen. Es gibt eine spezielle css Klasse, die nur zu diesem Zweck auf den Interaktionsobjekten angebracht ist. Die Art der Interaktion wird über "Data-Action" mitgegeben.

## Editieren von Kompendien

siehe auch [Foundry Wiki - Kompendium (engl.)](https://foundryvtt.wiki/en/development/api/CompendiumCollection)

Wenn ein Kompendium editiert werden soll, so lädt man sijch eine Splittermond Foundry Welt als Gamemaster. Dann entfernt man den Schreibschutz vom Kompendium und editiert es entsprechend den eigenen Wünschen. Um die Änderung dann zu persistieren verlässt man die Welt und speichert sie. Dann navigiert man mit der Konsole seines Vertrauens zu dem Splittermond System ordner im Foundry Data Verzeichnis und führt von dort das sich in diesem Repo befindliche `un-pack.js` Skript aus.

```bash
cd /path/to/foundryvtt/Data/systems/splittermond;
node /path/to/splittermond-fvtt/scripts/un-pack.js
```
