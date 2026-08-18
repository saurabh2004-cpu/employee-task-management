<!-- implementation of pwa  -->

1.npm install vite-plugin-pwa --save-dev

<!-- Step 2: Configure the PWA in vite.config.js
 -->
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate', // Automatically updates the app when new changes are deployed
      manifest: {
        name: 'My React PWA App',
        short_name: 'ReactPWA',
        description: 'An awesome progressive web app built with React!',
        theme_color: '#1976d2',
        background_color: '#ffffff',
        display: 'standalone',       // Opens the app in a borderless window like a native app
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',  // Place these PNG files in your "public" folder
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      }
    })
  ]
});

<!-- Step 3: Add PNG Icons & HTML tags -->
<meta name="theme-color" content="#1976d2" />
<link rel="apple-touch-icon" href="/pwa-192x192.png" />


<!-- Step 4: Register the Service Worker in React -->

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { registerSW } from 'virtual:pwa-register';

// Register the PWA service worker
registerSW({ immediate: true });

ReactDOM.createRoot(document.getElementById('root')).render(<App />);

<!-- Step 5: (Optional) Implement a Custom "Install App" Button -->
import { useState, useEffect } from 'react';

export const usePwaInstall = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault(); // Prevent default browser prompt
      setDeferredPrompt(e); // Save event so it can be triggered later
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt(); // Trigger prompt
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  return { isInstallable: !!deferredPrompt, handleInstallClick };
};

