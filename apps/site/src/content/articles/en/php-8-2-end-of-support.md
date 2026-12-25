---
title: PHP 8.2 gets no security fixes after 31 December 2026
description: What you miss from January, which PHP version to choose, and four checks that show what stands in the way of the upgrade.
published: 2026-12-25
---

The PHP project stops fixing security holes in PHP 8.2 on 31 December 2026. The four checks below show whether your upgrade is an afternoon of work or a project. We ran every command on 25 December 2026.

## What you miss from January

The PHP project released seven versions of PHP 8.2 in 2026. [Its changelog](https://www.php.net/ChangeLog-8.php) lists 50 fixed vulnerabilities with a CVE number for them, 15 of those in 8.2.37 on 17 December. Some are in parts of PHP you don't use. New ones in 8.2 stay open.

PHP 8.1 shows what a year without fixes adds up to. The PHP project stopped with it on 31 December 2025. Ubuntu still patches its own copy in Ubuntu 22.04, and [shipped nine security updates for it in 2026](https://archive.ubuntu.com/ubuntu/pool/main/p/php8.1/), for 51 CVE numbers.

Does your PHP come from your Linux distribution? Ask how long it keeps patching 8.2. You may have more time than the table below says.

## Choose 8.5, or 8.4 if a package is not ready

| PHP | Bug fixes until  | Security fixes until |
| --- | ---------------- | -------------------- |
| 8.3 | 31 December 2025 | 31 December 2027     |
| 8.4 | 31 December 2026 | 31 December 2028     |
| 8.5 | 31 December 2027 | 31 December 2029     |
| 8.6 | 31 December 2028 | 31 December 2030     |

These dates come from [php.net](https://www.php.net/supported-versions.php). With 8.3 you do this again next year. PHP 8.6 came out on 19 November 2026, so expect more packages that don't accept it yet.

Your framework sets the lower limit. This is the oldest PHP version each one installs on, read from [Packagist](https://packagist.org) on 25 December 2026:

| Framework         | Oldest PHP version |
| ----------------- | ------------------ |
| Laravel 11 and 12 | 8.2                |
| Laravel 13        | 8.3                |
| Symfony 7.4       | 8.2                |
| Symfony 8         | 8.4                |
| Drupal 10.6       | 8.1                |
| Drupal 11         | 8.3                |
| Drupal 12         | 8.5                |
| TYPO3 13 and 14   | 8.2                |

If you run Drupal 10 on PHP 8.2, upgrade PHP first. Composer installs Drupal 10.6 on 8.3, 8.4 and 8.5, and refuses Drupal 11 on 8.2.

## Four checks

### 1. Which version runs on the server

```sh
php -v
```

Run this on the server, because the version on your laptop can differ. The website can also use another version than the command line. Your hosting panel or the PHP-FPM configuration shows which one.

### 2. Which packages refuse the new version

```sh
composer why-not php 8.4
```

Composer lists each installed package that doesn't accept PHP 8.4. We tried it on a project with Laravel 10 and Passport 11, and one package was in the way:

```text
lcobucci/jwt 5.0.0 requires php (~8.1.0 || ~8.2.0)
```

If nothing is in the way, Composer says `There is no installed package depending on "php" in versions not matching 8.4`. Add `--locked` if you haven't run `composer install` in that folder.

### 3. Whether Composer can solve it

Do this on a separate branch:

```sh
composer config platform.php 8.4.0
composer update --dry-run
```

The first command changes `composer.json`, so Composer calculates as if your server runs 8.4. The second one shows what would change and installs nothing.

In our project this failed at first, because `composer.json` asked for exactly version 5.0.0 of `lcobucci/jwt`. With `^5.0`, Composer picked 5.7.0 and nothing was in the way any more. A package without a version for 8.4 takes more work: you replace it, take it over or remove it. Count those packages first when you estimate the upgrade.

### 4. What PHP says about your own code

```sh
docker run --rm -v "$PWD":/app -w /app php:8.4-cli \
  sh -c 'find . -path ./vendor -prune -o -name "*.php" -exec php -l {} \;' \
  | grep -v '^No syntax errors'
```

This reads every PHP file outside `vendor` with PHP 8.4 and runs none of your code. A parameter such as `DateTime $since = null` gives this message:

```text
Deprecated: Order::total(): Implicitly marking parameter $since as nullable is deprecated, the explicit nullable type must be used instead in ./src/Order.php on line 3
```

That code still works on 8.4 and 8.5. Write `?DateTime $since = null` to get rid of the message. Then run your tests on the new version, because this check only finds what PHP sees when it reads a file.

## Two changes these checks don't show

Four extensions are gone from PHP 8.4. `imap`, `oci8`, `pdo_oci` and `pspell` [moved to PECL](https://www.php.net/manual/en/migration84.removed-extensions.php), so you install them separately. Look for `imap_` in your code if the application reads a mailbox.

Creating a password hash takes longer. `password_hash()` [uses cost 12 instead of 10](https://www.php.net/manual/en/migration84.other-changes.php) since PHP 8.4. On our machine one hash went from 57 to 228 milliseconds. That is safer. Tests that create many users can get slower.

## How many installations still use 8.2

Packagist, where PHP projects get their packages, [counts installations per PHP version](https://packagist.org/php-statistics):

| Month                         | PHP 8.2 | Older than 8.2 |
| ----------------------------- | ------- | -------------- |
| December 2025                 | 20.5%   | 19.3%          |
| June 2026                     | 14.3%   | 13.2%          |
| December 2026, up to the 25th | 7.6%    | 5.3%           |

Together that is still more than one in eight. An application nobody works on installs no packages, so it is missing from these numbers.
