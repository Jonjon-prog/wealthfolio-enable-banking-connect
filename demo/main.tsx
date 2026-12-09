import { createRoot } from 'react-dom/client';
import { BankSyncApp } from '../src/pages/BankSyncApp';
import { DemoPanel } from './DemoPanel';
import { createDemoContext } from './mock-context';
import { SCENARIOS, scenarioIdFrom } from './scenarios';
import { applyTheme, themeFrom } from './theme';
import { Toasts } from './toasts';

const params = new URLSearchParams(window.location.search);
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
        <BankSyncApp ctx={ctx} search="" />
        <DemoPanel current={id} />
        <Toasts />
      </>,
    );
  });
}
