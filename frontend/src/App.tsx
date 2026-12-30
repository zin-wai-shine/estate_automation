import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/layout/AppLayout';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { RouteSkeleton } from './components/ui/Skeleton';
import type { Property } from './types';

const isChunkLoadError = (err: unknown): boolean => {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Unable to preload CSS/i.test(msg);
};

const lazyNamed = <T extends Record<string, React.ComponentType<any>>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K
) =>
  lazy(async () => {
    try {
      const m = await loader();
      return { default: m[exportName] };
    } catch (err) {
      if (typeof window !== 'undefined' && isChunkLoadError(err)) {
        try {
          const now = Date.now();
          const last = Number(sessionStorage.getItem('ea_chunk_reload_ts') || '0');
          if (!last || now - last > 15000) {
            sessionStorage.setItem('ea_chunk_reload_ts', String(now));
            const url = new URL(window.location.href);
            url.searchParams.set('_cb', String(now));
            window.location.replace(url.toString());
            return new Promise<never>(() => {});
          }
        } catch {}
      }
      throw err;
    }
  });

const LoginPage = lazyNamed(() => import('./features/auth/LoginPage'), 'LoginPage');
const PublicHomePage = lazyNamed(() => import('./features/public/PublicHomePage'), 'PublicHomePage');
const PrivacyPolicyPage = lazyNamed(() => import('./features/public/PrivacyPolicyPage'), 'PrivacyPolicyPage');
const TermsOfUsePage = lazyNamed(() => import('./features/public/TermsOfUsePage'), 'TermsOfUsePage');
const DashboardView = lazyNamed(() => import('./features/dashboard/DashboardView'), 'DashboardView');
const AddUrlView = lazyNamed(() => import('./features/addurl/AddUrlView'), 'AddUrlView');
const PropertyInboxView = lazyNamed(() => import('./features/inbox/PropertyInboxView'), 'PropertyInboxView');
const PromptTemplatesView = lazyNamed(() => import('./features/prompts/PromptTemplatesView'), 'PromptTemplatesView');
const TestingView = lazyNamed(() => import('./features/testing/TestingView'), 'TestingView');
const SettingsView = lazyNamed(() => import('./features/settings/SettingsView'), 'SettingsView');
const FacebookLoginView = lazyNamed(() => import('./features/auth/FacebookLoginView'), 'FacebookLoginView');
const FacebookImportView = lazyNamed(() => import('./features/facebook-import/FacebookImportView'), 'FacebookImportView');
const FacebookPropertyFinderView = lazyNamed(() => import('./features/facebook-property-finder/FacebookPropertyFinderView'), 'FacebookPropertyFinderView');
const RemainingPostsView = lazyNamed(() => import('./features/remaining-posts/RemainingPostsView'), 'RemainingPostsView');
const CreateWorkflowView = lazyNamed(() => import('./features/workflow/CreateWorkflowView'), 'CreateWorkflowView');
const PostHistoryView = lazyNamed(() => import('./features/autopost/PostHistoryView'), 'PostHistoryView');
const AuthManagerView = lazyNamed(() => import('./features/autopost/AuthManagerView'), 'AuthManagerView');
const WatermarkView = lazyNamed(() => import('./features/watermark/WatermarkView'), 'WatermarkView');
const PropertiesListView = lazyNamed(() => import('./features/portal-properties/PropertiesListView'), 'PropertiesListView');
const ContractsView = lazyNamed(() => import('./features/contracts/ContractsView'), 'ContractsView');

