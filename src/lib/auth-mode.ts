export interface AuthMode {
  hasClerkKeys: boolean;
  isLocalDevBypass: boolean;
  isShowcaseDemo: boolean;
  allowUnauthenticatedDashboard: boolean;
}

export function getAuthMode(): AuthMode {
  const hasClerkKeys = Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
  );
  const isLocalDevBypass =
    !hasClerkKeys &&
    process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === 'true' &&
    process.env.NODE_ENV !== 'production';
  const isShowcaseDemo = !hasClerkKeys && process.env.DEMO_SHOWCASE_MODE === 'true';

  return {
    hasClerkKeys,
    isLocalDevBypass,
    isShowcaseDemo,
    allowUnauthenticatedDashboard: isLocalDevBypass || isShowcaseDemo
  };
}
