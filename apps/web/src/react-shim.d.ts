import type { ReactNode } from 'react';
declare module 'react' {
  interface ReactPortal {
    children?: ReactNode;
  }
}
