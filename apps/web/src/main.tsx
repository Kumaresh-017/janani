// react-router resolves @types/react 19 from the repo root while this app uses 18, so its JSX
// types clash in this file only. Remove this once the root no longer installs @types/react 19.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { App } from './App';
import { AppProvider } from './AppContext';
import { Asha } from './screens/Asha';
import { BirthPlan } from './screens/BirthPlan';
import { Home } from './screens/Home';
import { Language } from './screens/Language';
import { MeetJanani } from './screens/MeetJanani';
import { Onboarding } from './screens/Onboarding';
import { PhoneCall } from './screens/PhoneCall';
import { SOS } from './screens/SOS';
import { Splash } from './screens/Splash';
import { Talk } from './screens/Talk';

const root = document.getElementById('root');
if (!root) throw new Error('no root');

createRoot(root).render(
  <StrictMode>
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<App />}>
            <Route index element={<Splash />} />
            <Route path="language" element={<Language />} />
            <Route path="meet" element={<MeetJanani />} />
            <Route path="onboarding" element={<Onboarding />} />
            <Route path="home" element={<Home />} />
            <Route path="talk" element={<Talk />} />
            <Route path="plan" element={<BirthPlan />} />
            <Route path="sos" element={<SOS />} />
            <Route path="call" element={<PhoneCall />} />
            <Route path="asha" element={<Asha />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  </StrictMode>,
);
