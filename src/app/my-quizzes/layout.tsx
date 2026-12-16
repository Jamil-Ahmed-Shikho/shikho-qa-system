import { AppShell } from '@/components/layout/AppShell'

export default function MyQuizzesLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <div style={{ maxWidth: '760px', margin: '0 auto' }}>{children}</div>
    </AppShell>
  )
}
