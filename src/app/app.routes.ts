import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'auth/sign-in',
  },
  {
    path: 'app',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./core/layout/authenticated-layout/authenticated-layout').then(
        (m) => m.AuthenticatedLayoutPage,
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'dashboard',
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/pages/dashboard-page').then((m) => m.DashboardPage),
      },
      {
        path: 'finance',
        loadComponent: () =>
          import('./features/finance/layouts/finance-layout/finance-layout').then(
            (m) => m.FinanceLayout
          ),
          children: [
            {
              path: '',
              pathMatch: 'full',
              redirectTo: 'activity'
            },
            {
              path:'activity',
              loadComponent: ()=> 
                  import('./features/finance/pages/financial-activity-page/financial-activity-page').then((m)=> m.FinancialActivityPage)  
            },
            {
              path:'register',
              loadComponent: ()=> 
                  import('./features/finance/pages/financial-register-page/finance-register-page').then((m)=> m.FinanceRegisterPage)  
            },
            {
              path:'dashboard',
              loadComponent: ()=> 
                  import('./features/finance/pages/financial-dashboard-page/financial-dashboard-page').then((m)=> m.FinancialDashboardPage)  
            },
            {
              path:'budgets',
              loadComponent: ()=> 
                  import('./features/finance/pages/finacial-budgets-page/finacial-budgets-page').then((m)=> m.FinacialBudgetsPage)  
            },
            {
              path: 'savings',
              loadComponent: () => import('./features/finance/pages/financial-savings-page/financial-savings-page').then((m) => m.FinancialSavingsPage),
            },
            {
              path: 'investments',
              loadComponent: () => import('./features/finance/pages/financial-investments-page/financial-investments-page').then((m) => m.FinancialInvestmentsPage),
            }
          ]

      },
      {
        path: 'goals-habits',
        loadComponent: () =>
          import('./features/goals-habits/pages/goals-page').then((m) => m.GoalsPage),
      },
      {
        path: 'plans-hobbies',
        loadComponent: () =>
          import('./features/hobbies-plans/pages/hobbies-plans-page').then(
            (m) => m.HobbiesPlansPage,
          ),
      },
      {
        path: 'projects-trips',
        loadComponent: () =>
          import('./features/Projects/pages/project-page').then((m) => m.ProjectPage),
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/pages/profile-page').then((m) => m.ProfilePage),
      },
      {
        path: 'couple-space',
        loadComponent: () =>
          import('./features/couple-space/pages/couple-space-page/couple-space-page').then(
            (m) => m.CoupleSpacePage,
          ),
      },
    ],
  },
  {
    path: 'auth',
    loadComponent: () =>
      import('./core/layout/public-layout/public-layout').then((m) => m.PublicLayoutPage),
    children: [
      {
        path: 'sign-in',
        loadComponent: () =>
          import('./features/auth/pages/sign-in-page/sign-in-page').then((m) => m.SignInPage),
      },
      {
        path: 'sign-up',
        loadComponent: () =>
          import('./features/auth/pages/sign-up-page/sign-up-page').then((m) => m.SignUpPage),
      },
      {
        path: '',
        redirectTo: 'sign-in',
        pathMatch: 'full',
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'auth/sign-in',
  },
];
