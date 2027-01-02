import { createRoot } from 'react-dom/client';
import '../../../src/styles/base.css';
import '../../../src/styles/tokens.css';
import './app.css';
import { App } from './App.tsx';
import { applyTheme, startTheme } from './ui/theme.ts';

applyTheme(startTheme());
createRoot(document.querySelector('#app')!).render(<App />);
