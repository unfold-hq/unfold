---
title: PHP 8.2 krijgt na 31 december 2026 geen beveiligingsupdates meer
description: Wat je vanaf januari mist, welke PHP-versie je kiest en vier controles die laten zien wat de upgrade tegenhoudt.
published: 2026-12-25
---

Het PHP-project dicht vanaf 1 januari 2027 geen lekken meer in PHP 8.2. Met de vier controles hieronder zie je of je upgrade een middag werk is of een project. We hebben elk commando op 25 december 2026 zelf uitgevoerd.

## Wat je vanaf januari mist

Het PHP-project bracht in 2026 zeven versies van PHP 8.2 uit. In [de changelog](https://www.php.net/ChangeLog-8.php) staan daarbij 50 gedichte lekken met een CVE-nummer, waarvan 15 in 8.2.37 van 17 december. Een deel zit in onderdelen van PHP die jij niet gebruikt. Nieuwe lekken in 8.2 blijven open.

Aan PHP 8.1 zie je wat er in een jaar bij komt. Het PHP-project stopte daarmee op 31 december 2025. Ubuntu werkt zijn eigen versie in Ubuntu 22.04 nog wel bij en [bracht daar in 2026 negen beveiligingsupdates voor uit](https://archive.ubuntu.com/ubuntu/pool/main/p/php8.1/), voor 51 CVE-nummers.

Komt jouw PHP uit je Linux-distributie? Vraag dan na hoelang die 8.2 nog bijwerkt. Misschien heb je meer tijd dan in de tabel hieronder staat.

## Kies 8.5, of 8.4 als een pakket nog niet zover is

| PHP | Bugfixes tot en met | Beveiligingsupdates tot en met |
| --- | ------------------- | ------------------------------ |
| 8.3 | 31 december 2025    | 31 december 2027               |
| 8.4 | 31 december 2026    | 31 december 2028               |
| 8.5 | 31 december 2027    | 31 december 2029               |
| 8.6 | 31 december 2028    | 31 december 2030               |

Deze datums komen van [php.net](https://www.php.net/supported-versions.php). Met 8.3 doe je dit volgend jaar opnieuw. PHP 8.6 kwam op 19 november 2026 uit, dus reken op meer pakketten die het nog niet accepteren.

Je framework bepaalt de ondergrens. Dit is de oudste PHP-versie waarop elk framework te installeren is, op 25 december 2026 afgelezen van [Packagist](https://packagist.org):

| Framework        | Oudste PHP-versie |
| ---------------- | ----------------- |
| Laravel 11 en 12 | 8.2               |
| Laravel 13       | 8.3               |
| Symfony 7.4      | 8.2               |
| Symfony 8        | 8.4               |
| Drupal 10.6      | 8.1               |
| Drupal 11        | 8.3               |
| Drupal 12        | 8.5               |
| TYPO3 13 en 14   | 8.2               |

Draait je Drupal 10 op PHP 8.2? Doe PHP dan eerst. Composer installeert Drupal 10.6 op 8.3, 8.4 en 8.5, en weigert Drupal 11 op 8.2.

## Vier controles

### 1. Welke versie er op de server draait

```sh
php -v
```

Doe dit op de server, want op je laptop kan een andere versie staan. De website kan ook een andere versie gebruiken dan de opdrachtregel. In je hostingpaneel of de configuratie van PHP-FPM zie je welke dat is.

### 2. Welke pakketten de nieuwe versie weigeren

```sh
composer why-not php 8.4
```

Composer noemt elk geïnstalleerd pakket dat PHP 8.4 niet accepteert. Wij probeerden het op een project met Laravel 10 en Passport 11. Eén pakket hield de overstap tegen:

```text
lcobucci/jwt 5.0.0 requires php (~8.1.0 || ~8.2.0)
```

Houdt niets de overstap tegen, dan zegt Composer `There is no installed package depending on "php" in versions not matching 8.4`. Heb je in die map nog geen `composer install` gedaan, zet er dan `--locked` achter.

### 3. Of Composer het zelf kan oplossen

Doe dit op een aparte branch:

```sh
composer config platform.php 8.4.0
composer update --dry-run
```

Het eerste commando past `composer.json` aan, zodat Composer rekent alsof je server op 8.4 draait. Het tweede laat zien wat er zou veranderen en installeert niets.

Bij ons lukte dat eerst niet, omdat `composer.json` om precies versie 5.0.0 van `lcobucci/jwt` vroeg. Met `^5.0` koos Composer 5.7.0 en hield niets de overstap meer tegen. Een pakket zonder versie voor 8.4 kost meer werk: je vervangt het, neemt het zelf over of haalt het eruit. Tel die pakketten als eerste mee in je schatting.

### 4. Wat PHP van je eigen code vindt

```sh
docker run --rm -v "$PWD":/app -w /app php:8.4-cli \
  sh -c 'find . -path ./vendor -prune -o -name "*.php" -exec php -l {} \;' \
  | grep -v '^No syntax errors'
```

Dit leest elk PHP-bestand buiten `vendor` met PHP 8.4 en voert niets van je code uit. Een parameter als `DateTime $since = null` geeft deze melding:

```text
Deprecated: Order::total(): Implicitly marking parameter $since as nullable is deprecated, the explicit nullable type must be used instead in ./src/Order.php on line 3
```

Die code werkt nog op 8.4 en 8.5. Schrijf `?DateTime $since = null` en de melding is weg. Draai daarna je tests op de nieuwe versie, want deze controle vindt alleen wat PHP ziet als het een bestand leest.

## Twee veranderingen die je zo niet ziet

Vier extensies zitten niet meer in PHP 8.4. `imap`, `oci8`, `pdo_oci` en `pspell` zijn [verhuisd naar PECL](https://www.php.net/manual/en/migration84.removed-extensions.php) en installeer je apart. Leest je applicatie een mailbox uit, zoek dan in je code naar `imap_`.

Een wachtwoordhash maken duurt langer. `password_hash()` [gebruikt sinds PHP 8.4 cost 12 in plaats van 10](https://www.php.net/manual/en/migration84.other-changes.php). Op onze machine ging één hash van 57 naar 228 milliseconden. Dat is veiliger. Tests die veel gebruikers aanmaken, kunnen trager worden.

## Hoeveel installaties nog op 8.2 draaien

Packagist, waar PHP-projecten hun pakketten ophalen, [telt installaties per PHP-versie](https://packagist.org/php-statistics):

| Maand                        | PHP 8.2 | Ouder dan 8.2 |
| ---------------------------- | ------- | ------------- |
| December 2025                | 20,5%   | 19,3%         |
| Juni 2026                    | 14,3%   | 13,2%         |
| December 2026, tot en met 25 | 7,6%    | 5,3%          |

Samen is dat nog ruim één op de acht. Een applicatie waar niemand aan werkt, haalt geen pakketten op en telt dus niet mee.
