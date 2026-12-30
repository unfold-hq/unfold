---
title: Drupal 10 is gestopt. Installeer de laatste update en ga dan naar 11
description: Composer weigert de laatste beveiligingsupdate van Drupal 10. Zo installeer je hem toch, met vier controles voor je naar Drupal 11 gaat.
published: 2026-12-26
---

Drupal 10 is in december 2026 gestopt. De laatste versie, 10.6.24, dicht een kritiek lek, en recente versies van Composer weigeren die te installeren. Hieronder lees je hoe je die update vandaag nog binnenhaalt en daarna naar Drupal 11 gaat. We hebben elk commando op 26 december 2026 zelf uitgevoerd, op een testsite met het standaardprofiel van Drupal en één eigen module.

## Installeer eerst 10.6.24

Versie 10.6.24 kwam op 16 december uit vanwege [SA-CORE-2026-020](https://www.drupal.org/sa-core-2026-020). Het lek zit in JSON:API, de module waarmee apps en andere websites bij je content kunnen. Alles ouder dan 10.6.24 heeft het. Drupal 11.3 heeft het ook en kreeg geen update meer, dus ga vanaf daar naar 11.4.15 of 11.5.1.

```sh
composer update "drupal/core-*" --with-all-dependencies
```

Composer 2.9 en nieuwer stoppen met een lange lijst. De regel over de versie die je wilt, is deze:

```text
drupal/core-recommended 10.6.24 requires drupal/core 10.6.24 -> found drupal/core[10.6.24] but these were not loaded, because they are affected by security advisories ("PKSA-jny8-frgs-hf8q").
```

Die melding geldt niet voor Drupal 10. Ze gaat over HTMX, een bibliotheek die niet in Drupal 10 zit. Volgens [de lijst van Drupal zelf](https://packages.drupal.org/8/security-advisories?packages[]=drupal/core) begint het probleem bij 11.2.0. De melding die Composer leest, [die van Packagist](https://packagist.org/api/security-advisories/?packages[]=drupal/core), noemt elke versie onder 11.3.14, en dus heel Drupal 10.

Laat Composer deze ene melding overslaan:

```sh
composer config --json audit.ignore '["PKSA-jny8-frgs-hf8q"]'
composer update "drupal/core-*" --with-all-dependencies
vendor/bin/drush updatedb
```

Dit werkt met Composer 2.9.8, 2.10.3 en 2.11.4. Versie 2.8.12 installeert de update ook zonder. Heeft je project al een lijst met meldingen die je overslaat, zet dan `--merge` bij het eerste commando, want anders vervang je die lijst. Laat de controle zelf aan staan. Die houdt ook 10.6.23 tegen, en daar heeft ze gelijk.

De update verandert hoe JSON:API filtert en sorteert. Leest een app of een andere website je content uit, test dat dan voor je live gaat.

## Vier controles terwijl je nog op Drupal 10 zit

### 1. PHP en de database

Drupal 11 vraagt van allebei een nieuwere versie. Dit zijn de laagste versies volgens de code van 10.6.24 en 11.5.1:

| Nodig      | Drupal 10.6 | Drupal 11.5 |
| ---------- | ----------- | ----------- |
| PHP        | 8.1         | 8.3         |
| MySQL      | 5.7.8       | 8.0         |
| MariaDB    | 10.3.7      | 10.6        |
| PostgreSQL | 12          | 16          |
| SQLite     | 3.26        | 3.45        |

Zo zie je wat je site nu gebruikt:

```sh
vendor/bin/drush php:eval 'print PHP_VERSION . " " . \Drupal::database()->databaseType() . " " . \Drupal::database()->version() . "\n";'
```

### 2. Modules die Drupal 11 weigeren

```sh
composer why-not --locked drupal/core 11.5.1 | grep "drupal/core ("
```

Je ziet altijd `drupal/core-recommended`, want dat is Drupal zelf. Elke andere regel is een module die de upgrade tegenhoudt. Wij probeerden het met acht veelgebruikte modules, waarvan één in een oudere versie. Die bleef over:

```text
drupal/webform             6.2.13  requires         drupal/core (^10.2)
```

Webform 6.3 werkt op Drupal 10 en op 11. Je kunt hem dus nu al bijwerken en los van de grote upgrade testen. Doe dat met elke module op je lijst.

### 3. Zes modules die uit Drupal verdwenen zijn

Action UI, Book, Forum, Statistics, Tour en Tracker zitten niet meer in Drupal 11. Kijk welke er aan staan:

```sh
vendor/bin/drush pm:list --status=enabled --format=list | grep -xE "action|book|forum|statistics|tour|tracker"
```

Zet uit wat je niet gebruikt, met `vendor/bin/drush pm:uninstall` en de namen erachter. Daarmee verwijder je ook de gegevens van die module. Forum weigert tot je de termen in de woordenlijst Forums hebt verwijderd.

We hebben de upgrade ook geprobeerd met alle zes nog aan. Composer was klaar zonder waarschuwing, en daarna stopte het bijwerken van de database halverwege:

```text
[error]  The module action does not exist.
[error]  Update aborted by: text_update_11001, search_update_11401
```

Gebruik je er wel een, installeer dan voor de upgrade de losse versie van drupal.org. Het statusrapport van Drupal vraagt daar achteraf ook om. Die route hebben we niet geprobeerd.

### 4. Je eigen code

```sh
composer require --dev mglaman/phpstan-drupal phpstan/phpstan-deprecation-rules phpstan/extension-installer
vendor/bin/phpstan analyse web/modules/custom
```

PHPStan leest je code en noemt wat er niet meer in Drupal 11 zit. In onze module vond het dit:

```text
Call to deprecated function watchdog_exception():
in drupal:10.1.0 and is removed from drupal:11.0.0. Use
  Use \Drupal\Core\Utility\Error::logException() instead.
```

Zo'n functie staat in de code die fouten afhandelt. Na de upgrade openden onze homepage en de inlogpagina gewoon. De module ging pas stuk toen er iets anders misging, en dat vind je niet door de site heen te klikken. Zet ook `^10 || ^11` achter `core_version_requirement` in het `.info.yml`-bestand van de module, anders meldt Drupal dat de module niet past.

## De upgrade

Werk op een aparte branch, met een kopie van de database.

```sh
composer config allow-plugins.symfony/runtime true
composer require --no-update "drupal/core-recommended:^11.5" "drupal/core-composer-scaffold:^11.5" "drupal/core-project-message:^11.5" "drush/drush:^13"
composer update
vendor/bin/drush updatedb
vendor/bin/drush cache:rebuild
```

De eerste regel is nieuw sinds Drupal 11.4, dat met `symfony/runtime` opstart. In een terminal vraagt Composer of je dat pakket vertrouwt. In een pipeline kan niemand antwoorden. Composer stopt daar en laat een half geïnstalleerde map `vendor` achter.

Bekijk daarna twee bestanden:

```sh
git diff web/.htaccess web/robots.txt
```

Composer zet bij de upgrade de versies van Drupal zelf terug. Een regel die wij aan `.htaccess` hadden toegevoegd, was weg.

Op Drupal 11 heb je de uitzondering uit de eerste stap niet meer nodig. Haal hem weg met `composer config --unset audit.ignore`, tenzij er nog andere meldingen in die lijst staan.

## Waarom niet meteen naar Drupal 12

Drupal 12 kwam op 11 december 2026 uit. Het werkt sites bij vanaf 11.3, dus je gaat hoe dan ook via Drupal 11. Het vraagt ook PHP 8.5, en de nieuwste Webform en Paragraphs werkten er op 26 december nog niet mee.

## Hoeveel er nog op Drupal 10 draait

In 2026 publiceerde Drupal 20 beveiligingsmeldingen over de core. 18 daarvan golden voor Drupal 10. Wat er nu nog bij komt, blijft daar open.

[Packagist telt](https://packagist.org/packages/drupal/core/stats) hoe vaak elke versie van de core per dag wordt geïnstalleerd:

| Maand                        | Drupal 10 | Drupal 11 |
| ---------------------------- | --------- | --------- |
| December 2025                | 61,7%     | 33,4%     |
| Juni 2026                    | 47,4%     | 49,4%     |
| December 2026, tot en met 24 | 15,5%     | 81,3%     |

Dit zijn installaties met Composer, bijvoorbeeld elke keer dat een site live gaat. Een site waar niemand aan werkt, telt niet mee. Het echte aandeel van Drupal 10 is dus waarschijnlijk hoger.
