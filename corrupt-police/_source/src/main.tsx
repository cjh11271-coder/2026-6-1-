import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { Landing } from './pages/Landing.tsx';
import { PlayPage } from './pages/PlayPage.tsx';
import { CenterPage, Spinner } from './ui/kit.tsx';
import { ToastProvider } from './ui/toast.tsx';

// 학생 기기에서는 받지 않아도 되는 화면
const TeacherPage = lazy(() => import('./pages/TeacherPage.tsx').then((m) => ({ default: m.TeacherPage })));
const TvPage = lazy(() => import('./pages/TvPage.tsx').then((m) => ({ default: m.TvPage })));

function App() {
  switch (location.pathname.replace(/\/+$/, '') || '/') {
    case '/play':
      return <PlayPage />;
    case '/teacher':
      return <TeacherPage />;
    case '/tv':
      return <TvPage />;
    default:
      return <Landing />;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <Suspense
        fallback={
          <CenterPage>
            <Spinner label="화면을 불러오고 있습니다." />
          </CenterPage>
        }
      >
        <App />
      </Suspense>
    </ToastProvider>
  </StrictMode>,
);
