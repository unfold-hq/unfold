import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { everyText, arranged, fileOf, languages, languagesRoot, misfits, missing, readDictionaries, written } from './languages/dictionary.mjs';

function write(language, dictionaries) {
  const folder = join(languagesRoot, language);
  rmSync(folder, { recursive: true, force: true });
  for (const [name, entries] of dictionaries) {
    const file = join(folder, `${name}.json`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, written(entries));
  }
}

const texts = everyText();
for (const language of languages) {
  const dictionaries = arranged(texts, readDictionaries(language));
  write(language, dictionaries);
  const left = missing(texts, dictionaries), wrong = misfits(dictionaries);
  for (const { path, line, key } of left) console.log(`${fileOf(path)}:${line}  ${key}`);
  for (const message of wrong) console.log(message);
  console.log(left.length || wrong.length
    ? `${left.length} texts have no words in ${language} yet. They stand in languages/${language} with "": fill them in, or write null for a text that is not for a person. ${wrong.length} translations do not fit their sentence.`
    : `Every text of the app has its words in ${language}.`);
  if (left.length || wrong.length) process.exitCode = 1;
}
