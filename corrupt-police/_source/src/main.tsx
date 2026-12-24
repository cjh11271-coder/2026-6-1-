import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { useRoute } from './lib/route.ts';
import { tab } from './lib/storage.ts';
import { Landing } from './pages/Landing.tsx';
import { PlayPage } from './pages/PlayPage.tsx';
import { CenterPage, Spinner } from './ui/kit.tsx';
import { ToastProvider } from './ui/toast.tsx';

// 학생 기기에서는 받지 않아도 되는 화면
const TeacherPage = lazy(() => import('./pages/TeacherPage.tsx').then((m) => ({ default: m.TeacherPage })));
const TvPage = lazy(() => import('./pages/TvPage.tsx').then((m) => ({ default: m.TvPage })));

// 새 버전이 올라와 앞서 받은 화면의 나머지 파일이 없어졌으면 한 번 새로 고친다
window.addEventListener('vite:preloadError', (e) => {
  const KEY = 'corrupt-police.reloaded';
  if (Date.now() - (tab.get<number>(KEY) ?? 0) < 60_000) return;
  e.preventDefault();
  tab.set(KEY, Date.now());
  location.reload();
});

function App() {
  const route = useRoute();
  switch (route.page) {
    case 'play':
      return <PlayPage route={route} />;
    case 'teacher':
      return <TeacherPage route={route} />;
    case 'tv':
      return <TvPage route={route} />;
    case 'home':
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
