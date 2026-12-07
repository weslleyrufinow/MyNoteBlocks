/**
 * MyNoteBlocks - Sistema de Internacionalização (i18n)
 * Usa chrome.i18n nativo no modo 'auto' (idiomas do navegador)
 * e suporta troca manual instantânea entre os 8 idiomas incluídos.
 */

(function (global) {
  const SUPPORTED_LOCALES = ['auto', 'en', 'pt_BR', 'es', 'fr', 'de', 'it', 'ja', 'zh_CN'];

  const LOCALE_HTML_LANG = {
    en: 'en',
    pt_BR: 'pt-BR',
    es: 'es',
    fr: 'fr',
    de: 'de',
    it: 'it',
    ja: 'ja',
    zh_CN: 'zh-CN'
  };

  class I18nManager {
    constructor() {
      this.mode = 'auto';
      this.customMessages = null;
      this.fallbackMessages = null;
    }

    async _loadLocaleFile(locale) {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
        const url = chrome.runtime.getURL(`_locales/${locale}/messages.json`);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      }
      return null;
    }

    async init(preferredLocale = 'auto') {
      const normalized = SUPPORTED_LOCALES.includes(preferredLocale) ? preferredLocale : 'auto';
      this.mode = normalized;

      if (normalized === 'auto') {
        this.customMessages = null;
        if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) {
          document.documentElement.lang = chrome.i18n.getUILanguage() || 'en';
        }
        return;
      }

      try {
        this.customMessages = await this._loadLocaleFile(normalized);
        if (!this.fallbackMessages && normalized !== 'en') {
          this.fallbackMessages = await this._loadLocaleFile('en').catch(() => null);
        }
        if (typeof document !== 'undefined') {
          document.documentElement.lang = LOCALE_HTML_LANG[normalized] || normalized;
        }
      } catch (err) {
        console.warn(`[MyNoteBlocks] Falha ao carregar idioma '${normalized}', usando automático:`, err);
        this.mode = 'auto';
        this.customMessages = null;
      }
    }

    _formatMessage(entry, substitutions) {
      if (!entry || typeof entry.message !== 'string') return '';
      let msg = entry.message;
      const subs = Array.isArray(substitutions)
        ? substitutions
        : substitutions !== undefined && substitutions !== null
          ? [String(substitutions)]
          : [];

      if (subs.length > 0) {
        // Substitui placeholders nomeados ($COUNT$, etc.) se definidos no messages.json
        if (entry.placeholders) {
          for (const [phName, phDef] of Object.entries(entry.placeholders)) {
            if (phDef && phDef.content) {
              const match = /^\$(\d+)$/.exec(phDef.content);
              if (match) {
                const idx = Number(match[1]) - 1;
                const val = subs[idx] !== undefined ? String(subs[idx]) : '';
                msg = msg.replace(new RegExp(`\\$${phName}\\$`, 'gi'), val);
              }
            }
          }
        }
        // Substitui $1, $2...
        subs.forEach((val, idx) => {
          msg = msg.replace(new RegExp(`\\$${idx + 1}`, 'g'), String(val));
        });
      }
      return msg;
    }

    t(key, substitutions = [], fallbackText = '') {
      if (!key) return fallbackText;

      if (this.mode !== 'auto' && this.customMessages) {
        const entry = this.customMessages[key] || (this.fallbackMessages && this.fallbackMessages[key]);
        if (entry) {
          const formatted = this._formatMessage(entry, substitutions);
          if (formatted) return formatted;
        }
      }

      if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
        const subs = Array.isArray(substitutions)
          ? substitutions.map(String)
          : substitutions !== undefined && substitutions !== null
            ? [String(substitutions)]
            : undefined;
        const msg = chrome.i18n.getMessage(key, subs);
        if (msg) return msg;
      }

      return fallbackText || key;
    }

    applyToDocument(root = typeof document !== 'undefined' ? document : null) {
      if (!root) return;

      root.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        const translated = this.t(key, [], el.textContent);
        if (translated) el.textContent = translated;
      });

      root.querySelectorAll('[data-i18n-html]').forEach((el) => {
        const key = el.getAttribute('data-i18n-html');
        const translated = this.t(key, [], el.innerHTML);
        if (translated) el.innerHTML = translated;
      });

      root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
        const key = el.getAttribute('data-i18n-placeholder');
        const translated = this.t(key, [], el.getAttribute('placeholder') || '');
        if (translated) el.setAttribute('placeholder', translated);
      });

      root.querySelectorAll('[data-i18n-title]').forEach((el) => {
        const key = el.getAttribute('data-i18n-title');
        const translated = this.t(key, [], el.getAttribute('title') || '');
        if (translated) el.setAttribute('title', translated);
      });
    }
  }

  global.MyNoteBlocksI18n = new I18nManager();
  global.t = (key, subs, fallback) => global.MyNoteBlocksI18n.t(key, subs, fallback);
})(typeof globalThis !== 'undefined' ? globalThis : window);
