# The PHP the Portal64 oracle runs on (scripts/portal64-oracle/README.md):
# PHP 7.4 CLI, the last line Portal64's PHP 5-era code runs on without
# changes, plus mysqli (Portal64's database class).
FROM php:7.4-cli
RUN docker-php-ext-install mysqli >/dev/null
