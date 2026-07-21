import { Route } from '@angular/router';

export const appRoutes: Route[] = [

  {
    path: 'react-app',
    loadComponent: () =>
      import('./react-remote/react-remote.component').then(
        (m) => m.ReactRemoteComponent,
      ),
  },
];