const initialProperties: Property[] = [
  {
    id: 1,
    code: 'BH260816-0001',
    projectName: 'Ashton Asoke',
    propertyType: 'CONDO',
    listingType: 'RENT',
    title: 'Luxury 1-Bed Condo at Ashton Asoke for Rent',
    description: 'Fully furnished 35 sqm 1-bedroom condo on 28th floor with city views.',
    rentPrice: 35000,
    bedrooms: 1,
    bathrooms: 1,
    sizeSqm: 35,
    status: 'NEW',
    sourceUrl: 'https://facebook.com/groups/realestate/posts/101',
    originalImages: ['img1.jpg', 'img2.jpg'],
    enhancedImages: ['enh1.jpg', 'enh2.jpg'],
    finalImages: ['final1.jpg', 'final2.jpg'],
    createdAt: 'Just now',
  },
  {
    id: 2,
    code: 'BH260816-0002',
    projectName: 'Ideo Sukhumvit 93',
    propertyType: 'CONDO',
    listingType: 'RENT',
    title: 'Modern High-Floor Studio at Ideo Sukhumvit 93',
    description: 'Beautiful 28 sqm studio next to BTS Bang Chak.',
    rentPrice: 18000,
    bedrooms: 1,
    bathrooms: 1,
    sizeSqm: 28,
    status: 'READY_FOR_REVIEW',
    sourceUrl: 'https://facebook.com/groups/realestate/posts/102',
    originalImages: ['img3.jpg'],
    enhancedImages: ['enh3.jpg'],
    finalImages: ['final3.jpg'],
    fbContent: {
      title: 'Modern High-Floor Studio at Ideo Sukhumvit 93',
      description: 'Beautiful 28 sqm studio next to BTS Bang Chak. Fully furnished with appliances.',
      price: '฿18,000 / month',
      cta: 'Contact Line ID: @estatebangkok',
      hashtags: '#IdeoSukhumvit93 #CondoForRent #BTSBangChak',
    },
    tikTokContent: {
      hook: 'Is this the best condo value under 20k in Sukhumvit? 😱',
      highlights: '1. Next to BTS Bang Chak 2. 28 sqm fully furnished 3. Only 18,000 THB/mo',
      price: '฿18,000 / mo',
      cta: 'DM us or Line ID @estatebangkok',
      hashtags: '#BangkokCondo #TikTokRealEstate #CondoHunter',
    },
    validationResult: {
      status: 'PASS',
      messages: ['All checks passed'],
    },
    createdAt: '2 hours ago',
  },
  {
    id: 3,
    code: 'BH260816-0003',
    projectName: 'Rhythm Ekamai',
    propertyType: 'CONDO',
    listingType: 'SALE',
    title: 'Spacious 2-Bed Unit for Sale at Rhythm Ekamai',
    description: '65 sqm 2-bedroom luxury condo in the heart of Ekamai.',
    salePrice: 12500000,
    bedrooms: 2,
    bathrooms: 2,
    sizeSqm: 65,
    status: 'PUBLISHED',
    sourceUrl: 'https://facebook.com/groups/realestate/posts/103',
    originalImages: [],
    enhancedImages: [],
    finalImages: [],
    createdAt: '1 day ago',
  },
];

