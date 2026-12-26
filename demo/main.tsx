import { registerTranslations } from '@wealthfolio/addon-sdk';
import { DirectionProvider, FormattingProvider } from '@wealthfolio/ui';
import { createRoot } from 'react-dom/client';
import { resources } from '../src/i18n';
import { BankSyncApp } from '../src/pages/BankSyncApp';
import { DemoPanel } from './DemoPanel';
import { installHostUiI18n } from './host-ui-i18n';
import { direction, installDemoI18n, languageTag } from './i18n';
import { createDemoContext } from './mock-context';
import { SCENARIOS, scenarioIdFrom } from './scenarios';
import { openEntries, reopenGuide, setGuideAside } from './set-aside';
import { applyTheme, themeFrom } from './theme';
import { Toasts } from './toasts';
import './host-components.css';
import './host-theme.css';

const params = new URLSearchParams(window.location.search);
// The demo renders BankSyncApp without enable(), so it registers the bundles itself.
const language = installDemoI18n(params.get('lang'));
registerTranslations(resources);
installHostUiI18n(language);
// Wealthfolio wraps every addon route in this provider, from the user's language and region.
// `&locale=` stands for the region of the formats; without it, the formats follow `&lang=`.
const locale = params.has('locale') ? languageTag(params.get('locale')) : language;
const id = scenarioIdFrom(params);
applyTheme(themeFrom(params));
const scenario = SCENARIOS.find((s) => s.id === id);
const page = document.getElementById('root')!;
const root = createRoot(page);

if (!scenario) {
  root.render(<DemoPanel current={id} />);
} else {
  void createDemoContext(scenario).then((ctx) => {
    if (scenario.aside) setGuideAside(page);
    if (scenario.reopened) reopenGuide(page);
    if (scenario.entries) openEntries(page);
    root.render(
      <>
        <DirectionProvider direction={direction(language)}>
          <FormattingProvider locale={locale} uiLocale={language}>
            <BankSyncApp ctx={ctx} search={scenario.search ?? ''} />
          </FormattingProvider>
        </DirectionProvider>
        <DemoPanel current={id} />
        <Toasts />
      </>,
    );
  });
}
