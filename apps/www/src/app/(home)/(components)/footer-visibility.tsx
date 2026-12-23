'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

export function FooterVisibility({ children }: { children: ReactNode }) {
  const pathname = usePathname()

  if (pathname === '/docs' || pathname.startsWith('/docs/')) return null

  return children
}
