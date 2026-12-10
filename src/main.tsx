import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './shared/styles/shared.scss';
import './app/app.scss';
import { countVisit, initI18n } from './shared';
import { App } from './app/App';
import { site } from './app/site';
import de from './app/locales/de.json';
import en from './app/locales/en.json';

initI18n(site.languages, { de, en });
if (site.counter) countVisit();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
