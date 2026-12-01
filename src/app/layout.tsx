import type { ReactNode } from 'react'
import './globals.css'

export const dynamic = 'force-dynamic'
import { validateEnv } from '@/config/env'
import { runMigrations } from '@/db/migrate'
import { resolveCommander } from '@/features/user/user-server-actions'
import { isIdentified } from '@/features/user/commander-identity'
import AppShell from '@/components/app-shell.client'
import LoadingProviderClient from '@/components/loading-provider.client'
import LoadingScreen from '@/components/loading-screen'
import CommanderGuard from '@/components/commander-guard.client'
import { CommanderProvider } from '@/components/commander-context'

export const metadata = {
  title: 'Kachalka',
  description: 'Track your weightlifting workouts',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  validateEnv()
  runMigrations()

  const identity = await resolveCommander()
  const commanderName = isIdentified(identity) ? identity.name : null
  const commanderId = isIdentified(identity) ? identity.userId : null

  return (
    <html lang="en">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Epilogue:wght@400;700;800;900&family=Space+Grotesk:wght@400;500;700&family=Inter:wght@400;500;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-background text-on-surface font-body-md">
        <AppShell commanderName={commanderName}>
          <LoadingProviderClient>
            <CommanderProvider userId={commanderId}>
              <main id="app-main">
                <CommanderGuard identity={identity}>{children}</CommanderGuard>
              </main>
              <LoadingScreen />
            </CommanderProvider>
          </LoadingProviderClient>
        </AppShell>
      </body>
    </html>
  )
}
