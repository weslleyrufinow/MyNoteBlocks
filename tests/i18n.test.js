const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const LOCALES = ['en', 'pt_BR', 'es', 'fr', 'de', 'it', 'ja', 'zh_CN'];

function loadLocale(locale) {
  const filePath = path.join(ROOT, '_locales', locale, 'messages.json');
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

describe('MyNoteBlocks - Internacionalização (i18n)', () => {
  it('todos os 8 idiomas devem existir, ser JSON válidos e ter 100% de paridade de chaves com en', () => {
    const enMessages = loadLocale('en');
    const enKeys = Object.keys(enMessages).sort();
    assert.ok(enKeys.length > 50, 'en/messages.json deve conter as chaves da interface');

    for (const locale of LOCALES) {
      const messages = loadLocale(locale);
      const keys = Object.keys(messages).sort();
      assert.deepEqual(keys, enKeys, `Chaves do idioma '${locale}' divergem de 'en'`);

      for (const k of keys) {
        assert.equal(typeof messages[k].message, 'string', `Chave '${k}' em '${locale}' sem string message`);
        assert.ok(messages[k].message.trim().length > 0, `Chave '${k}' em '${locale}' está vazia`);
      }
    }
  });

  it('todas as chaves __MSG_*__ do manifest.json devem existir nos 8 idiomas', () => {
    const manifestRaw = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw);
    assert.equal(manifest.default_locale, 'en');

    const msgMatches = [...manifestRaw.matchAll(/__MSG_([a-zA-Z0-9_]+)__/g)].map((m) => m[1]);
    assert.ok(msgMatches.length >= 4, 'manifest.json deve usar tokens __MSG_*__');

    for (const locale of LOCALES) {
      const messages = loadLocale(locale);
      for (const key of msgMatches) {
        assert.ok(messages[key], `Token __MSG_${key}__ do manifest ausente em '${locale}'`);
      }
    }
  });

  it('todas as chaves data-i18n* dos HTMLs devem existir em en/messages.json', () => {
    const enMessages = loadLocale('en');
    const htmlFiles = ['popup.html', 'sidepanel.html', 'options.html'];

    for (const file of htmlFiles) {
      const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const attrMatches = [...html.matchAll(/data-i18n(?:-[a-z]+)?="([a-zA-Z0-9_]+)"/g)].map((m) => m[1]);
      assert.ok(attrMatches.length > 0, `${file} deve possuir atributos data-i18n`);

      for (const key of attrMatches) {
        assert.ok(enMessages[key], `Chave '${key}' usada em ${file} não existe em _locales/en/messages.json`);
      }
    }
  });

  it('i18n.js deve formatar placeholders $1 corretamente via fallback/customMessages', async () => {
    require('../i18n.js');
    const manager = global.MyNoteBlocksI18n;
    manager.mode = 'pt_BR';
    manager.customMessages = loadLocale('pt_BR');
    assert.equal(manager.t('footerNotesPlural', [5]), '5 notas salvas');
    assert.equal(manager.t('toastStyleChanged', ['Post-it Amarelo']), 'Estilo: Post-it Amarelo');
  });
});
