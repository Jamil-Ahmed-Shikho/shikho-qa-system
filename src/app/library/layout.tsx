import { AppShell } from '@/components/layout/AppShell'
import { LIBRARY_CSS } from '@/components/library/styles'

export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <style>{LIBRARY_CSS}</style>
      <div className="lib">{children}</div>
    </AppShell>
  )
}
