import { useState } from 'react';
import { useI18n } from '../i18n';
import { applyRewrites, isValidPattern, type Rewrite } from '../lib/rewrite';

// Sample bank texts for the preview: data, like what a bank sends, so they are not translated.
const EXAMPLES = [
  'LA BOULANGERIE DU MARCHE — PAIEMENT PAR CARTE X3480 25/11',
  'SUPERMARCHE CENTRAL — PAIEMENT PAR CARTE X3480 24/11 PARIS',
  'Atelier Martin — VIREMENT EN VOTRE FAVEUR Loyer novembre',
];

export function RewriteRulesCard({ rules, onSave }: { rules: Rewrite[]; onSave: (rules: Rewrite[]) => Promise<void> }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(rules);
  const dirty = JSON.stringify(draft) !== JSON.stringify(rules);

  const change = (index: number, patch: Partial<Rewrite>) =>
    setDraft(draft.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));

  return (
    <div className="ebs-card" style={{ maxWidth: 760 }}>
      <div className="ebs-row ebs-between">
        <div className="ebs-col" style={{ gap: 2 }}>
          <strong style={{ fontSize: 15 }}>{t('rewrite.title')}</strong>
          <span className="ebs-muted ebs-small">{t('rewrite.subtitle')}</span>
        </div>
        <span className="ebs-pill">{t('rewrite.rules', { count: draft.length })}</span>
      </div>

      {draft.map((rule, i) => {
        const invalid = rule.pattern !== '' && !isValidPattern(rule.pattern);
        return (
          <div key={i} className="ebs-col" style={{ gap: 4 }}>
            <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
              <input
                className="ebs-input"
                aria-label={t('rewrite.patternLabel', { n: i + 1 })}
                aria-invalid={invalid}
                placeholder={t('rewrite.patternPlaceholder')}
                value={rule.pattern}
                onChange={(e) => change(i, { pattern: e.target.value })}
                style={invalid ? { borderColor: 'var(--warning)' } : undefined}
              />
              <span className="ebs-muted ebs-flow" aria-hidden="true" />
              <input
                className="ebs-input"
                aria-label={t('rewrite.replacementLabel', { n: i + 1 })}
                placeholder={t('rewrite.replacementPlaceholder')}
                value={rule.replacement}
                onChange={(e) => change(i, { replacement: e.target.value })}
              />
              <button
                className="ebs-btn"
                aria-label={t('rewrite.removeLabel', { n: i + 1 })}
                onClick={() => setDraft(draft.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
            {invalid && (
              <span className="ebs-small" style={{ color: 'var(--warning)' }}>
                {t('rewrite.invalid')}
              </span>
            )}
          </div>
        );
      })}
      {!draft.length && <span className="ebs-muted ebs-small">{t('rewrite.empty')}</span>}

      <div className="ebs-row ebs-between">
        <button className="ebs-btn" onClick={() => setDraft([...draft, { pattern: '', replacement: '' }])}>
          {t('rewrite.add')}
        </button>
        <span className="ebs-muted ebs-small">{t('rewrite.syntax')}</span>
      </div>

      {draft.some((rule) => rule.pattern) && (
        <div className="ebs-col" style={{ gap: 6, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <span className="ebs-label">{t('rewrite.preview')}</span>
          {EXAMPLES.map((example) => {
            const after = applyRewrites(example, draft);
            return (
              <div key={example} className="ebs-row" style={{ gap: 10 }}>
                <span className="ebs-small" style={{ flex: '1 1 240px' }}>
                  {example}
                </span>
                <span className="ebs-small" style={{ flex: '1 1 240px', fontWeight: 600 }}>
                  {after === example ? t('rewrite.unchanged') : after}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <span className="ebs-muted ebs-small">{t('rewrite.scope')}</span>
      <button
        className="ebs-btn ebs-btn-primary"
        style={{ alignSelf: 'flex-end' }}
        disabled={!dirty}
        onClick={() => onSave(draft.filter((rule) => rule.pattern))}
      >
        {t('rewrite.save')}
      </button>
    </div>
  );
}
