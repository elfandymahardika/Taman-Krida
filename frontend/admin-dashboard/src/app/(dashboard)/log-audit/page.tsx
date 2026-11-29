import type { Metadata } from 'next'
import LogAudit from './components/logaudit'

export const metadata: Metadata = { title: 'Log audit' }

export default function Page() {
  return <LogAudit />
}
