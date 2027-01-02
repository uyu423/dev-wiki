import { createRoot } from 'react-dom/client';
import '../../../src/styles/base.css';
import '../../../src/styles/tokens.css';
import './app.css';
import { App } from './App.tsx';
import { applyTheme, startTheme } from './ui/theme.ts';

applyTheme(startTheme());
const root = createRoot(document.querySelector('#app')!);
// Only the server of the admin writes this line (server/app.ts). Without it there is nothing to save to and no model.
if (document.querySelector('meta[name="admin-server"]')) {
  const { Admin } = await import('./admin/Admin.tsx');
  root.render(<Admin />);
} else root.render(<App />);
