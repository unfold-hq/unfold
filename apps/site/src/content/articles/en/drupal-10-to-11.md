---
title: Drupal 10 has ended. Install its last update, then go to 11
description: Composer refuses the last security update of Drupal 10. How to install it anyway, and four checks before you upgrade to Drupal 11.
published: 2026-12-26
---

Drupal 10 stopped in December 2026. Its last version, 10.6.24, fixes a critical vulnerability, and recent versions of Composer refuse to install it. Below is how to get that update in today, and then how to get to Drupal 11. We ran every command on 26 December 2026, on a test site with Drupal's standard profile and one module of our own.

## Install 10.6.24 first

Version 10.6.24 came out on 16 December for [SA-CORE-2026-020](https://www.drupal.org/sa-core-2026-020). The hole is in JSON:API, the module that gives apps and other websites access to your content. Everything older than 10.6.24 has it. Drupal 11.3 has it too and got no fix, so go from there to 11.4.15 or 11.5.1.

```sh
composer update "drupal/core-*" --with-all-dependencies
```

Composer 2.9 and newer stop with a long list. The line about the version you want is this one:

```text
drupal/core-recommended 10.6.24 requires drupal/core 10.6.24 -> found drupal/core[10.6.24] but these were not loaded, because they are affected by security advisories ("PKSA-jny8-frgs-hf8q").
```

That advisory doesn't apply to Drupal 10. It is about HTMX, a library that Drupal 10 doesn't contain. [Drupal's own list](https://packages.drupal.org/8/security-advisories?packages[]=drupal/core) says the problem starts at 11.2.0. The entry Composer reads, [on Packagist](https://packagist.org/api/security-advisories/?packages[]=drupal/core), marks every version below 11.3.14, so all of Drupal 10.

Tell Composer to skip this one advisory:

```sh
composer config --json audit.ignore '["PKSA-jny8-frgs-hf8q"]'
composer update "drupal/core-*" --with-all-dependencies
vendor/bin/drush updatedb
```

This works with Composer 2.9.8, 2.10.3 and 2.11.4. Version 2.8.12 installs the update without it. If your project already has a list of ignored advisories, add `--merge` to the first command, because otherwise you replace that list. Leave the check itself on. It also stops you from installing 10.6.23, and there it is right.

The fix changes how JSON:API filters and sorts. If an app or another website reads your content, test that before you go live.

## Four checks while you are still on Drupal 10

### 1. PHP and the database

Drupal 11 asks for newer versions of both. These are the lowest versions in the code of 10.6.24 and 11.5.1:

| Needs      | Drupal 10.6 | Drupal 11.5 |
| ---------- | ----------- | ----------- |
| PHP        | 8.1         | 8.3         |
| MySQL      | 5.7.8       | 8.0         |
| MariaDB    | 10.3.7      | 10.6        |
| PostgreSQL | 12          | 16          |
| SQLite     | 3.26        | 3.45        |

This shows what your site uses now:

```sh
vendor/bin/drush php:eval 'print PHP_VERSION . " " . \Drupal::database()->databaseType() . " " . \Drupal::database()->version() . "\n";'
```

### 2. Modules that don't accept Drupal 11

```sh
composer why-not --locked drupal/core 11.5.1 | grep "drupal/core ("
```

You always see `drupal/core-recommended`, because that is Drupal itself. Every other line is a module in your way. We tried it with eight much-used modules, one of them in an older version, and that one was left:

```text
drupal/webform             6.2.13  requires         drupal/core (^10.2)
```

Webform 6.3 accepts both Drupal 10 and 11, so you can update it now and test it apart from the big upgrade. Do that with every module on your list.

### 3. Six modules that are gone from Drupal

Action UI, Book, Forum, Statistics, Tour and Tracker are not in Drupal 11 any more. See which ones are on:

```sh
vendor/bin/drush pm:list --status=enabled --format=list | grep -xE "action|book|forum|statistics|tour|tracker"
```

Turn off what you don't use, with `vendor/bin/drush pm:uninstall` and the names. This also deletes the data of that module. Forum refuses until you delete the terms in its Forums vocabulary.

We also tried the upgrade with all six still on. Composer finished without a warning, and then the database update stopped halfway:

```text
[error]  The module action does not exist.
[error]  Update aborted by: text_update_11001, search_update_11401
```

If you do use one of them, install its separate version from drupal.org before the upgrade. Drupal's status report asks for the same thing afterwards. We didn't try that route.

### 4. Your own code

```sh
composer require --dev mglaman/phpstan-drupal phpstan/phpstan-deprecation-rules phpstan/extension-installer
vendor/bin/phpstan analyse web/modules/custom
```

PHPStan reads your code and names what Drupal 11 removed. In our module it found this:

```text
Call to deprecated function watchdog_exception():
in drupal:10.1.0 and is removed from drupal:11.0.0. Use
  Use \Drupal\Core\Utility\Error::logException() instead.
```

Functions like this one sit in the code that handles errors. After the upgrade our home page and login page opened normally. The module only crashed once something else went wrong, and you don't find that by clicking through the site. Also put `^10 || ^11` after `core_version_requirement` in the module's `.info.yml`, or Drupal reports the module as incompatible.

## The upgrade

Work on a separate branch, with a copy of the database.

```sh
composer config allow-plugins.symfony/runtime true
composer require --no-update "drupal/core-recommended:^11.5" "drupal/core-composer-scaffold:^11.5" "drupal/core-project-message:^11.5" "drush/drush:^13"
composer update
vendor/bin/drush updatedb
vendor/bin/drush cache:rebuild
```

The first line is new since Drupal 11.4, which uses `symfony/runtime` to start. In a terminal Composer asks whether you trust it. In a pipeline nobody can answer, so Composer stops there and leaves a half-installed `vendor` folder behind.

Then look at two files:

```sh
git diff web/.htaccess web/robots.txt
```

Composer puts Drupal's own versions back during the update. A line we had added to `.htaccess` was gone.

On Drupal 11 you no longer need the exception from the first step. Remove it with `composer config --unset audit.ignore`, unless there are other advisories in that list.

## Why not straight to Drupal 12

Drupal 12 came out on 11 December 2026. It updates sites from 11.3 and up, so you pass through Drupal 11 anyway. It also needs PHP 8.5, and the newest Webform and Paragraphs didn't accept it yet on 26 December.

## How much still runs on Drupal 10

In 2026 Drupal published 20 security advisories for its core, and 18 of them applied to Drupal 10. Whatever comes next stays open there.

[Packagist counts](https://packagist.org/packages/drupal/core/stats) how often each version of Drupal's core is installed per day:

| Month                         | Drupal 10 | Drupal 11 |
| ----------------------------- | --------- | --------- |
| December 2025                 | 61.7%     | 33.4%     |
| June 2026                     | 47.4%     | 49.4%     |
| December 2026, up to the 24th | 15.5%     | 81.3%     |

These are installations with Composer, for example each time a site is deployed. A site nobody works on doesn't count, so the real share of Drupal 10 is probably higher.
