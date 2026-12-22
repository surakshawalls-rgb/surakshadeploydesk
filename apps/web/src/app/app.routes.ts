import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'setup-guide',
    loadComponent: () => import('./pages/setup-guide').then((m) => m.SetupGuide),
  },
  { path: '', loadComponent: () => import('./pages/dashboard').then((m) => m.Dashboard) },
  { path: 'apps', loadComponent: () => import('./pages/applications').then((m) => m.Applications) },
  { path: 'builds', loadComponent: () => import('./pages/builds').then((m) => m.Builds) },
  { path: 'deploy', loadComponent: () => import('./pages/deploy').then((m) => m.Deploy) },
  { path: 'approvals', loadComponent: () => import('./pages/approvals').then((m) => m.Approvals) },
  { path: 'history', loadComponent: () => import('./pages/history').then((m) => m.History) },
  { path: 'settings', loadComponent: () => import('./pages/settings').then((m) => m.Settings) },
  { path: '**', redirectTo: '' },
];
