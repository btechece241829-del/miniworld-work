import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// @react-three/fiber@9.8.2 (latest stable) still calls `new THREE.Clock()` internally.
// Filter strictly that single upstream deprecation notice on Three.js >= 0.183 while
// preserving every other console warning and error verbatim.
const _origWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (
    typeof args[0] === 'string' &&
    args[0].includes('THREE.Clock: This module has been deprecated')
  ) {
    return;
  }
  _origWarn.apply(console, args);
};

createRoot(document.getElementById('root')!).render(<App />);
