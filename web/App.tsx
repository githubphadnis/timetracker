import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import AuthGate from './components/AuthGate.tsx';
import LoginScreen from './screens/LoginScreen.tsx';
import TodayScreen from './screens/TodayScreen.tsx';
import WeekScreen from './screens/WeekScreen.tsx';
import ExportScreen from './screens/ExportScreen.tsx';
import CalendarScreen from './screens/CalendarScreen.tsx';
import ChangePinScreen from './screens/ChangePinScreen.tsx';
import MyPayScreen from './screens/MyPayScreen.tsx';
import AdminUsersScreen from './screens/AdminUsersScreen.tsx';
import AdminEntriesScreen from './screens/AdminEntriesScreen.tsx';
import AdminPayScreen from './screens/AdminPayScreen.tsx';
import AdminSettingsScreen from './screens/AdminSettingsScreen.tsx';

const router = createBrowserRouter([
  {
    element: <AuthGate />,
    children: [
      { path: '/', element: <TodayScreen /> },
      { path: '/week', element: <WeekScreen /> },
      { path: '/my-pay', element: <MyPayScreen /> },
      { path: '/export', element: <ExportScreen /> },
      { path: '/calendar', element: <CalendarScreen /> },
      { path: '/change-pin', element: <ChangePinScreen /> },
      { path: '/admin/users', element: <AdminUsersScreen /> },
      { path: '/admin/entries', element: <AdminEntriesScreen /> },
      { path: '/admin/pay', element: <AdminPayScreen /> },
      { path: '/admin/settings', element: <AdminSettingsScreen /> },
    ],
  },
  { path: '/login', element: <LoginScreen /> },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
