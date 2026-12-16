'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Button from '@/components/ui/button'

interface HeaderProps {
  onMenuToggle: () => void
  commanderName?: string | null
}

export default function Header({ onMenuToggle, commanderName = null }: HeaderProps) {
  const pathname = usePathname()
  const isSelectUser = pathname === '/'
  const showName = commanderName !== null && !isSelectUser

  return (
    <header
      className="fixed left-0 top-0 z-50 relative h-14 w-full border-b-4 border-on-surface bg-background px-6"
      id="app-header"
    >
      {!isSelectUser && (
        <div className="absolute left-6 top-1/2 -translate-y-1/2">
          <Button variant="icon" weight="nested" id="header-nav-btn" onClick={onMenuToggle}>
            <span className="material-symbols-outlined text-primary">menu</span>
          </Button>
        </div>
      )}
      <h1 className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 font-headline-lg text-headline-lg font-black uppercase tracking-tighter text-center text-primary">
        Kachalka
      </h1>
      {/* The button piece renders a <button>; this control navigates, so it stays a Link and
          carries the piece's press and focus contract by hand. The wrapper holds the centring
          transform, which active-press would otherwise overwrite. */}
      <div className="absolute right-6 top-1/2 -translate-y-1/2">
        <Link
          href="/"
          className="flex items-center gap-2 transition-all active-press focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          id="header-account-link"
          aria-label={
            showName ? `Commander ${commanderName} — change commander` : 'Change commander'
          }
        >
          {showName && (
            <span
              data-id="header-commander-name"
              className="truncate max-w-[min(calc(50vw-10rem),12rem)] min-w-0 font-label-bold text-label-bold text-primary"
            >
              {commanderName}
            </span>
          )}
          <span className="material-symbols-outlined text-primary">account_circle</span>
        </Link>
      </div>
    </header>
  )
}