const MainApp: React.FC = () => {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const [properties, setProperties] = useState<Property[]>(initialProperties);
  const navigate = useNavigate();
  const location = useLocation();

  if (location.pathname === '/privacy-policy' || location.pathname === '/privacy') {
    return (
      <Suspense fallback={<RouteSkeleton pathname={location.pathname} search={location.search} fullViewport />}>
        <PrivacyPolicyPage />
      </Suspense>
    );
  }

  if (location.pathname === '/terms-of-use' || location.pathname === '/terms') {
    return (
      <Suspense fallback={<RouteSkeleton pathname={location.pathname} search={location.search} fullViewport />}>
        <TermsOfUsePage />
      </Suspense>
    );
  }

  if (location.pathname === '/home') {
    return (
      <Suspense fallback={<RouteSkeleton pathname={location.pathname} search={location.search} fullViewport />}>
        <PublicHomePage />
      </Suspense>
    );
  }

  if (isAuthLoading) {
    return <RouteSkeleton pathname={location.pathname} search={location.search} fullViewport />;
  }

  if (!isAuthenticated) {
    if (location.pathname === '/') {
      return (
        <Suspense fallback={<RouteSkeleton pathname={location.pathname} search={location.search} fullViewport />}>
          <PublicHomePage />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<RouteSkeleton pathname={location.pathname} search={location.search} fullViewport />}>
        <LoginPage />
      </Suspense>
    );
  }

  if (location.pathname === '/login') {
    return <Navigate to="/create-workflow" replace />;
  }

  const handleAddProperty = (sourceUrl: string, extractedData?: Partial<Property>) => {
    const todayStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    const newCode = extractedData?.code || `BH${todayStr}-${randomNum}`;

    const defaultImages = [
      'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=800&q=80',
    ];

    const newProp: Property = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      code: newCode,
      projectName: extractedData?.projectName || 'Ideo Sukhumvit 93',
      propertyType: extractedData?.propertyType || 'CONDO',
      listingType: extractedData?.listingType || 'RENT',
      title: extractedData?.title || `Extracted Listing (${newCode})`,
      description:
        extractedData?.description ||
        'ให้เช่า Ideo Sukhumvit 93 ขนาด 28 ตร.ม. ชั้น 28 แต่งครบ เฟอร์ครบ พร้อมเครื่องใช้ไฟฟ้า หิ้วกระเป๋าเข้าอยู่ได้เลย! ราคา 18,000 บาท/เดือน ติด BTS บางจาก เพียง 15 เมตร ติดต่อ Line ID: @estatebangkok โทร 081-234-5678',
      rentPrice: extractedData?.rentPrice || 18000,
      salePrice: extractedData?.salePrice,
      bedrooms: extractedData?.bedrooms || 1,
      bathrooms: extractedData?.bathrooms || 1,
      sizeSqm: extractedData?.sizeSqm || 28,
      floor: extractedData?.floor || '28th Floor',
      btsMrt: extractedData?.btsMrt || 'BTS Bang Chak (15m)',
      ownerType: extractedData?.ownerType || 'AGENT',
      contactInfo: extractedData?.contactInfo || 'Line: @estatebangkok | Tel: 081-234-5678',
      status: 'NEW',
      sourceUrl,
      sourceAuthor: extractedData?.sourceAuthor || 'FB Group: Bangkok Real Estate Marketplace',
      originalImages: extractedData?.originalImages?.length ? extractedData.originalImages : defaultImages,
      enhancedImages: extractedData?.enhancedImages?.length ? extractedData.enhancedImages : defaultImages,
      finalImages: extractedData?.finalImages?.length ? extractedData.finalImages : defaultImages,
      createdAt: 'Just now',
    };

    setProperties((prev) => [newProp, ...prev]);
  };

  const handleProcessBatch = (ids: number[]) => {
    setProperties((prev) =>
      prev.map((p) =>
        ids.includes(p.id)
          ? {
              ...p,
              status: 'READY_FOR_REVIEW',
              fbContent: {
                title: p.title,
                description: p.description,
                price: p.rentPrice ? `฿${p.rentPrice.toLocaleString()} / mo` : 'N/A',
                cta: 'Line ID: @estatebangkok',
                hashtags: '#BangkokRealEstate #CondoForRent',
              },
              tikTokContent: {
                hook: `Check out this unit at ${p.projectName || 'Bangkok'}!`,
                highlights: '1. Fully Furnished 2. Great Location',
                price: p.rentPrice ? `฿${p.rentPrice.toLocaleString()}` : 'N/A',
                cta: 'DM for viewing appointment',
                hashtags: '#BangkokLiving #PropertySearch',
              },
            }
          : p
      )
    );
  };

  return (
    <AppLayout>
      <ErrorBoundary fallbackTitle="Page Error">
        <Suspense
          key={
            location.pathname.startsWith('/contracts')
              ? '/contracts'
              : location.pathname.startsWith('/create-workflow') || location.pathname.startsWith('/workflows')
                ? '/create-workflow'
                : location.pathname
          }
          fallback={<RouteSkeleton pathname={location.pathname} search={location.search} />}
        >
          <Routes>
            <Route path="/" element={<Navigate to="/create-workflow" replace />} />
            <Route path="/mobile" element={<Navigate to="/create-workflow" replace />} />
            <Route path="/mobile/*" element={<Navigate to="/create-workflow" replace />} />
            <Route path="/dashboard" element={<DashboardView properties={properties} onNavigateTab={(tab) => navigate(`/${tab}`)} />} />
            <Route path="/add-url" element={<AddUrlView properties={properties} onAddProperty={handleAddProperty} onProcessBatch={handleProcessBatch} />} />
            <Route path="/general-url" element={<AddUrlView properties={properties} onAddProperty={handleAddProperty} onProcessBatch={handleProcessBatch} />} />
            <Route path="/facebook-import" element={<FacebookImportView onSaveToInbox={(prop) => handleAddProperty(prop.sourceUrl || '', prop)} onNavigateTab={(tab) => navigate(`/${tab}`)} />} />
            <Route path="/facebook-property-finder" element={<FacebookPropertyFinderView />} />
            <Route path="/property-leads" element={<FacebookPropertyFinderView initialTab="leads" />} />
            <Route path="/monitored-condos" element={<FacebookPropertyFinderView initialTab="projects" />} />
            <Route path="/collection-sources" element={<FacebookPropertyFinderView initialTab="sources" />} />
            <Route path="/scan-settings" element={<FacebookPropertyFinderView initialTab="settings" />} />
            <Route path="/remaining-posts" element={<RemainingPostsView onNavigateTab={(tab) => navigate(`/${tab}`)} />} />
            <Route path="/watermark" element={<WatermarkView />} />
            <Route path="/ai-models" element={<SettingsView initialSection="ai_models" onNavigateToFacebookLogin={() => navigate('/settings/facebook-login')} />} />
            <Route path="/post-history" element={<PostHistoryView />} />
            <Route path="/auth-manager" element={<AuthManagerView />} />
            <Route path="/facebook-tokens" element={<AuthManagerView />} />
            <Route path="/create-workflow" element={<CreateWorkflowView />} />
            <Route path="/create-workflow/group/:groupToken" element={<CreateWorkflowView />} />
            <Route path="/create-workflow/group/:groupToken/:workflowToken" element={<CreateWorkflowView />} />
            <Route path="/create-workflow/:workflowToken" element={<CreateWorkflowView />} />
            <Route path="/workflows" element={<CreateWorkflowView />} />
            <Route path="/workflows/group/:groupToken" element={<CreateWorkflowView />} />
            <Route path="/workflows/group/:groupToken/:workflowToken" element={<CreateWorkflowView />} />
            <Route path="/workflows/:workflowToken" element={<CreateWorkflowView />} />
            <Route path="/portal-properties" element={<PropertiesListView />} />
            <Route path="/contracts" element={<ContractsView />} />
            <Route path="/contracts/:contractId" element={<ContractsView />} />
            <Route path="/contracts/:contractId/pages/:pageId" element={<ContractsView />} />
            <Route path="/contracts/:contractId/preview" element={<ContractsView />} />
            <Route path="/contracts/:contractId/pages/:pageId/preview" element={<ContractsView />} />
            <Route path="/inbox" element={<PropertyInboxView properties={properties} onProcessProperty={(id) => handleProcessBatch([id])} onNavigateTab={(tab) => navigate(`/${tab}`)} />} />
            <Route path="/prompts" element={<PromptTemplatesView />} />
            <Route path="/testing" element={<TestingView />} />
            <Route path="/settings" element={<SettingsView onNavigateToFacebookLogin={() => navigate('/settings/facebook-login')} />} />
            <Route path="/settings/browser-sync" element={<SettingsView initialSection="browser_sync" onNavigateToFacebookLogin={() => navigate('/settings/facebook-login')} />} />
            <Route path="/settings/facebook-login" element={<FacebookLoginView onBack={() => navigate('/settings')} onSuccess={() => navigate('/dashboard')} />} />
            <Route path="*" element={<Navigate to="/create-workflow" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </AppLayout>
  );
};

import { GlobalTooltip } from './components/ui/Tooltip';
import { MacNotificationHost } from './components/ui/MacNotification';

export function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary fallbackTitle="Application Error">
        <AuthProvider>
          <BrowserRouter useTransitions={false}>
            <MainApp />
            <GlobalTooltip />
            <MacNotificationHost />
          </BrowserRouter>
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}

export default App;
