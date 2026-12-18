
import React from 'react';
import { Toaster } from 'sonner';
import PwaUpdatePrompt from './PwaUpdatePrompt';
import { useAppStore } from '../store/appStore';

const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const theme = useAppStore((s) => s.theme);
  return (
    <>
      {children}
      <Toaster
        position="top-center"
        theme={theme}
        offset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        mobileOffset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        gap={8}
        visibleToasts={3}
        toastOptions={{
          duration: 4000,
          style: {
            background: 'hsl(var(--card))',
            color: 'hsl(var(--card-foreground))',
            border: '1px solid hsl(var(--border))',
          },
          classNames: {
            success: '[&_[data-icon]]:text-success',
            error: '[&_[data-icon]]:text-destructive',
            actionButton: '!bg-primary !text-primary-foreground !font-semibold !rounded-full',
          },
        }}
      />
      <PwaUpdatePrompt />
    </>
  );
};

export default ToastProvider;
