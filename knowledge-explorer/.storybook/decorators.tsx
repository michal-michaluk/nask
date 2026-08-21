// Storybook decorators shared by Pi Web stories.
//
// The app root wraps <AppShell/> in <I18nProvider> (app/page.tsx); every
// component under it calls useI18n(), which throws outside the provider. The
// provider is therefore a GLOBAL decorator (wired in preview.tsx) so all 7
// story areas render against the real locale messages instead of crashing.
import type { Decorator } from "@storybook/react";
import { I18nProvider } from "@/hooks/useI18n";

export const withI18n: Decorator = (Story) => (
  <I18nProvider>
    <Story />
  </I18nProvider>
);
