import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// Capture ?token=... from URL if opened via SillyTavern bridge or mobile link
const TOKEN_KEY = 'worldtree_access_token';
try {
  const params = new URLSearchParams(window.location.search);
  const urlToken = params.get('token');
  if (urlToken) {
    localStorage.setItem(TOKEN_KEY, urlToken);
    params.delete('token');
    const cleanUrl = window.location.pathname + (params.toString() ? `?${params}` : '');
    window.history.replaceState({}, '', cleanUrl);
  }
} catch {
  // ignore
}

// Automatically attach x-worldtree-token header to all same-origin /api/ requests
const origFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || '';
  if (url.startsWith('/api/')) {
    const token = localStorage.getItem(TOKEN_KEY) || '';
    if (token) {
      const headers = new Headers(init.headers || {});
      if (!headers.has('x-worldtree-token')) {
        headers.set('x-worldtree-token', token);
      }
      init = { ...init, headers };
    }
  }
  return origFetch(input, init);
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
