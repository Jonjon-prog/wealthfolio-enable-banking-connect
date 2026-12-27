import { Icons, useNumberFormatting } from '@wealthfolio/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { BankText } from '../lib/bank-transaction';
import { importedTexts } from '../lib/mapping';
import { msg } from '../lib/message';
import { isValidPattern, type Rewrite } from '../lib/rewrite';
import { useCardEntry, type CardEntry } from './card-entry';
import { Note, Sentences } from './ui';

// Sample bank texts for the preview: data, like what a bank sends, so they are not translated.
const EXAMPLES: BankText[] = [
  { counterparty: 'LA BOULANGERIE DU MARCHE', remittance: 'PAIEMENT PAR CARTE X3480 25/11' },
  { counterparty: 'SUPERMARCHE CENTRAL', remittance: 'PAIEMENT PAR CARTE X3480 24/11 PARIS' },
  { counterparty: 'Atelier Martin', remittance: 'VIREMENT EN VOTRE FAVEUR Loyer novembre' },
];

/**
 * The description rewrite, folded on what it does. The rules being written stay in the card, folded or not, until they
 * are saved; `rules` are the saved ones, missing until they are read, when nothing can be written yet.
 */
export function RewriteRulesCard({
  rules,
  unread,
  onRetry,
  onSave,
  readTexts,
  onEntry,
}: {
  rules: Rewrite[] | undefined;
  /** The saved rules could not be read: said in place of loading, with Retry. */
  unread?: boolean;
  onRetry?: () => void;
  /** Says whether they were saved. */
  onSave: (rules: Rewrite[]) => Promise<boolean>;
  /** The bank's texts of the latest transactions, to try the rules on. */
  readTexts: () => Promise<BankText[]>;
  onEntry?: (entry: CardEntry) => void;
}) {
  const { t } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const id = useId();
  const [draft, setDraft] = useState<Rewrite[]>();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [texts, setTexts] = useState<BankText[]>();
  const addButton = useRef<HTMLButtonElement>(null);
  /** The rule just added, whose field takes the focus. */
  const added = useRef<number>(undefined);

  const saved = rules ?? [];
  const current = draft ?? saved;
  const dirty = draft !== undefined && JSON.stringify(draft) !== JSON.stringify(saved);
  const empty = !current.length && !dirty;
  useCardEntry(onEntry, { unsaved: dirty, saving });
  const shown = open && !empty;

  useEffect(() => {
    if (!shown || texts) return;
    let wanted = true;
    void readTexts().then((read) => {
      if (wanted) setTexts(read);
    });
    return () => {
      wanted = false;
    };
  }, [shown, texts, readTexts]);

  const change = (index: number, patch: Partial<Rewrite>) =>
    setDraft(current.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));

  const add = () => {
    added.current = current.length;
    setDraft([...current, { pattern: '', replacement: '' }]);
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      // Kept when the save failed: the rules typed are still to save.
      if (await onSave(current.filter((rule) => rule.pattern))) setDraft(undefined);
    } finally {
      setSaving(false);
    }
  };

  const addRule = (
    <button ref={addButton} className="ebs-btn ebs-btn-sm" disabled={saving} onClick={add}>
      <Icons.Plus aria-hidden="true" />
      {t('rewrite.add')}
    </button>
  );
  const summary = rules
    ? saved.length
      ? t('rewrite.summary', { count: saved.length })
      : t('rewrite.empty')
    : unread
      ? t('rewrite.unread')
      : t('common.loading');
  const heading = (
    <span className="ebs-adv-t">
      <strong>{t('rewrite.title')}</strong>
      <span>{summary}</span>
    </span>
  );
  const previewed = texts?.length ? texts : EXAMPLES;

  return (
    <section className="ebs-adv">
      <div className="ebs-adv-head">
        {empty ? (
          <div className="ebs-adv-toggle">{heading}</div>
        ) : (
          <button
            className="ebs-adv-toggle"
            aria-expanded={open}
            aria-controls={open ? `${id}-body` : undefined}
            onClick={() => setOpen(!open)}
          >
            <Icons.ChevronRight className="ebs-caret" aria-hidden="true" />
            {heading}
          </button>
        )}
        {dirty && <span className="ebs-badge warn">{t('rewrite.unsaved')}</span>}
        <span className="ebs-badge plain ebs-adv-tag">{t('rewrite.advanced')}</span>
        {empty && rules && addRule}
        {!rules && unread && (
          <button className="ebs-btn ebs-btn-sm" onClick={onRetry}>
            {t('settings.retry')}
          </button>
        )}
      </div>

      {shown && (
        <div id={`${id}-body`} className="ebs-adv-body">
          <p className="ebs-muted">
            <Sentences wording={msg('rewrite.intro')} />
          </p>
          <div className="ebs-rg">
            <div className="ebs-rules">
              {current.length ? (
                <div className="ebs-rule head" aria-hidden="true">
                  <span />
                  <span>{t('rewrite.find')}</span>
                  <span>{t('rewrite.replaceWith')}</span>
                  <span />
                </div>
              ) : (
                <span className="ebs-muted">
                  <Sentences wording={msg('rewrite.empty')} />
                </span>
              )}
              {current.map((rule, i) => {
                const n = formatDecimal(i + 1);
                const invalid = rule.pattern !== '' && !isValidPattern(rule.pattern);
                return (
                  <div key={i} className="ebs-rule">
                    <span className="ebs-rule-n" aria-hidden="true">
                      {n}
                    </span>
                    <input
                      ref={(field) => {
                        if (!field || added.current !== i) return;
                        added.current = undefined;
                        field.focus();
                      }}
                      className="ebs-input ebs-mono ebs-rule-f"
                      dir="ltr"
                      aria-label={t('rewrite.patternLabel', { n })}
                      aria-invalid={invalid}
                      value={rule.pattern}
                      disabled={saving}
                      spellCheck={false}
                      onChange={(e) => change(i, { pattern: e.target.value })}
                    />
                    <input
                      className="ebs-input ebs-mono ebs-rule-r"
                      dir="auto"
                      aria-label={t('rewrite.replacementLabel', { n })}
                      placeholder={t('rewrite.replacementPlaceholder')}
                      value={rule.replacement}
                      disabled={saving}
                      spellCheck={false}
                      onChange={(e) => change(i, { replacement: e.target.value })}
                    />
                    <button
                      className="ebs-btn ebs-btn-ghost ebs-ib ebs-rule-x"
                      aria-label={t('rewrite.removeLabel', { n })}
                      title={t('rewrite.removeLabel', { n })}
                      disabled={saving}
                      onClick={() => {
                        setDraft(current.filter((_, j) => j !== i));
                        addButton.current?.focus();
                      }}
                    >
                      <Icons.X aria-hidden="true" />
                    </button>
                    {invalid && (
                      <span className="ebs-rule-e">
                        <Note tone="warn">{t('rewrite.invalid')}</Note>
                      </span>
                    )}
                  </div>
                );
              })}
              <div className="ebs-rules-foot">
                {addRule}
                <span className="ebs-small ebs-muted">
                  <Sentences wording={msg('rewrite.syntax')} />
                </span>
              </div>
            </div>
            <div className="ebs-prev" aria-busy={!texts}>
              <h3>
                {!texts ? t('common.loading') : texts.length ? t('rewrite.preview') : t('rewrite.previewExamples')}
              </h3>
              {texts && (
                <ul>
                  {previewed.map((text) => {
                    const { payee, description: before } = importedTexts(text, []);
                    const { description: after } = importedTexts(text, current);
                    const same = after === before;
                    return (
                      <li key={before} className={same ? 'same' : undefined}>
                        {payee && <span className="ebs-small ebs-muted">{t('rewrite.payee', { name: payee })}</span>}
                        <span className="ebs-mono ebs-muted">
                          <bdi>{before}</bdi>
                        </span>
                        <span className="ebs-prev-b">
                          <Icons.ArrowRight aria-hidden="true" />
                          <span dir="auto">{same ? t('rewrite.unchanged') : after || t('rewrite.emptied')}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
          <div className="ebs-adv-foot">
            <p className="ebs-small ebs-muted">
              <Sentences wording={msg('rewrite.scope')} />
            </p>
            <button
              className="ebs-btn ebs-btn-sm ebs-btn-primary"
              disabled={!dirty || saving}
              onClick={() => void save()}
            >
              {t('rewrite.save')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
