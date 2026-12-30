# Shop

A command line program for a small shop, in plain JavaScript on Node 26 without packages.

- `node shop.js <command>` runs a command. `shop.js` lists the commands; each command has a file of its own in `commands/`.
- Everything the program keeps goes in the one file that the environment variable `SHOP_FILE` names.
- Tests are in `test/` and run with `node --test`.
- Keep a change small. Commit with a Conventional Commit message.
