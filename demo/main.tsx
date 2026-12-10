import { registerTranslations } from '@wealthfolio/addon-sdk';
import { FormattingProvider } from '@wealthfolio/ui';
import { createRoot } from 'react-dom/client';
import { resources } from '../src/i18n';
import { BankSyncApp } from '../src/pages/BankSyncApp';
import { DemoPanel } from './DemoPanel';
import { installDemoI18n, languageTag } from './i18n';
import { createDemoContext } from './mock-context';
import { SCENARIOS, scenarioIdFrom } from './scenarios';
import { applyTheme, themeFrom } from './theme';
import { Toasts } from './toasts';

const params = new URLSearchParams(window.location.search);
// The demo renders BankSyncApp without enable(), so it registers the bundles itself.
const language = installDemoI18n(params.get('lang'));
registerTranslations(resources);
// Wealthfolio wraps every addon route in this provider, from the user's language and region.
// `&locale=` stands for the region of the formats; without it, the formats follow `&lang=`.
const locale = params.has('locale') ? languageTag(params.get('locale')) : language;
const id = scenarioIdFrom(params);
applyTheme(themeFrom(params));
const scenario = SCENARIOS.find((s) => s.id === id);
const root = createRoot(document.getElementById('root')!);

if (!scenario) {
  root.render(<DemoPanel current={id} />);
} else {
  createDemoContext(scenario).then((ctx) => {
    root.render(
      <>
        <FormattingProvider locale={locale} uiLocale={language}>
          <BankSyncApp ctx={ctx} search="" />
        </FormattingProvider>
        <DemoPanel current={id} />
        <Toasts />
      </>,
    );
  });
}
